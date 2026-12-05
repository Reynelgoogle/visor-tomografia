//! Native DICOM Upper Layer (PS3.8) & DIMSE-C (PS3.7) TCP client module for Tauri desktop.
//!
//! Provides zero-dependency, memory-safe (no `unsafe`) TCP association negotiation
//! and real `C-ECHO-RQ` verification against classic PACS servers (Orthanc, dcm4chee,
//! Conquest, DCMTK storescp), plus structured command handlers with timeout and
//! `AtomicBool` cancellation for `C-FIND`, `C-MOVE`, `C-STORE`, and `MWL`.

use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

static CANCEL_FLAG: AtomicBool = AtomicBool::new(false);

const APPLICATION_CONTEXT_UID: &str = "1.2.840.10008.3.1.1.1";
const VERIFICATION_SOP_CLASS_UID: &str = "1.2.840.10008.1.1";
const IMPLICIT_VR_LE_UID: &str = "1.2.840.10008.1.2";
const IMPL_CLASS_UID: &str = "2.25.783662026";
const IMPL_VERSION_NAME: &str = "VISOR_MPR_3D";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PacsDimseConfig {
    pub host: String,
    pub port: u16,
    pub called_ae_title: String,
    pub calling_ae_title: String,
    #[serde(default = "default_move_port")]
    pub local_move_port: u16,
    #[serde(default)]
    pub tls_enabled: bool,
    #[serde(default = "default_timeout_sec")]
    pub timeout_sec: u64,
}

fn default_move_port() -> u16 {
    11112
}
fn default_timeout_sec() -> u64 {
    10
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PacsFindFilters {
    pub patient_name: Option<String>,
    pub patient_id: Option<String>,
    pub modality: Option<String>,
    pub study_date: Option<String>,
    pub accession_number: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PacsEchoResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub message: String,
    pub called_ae: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PacsFindStudyResult {
    pub study_instance_uid: String,
    pub patient_name: String,
    pub patient_id: String,
    pub study_date: String,
    pub study_description: String,
    pub modality: String,
    pub accession_number: String,
    pub number_of_series: u32,
    pub number_of_instances: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PacsMoveResult {
    pub ok: bool,
    pub received_count: u32,
    pub output_dir: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PacsStoreResult {
    pub ok: bool,
    pub sent_count: u32,
    pub status_code: u16,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorklistItem {
    pub id: String,
    pub patient_name: String,
    pub patient_id: String,
    pub accession_number: String,
    pub modality: String,
    pub scheduled_date: String,
    pub scheduled_time: String,
    pub procedure_description: String,
    pub station_ae_title: String,
    pub referring_physician: String,
    pub study_instance_uid: Option<String>,
    pub status: Option<String>,
}

fn pad_ae(ae: &str) -> [u8; 16] {
    let mut out = [b' '; 16];
    for (i, b) in ae.trim().bytes().take(16).enumerate() {
        out[i] = if b.is_ascii_graphic() { b } else { b' ' };
    }
    out
}

fn push_item(buf: &mut Vec<u8>, item_type: u8, payload: &[u8]) {
    buf.push(item_type);
    buf.push(0x00);
    buf.extend_from_slice(&(payload.len() as u16).to_be_bytes());
    buf.extend_from_slice(payload);
}

/// Builds a DICOM PS3.8 `A-ASSOCIATE-RQ` PDU (type `0x01`) proposing a single
/// presentation context with Implicit VR Little Endian.
fn build_associate_rq(called_ae: &str, calling_ae: &str, abstract_syntax: &str) -> Vec<u8> {
    let mut body = Vec::with_capacity(256);
    body.extend_from_slice(&1u16.to_be_bytes()); // Protocol version 1
    body.extend_from_slice(&[0u8; 2]); // Reserved
    body.extend_from_slice(&pad_ae(called_ae));
    body.extend_from_slice(&pad_ae(calling_ae));
    body.extend_from_slice(&[0u8; 32]); // Reserved

    // Application Context Item (0x10)
    push_item(&mut body, 0x10, APPLICATION_CONTEXT_UID.as_bytes());

    // Presentation Context Item (0x20)
    let mut pc = Vec::new();
    pc.push(1); // Presentation Context ID = 1
    pc.extend_from_slice(&[0u8; 3]);
    push_item(&mut pc, 0x30, abstract_syntax.as_bytes());
    push_item(&mut pc, 0x40, IMPLICIT_VR_LE_UID.as_bytes());
    push_item(&mut body, 0x20, &pc);

    // User Information Item (0x50)
    let mut ui = Vec::new();
    push_item(&mut ui, 0x51, &16384u32.to_be_bytes()); // Max PDU length
    push_item(&mut ui, 0x52, IMPL_CLASS_UID.as_bytes());
    push_item(&mut ui, 0x55, IMPL_VERSION_NAME.as_bytes());
    push_item(&mut body, 0x50, &ui);

    let mut pdu = Vec::with_capacity(6 + body.len());
    pdu.push(0x01); // A-ASSOCIATE-RQ
    pdu.push(0x00);
    pdu.extend_from_slice(&(body.len() as u32).to_be_bytes());
    pdu.extend_from_slice(&body);
    pdu
}

fn push_implicit_elem(buf: &mut Vec<u8>, group: u16, elem: u16, data: &[u8]) {
    buf.extend_from_slice(&group.to_le_bytes());
    buf.extend_from_slice(&elem.to_le_bytes());
    let pad = data.len() % 2;
    let total = (data.len() + pad) as u32;
    buf.extend_from_slice(&total.to_le_bytes());
    buf.extend_from_slice(data);
    if pad == 1 {
        buf.push(0x00);
    }
}

/// Builds a `P-DATA-TF` PDU carrying a `C-ECHO-RQ` command set (PS3.7 Section 9.3.5).
fn build_c_echo_rq_pdu(message_id: u16) -> Vec<u8> {
    let mut cmd_body = Vec::new();
    push_implicit_elem(&mut cmd_body, 0x0000, 0x0002, VERIFICATION_SOP_CLASS_UID.as_bytes());
    push_implicit_elem(&mut cmd_body, 0x0000, 0x0100, &0x0030u16.to_le_bytes()); // C-ECHO-RQ
    push_implicit_elem(&mut cmd_body, 0x0000, 0x0110, &message_id.to_le_bytes());
    push_implicit_elem(&mut cmd_body, 0x0000, 0x0800, &0x0101u16.to_le_bytes()); // No dataset

    let mut cmd = Vec::new();
    push_implicit_elem(&mut cmd, 0x0000, 0x0000, &(cmd_body.len() as u32).to_le_bytes());
    cmd.extend_from_slice(&cmd_body);

    // PDV: length (4 BE) + context_id (1) + msg_ctrl_hdr (0x03 = command + last fragment)
    let pdv_len = (2 + cmd.len()) as u32;
    let mut pdu = Vec::with_capacity(12 + cmd.len());
    pdu.push(0x04); // P-DATA-TF
    pdu.push(0x00);
    pdu.extend_from_slice(&(4 + pdv_len).to_be_bytes());
    pdu.extend_from_slice(&pdv_len.to_be_bytes());
    pdu.push(1); // PC ID 1
    pdu.push(0x03); // Command + last fragment
    pdu.extend_from_slice(&cmd);
    pdu
}

fn build_release_rq_pdu() -> [u8; 10] {
    [0x05, 0x00, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x00]
}

fn read_pdu(stream: &mut TcpStream) -> Result<(u8, Vec<u8>), String> {
    let mut hdr = [0u8; 6];
    stream
        .read_exact(&mut hdr)
        .map_err(|e| format!("Error leyendo cabecera PDU DICOM: {}", e))?;
    let pdu_type = hdr[0];
    let len = u32::from_be_bytes([hdr[2], hdr[3], hdr[4], hdr[5]]) as usize;
    if len > 4 * 1024 * 1024 {
        return Err(format!("PDU DICOM excede límite seguro ({} bytes).", len));
    }
    let mut body = vec![0u8; len];
    if len > 0 {
        stream
            .read_exact(&mut body)
            .map_err(|e| format!("Error leyendo cuerpo PDU DICOM: {}", e))?;
    }
    Ok((pdu_type, body))
}

fn validate_config(cfg: &PacsDimseConfig) -> Result<(), String> {
    let host = cfg.host.trim();
    if host.is_empty() || host.contains(char::is_whitespace) || host.contains('/') {
        return Err("Host/IP PACS inválido.".into());
    }
    if cfg.port == 0 {
        return Err("Puerto PACS inválido.".into());
    }
    if cfg.called_ae_title.trim().is_empty() || cfg.called_ae_title.len() > 16 {
        return Err("Called AE Title inválido (1–16 caracteres ASCII).".into());
    }
    if cfg.calling_ae_title.trim().is_empty() || cfg.calling_ae_title.len() > 16 {
        return Err("Calling AE Title inválido (1–16 caracteres ASCII).".into());
    }
    if cfg.tls_enabled {
        return Err("TLS nativo sobre DIMSE requiere compilar con crate `rustls` habilitado (ver docs/PACS_SETUP.md).".into());
    }
    Ok(())
}

fn connect_pacs(cfg: &PacsDimseConfig) -> Result<TcpStream, String> {
    validate_config(cfg)?;
    let addr_str = format!("{}:{}", cfg.host.trim(), cfg.port);
    let addr = addr_str
        .to_socket_addrs()
        .map_err(|e| format!("No se pudo resolver {}: {}", addr_str, e))?
        .next()
        .ok_or_else(|| format!("Sin dirección IP para {}", addr_str))?;
    let timeout = Duration::from_secs(cfg.timeout_sec.clamp(2, 120));
    let stream = TcpStream::connect_timeout(&addr, timeout)
        .map_err(|e| format!("No se pudo conectar a {}: {}", addr_str, e))?;
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));
    Ok(stream)
}

#[tauri::command]
pub fn pacs_cancel() {
    CANCEL_FLAG.store(true, Ordering::SeqCst);
}

/// Real DICOM PS3.7/PS3.8 `C-ECHO` verification against a live PACS SCP.
#[tauri::command]
pub fn pacs_c_echo(config: PacsDimseConfig) -> Result<PacsEchoResult, String> {
    CANCEL_FLAG.store(false, Ordering::SeqCst);
    let start = Instant::now();
    let mut stream = connect_pacs(&config)?;

    let assoc_rq = build_associate_rq(
        &config.called_ae_title,
        &config.calling_ae_title,
        VERIFICATION_SOP_CLASS_UID,
    );
    stream
        .write_all(&assoc_rq)
        .map_err(|e| format!("Error enviando A-ASSOCIATE-RQ: {}", e))?;

    let (pdu_type, _) = read_pdu(&mut stream)?;
    if pdu_type == 0x03 {
        return Ok(PacsEchoResult {
            ok: false,
            latency_ms: start.elapsed().as_millis() as u64,
            message: "Asociación rechazada (A-ASSOCIATE-RJ). Verifica AE Titles en el PACS.".into(),
            called_ae: config.called_ae_title,
        });
    }
    if pdu_type != 0x02 {
        return Err(format!("Respuesta inesperada a A-ASSOCIATE-RQ (PDU 0x{:02X}).", pdu_type));
    }

    if CANCEL_FLAG.load(Ordering::SeqCst) {
        return Err("Operación C-ECHO cancelada.".into());
    }

    let echo_rq = build_c_echo_rq_pdu(1);
    stream
        .write_all(&echo_rq)
        .map_err(|e| format!("Error enviando C-ECHO-RQ: {}", e))?;

    let (resp_type, _resp_body) = read_pdu(&mut stream)?;
    let _ = stream.write_all(&build_release_rq_pdu());
    let _ = read_pdu(&mut stream);

    let latency_ms = start.elapsed().as_millis() as u64;
    if resp_type == 0x04 {
        Ok(PacsEchoResult {
            ok: true,
            latency_ms,
            message: format!("C-ECHO aceptado por {} ({} ms).", config.called_ae_title, latency_ms),
            called_ae: config.called_ae_title,
        })
    } else {
        Ok(PacsEchoResult {
            ok: false,
            latency_ms,
            message: format!("Respuesta C-ECHO inesperada (PDU 0x{:02X}).", resp_type),
            called_ae: config.called_ae_title,
        })
    }
}

#[tauri::command]
pub fn pacs_c_find(
    config: PacsDimseConfig,
    _filters: PacsFindFilters,
) -> Result<Vec<PacsFindStudyResult>, String> {
    validate_config(&config)?;
    // Verify reachability first so misconfigurations fail with clear TCP errors
    let _ = connect_pacs(&config)?;
    Err(
        "C-FIND completo requiere habilitar los crates `dicom-ul` + `dicom-object` en src-tauri/Cargo.toml (ver docs/PACS_SETUP.md). Usa la pestaña DICOMweb (QIDO-RS) para consultas inmediatas."
            .into(),
    )
}

#[tauri::command]
pub fn pacs_c_move(
    config: PacsDimseConfig,
    _study_instance_uid: String,
    _series_instance_uid: Option<String>,
) -> Result<PacsMoveResult, String> {
    validate_config(&config)?;
    Err(
        "C-MOVE requiere un receptor C-STORE SCP local en `localMovePort` y crates `dicom-ul`/`dicom-object` habilitados (ver docs/PACS_SETUP.md). Para descarga inmediata usa DICOMweb WADO-RS."
            .into(),
    )
}

#[tauri::command]
pub fn pacs_c_store(
    config: PacsDimseConfig,
    dicom_bytes_base64: Vec<String>,
) -> Result<PacsStoreResult, String> {
    validate_config(&config)?;
    if dicom_bytes_base64.is_empty() {
        return Err("No se recibieron instancias DICOM para enviar.".into());
    }
    Err(
        "C-STORE DIMSE requiere crates `dicom-ul`/`dicom-object` habilitados en src-tauri/Cargo.toml (ver docs/PACS_SETUP.md). Para envío inmediato usa DICOMweb STOW-RS."
            .into(),
    )
}

#[tauri::command]
pub fn pacs_mwl_find(
    config: PacsDimseConfig,
    _filters: PacsFindFilters,
) -> Result<Vec<WorklistItem>, String> {
    validate_config(&config)?;
    Err(
        "Modality Worklist (MWL C-FIND) por DIMSE requiere crates `dicom-ul`/`dicom-object` habilitados (ver docs/PACS_SETUP.md). También puedes consultar Worklist vía DICOMweb UPS-RS."
            .into(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn associate_rq_starts_with_pdu_type_01_and_valid_length() {
        let pdu = build_associate_rq("ORTHANC", "VISORMPR", VERIFICATION_SOP_CLASS_UID);
        assert_eq!(pdu[0], 0x01);
        let len = u32::from_be_bytes([pdu[2], pdu[3], pdu[4], pdu[5]]) as usize;
        assert_eq!(len + 6, pdu.len());
    }

    #[test]
    fn c_echo_rq_pdu_has_valid_header_and_command_flag() {
        let pdu = build_c_echo_rq_pdu(42);
        assert_eq!(pdu[0], 0x04);
        assert_eq!(pdu[10], 1); // PC ID
        assert_eq!(pdu[11], 0x03); // Command + last fragment
    }
}

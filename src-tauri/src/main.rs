//! Visor de Tomografía — binario Tauri (Windows portable).
//! Sin instalador: el .exe de src-tauri/target/release se ejecuta directo.
//! Escribe visor-timing.log junto al .exe con los tiempos de arranque
//! (app-ready-ms y window-load-ms) para probar tiempos de carga.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod pacs;

use std::sync::OnceLock;
use std::time::Instant;

static STARTED: OnceLock<Instant> = OnceLock::new();

/// Lo llama el frontend al terminar de cargar la ventana.
/// `window_load_ms`: ms desde el inicio de la navegación hasta el evento load.
/// `app_ready_ms`: ms desde que arrancó el proceso hasta recibir esta llamada.
#[tauri::command]
fn save_timing_log(window_load_ms: u64) -> Result<String, String> {
    let app_ready_ms = STARTED
        .get()
        .map(|t| t.elapsed().as_millis() as u64)
        .unwrap_or(0);
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe
        .parent()
        .ok_or("no se pudo resolver el directorio del exe")?;
    let path = dir.join("visor-timing.log");
    let content = format!("app-ready-ms={app_ready_ms}\nwindow-load-ms={window_load_ms}\n");
    std::fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

/// Muestra y enfoca la ventana principal cuando React completó el primer montaje.
#[tauri::command]
fn show_main_window(window: tauri::WebviewWindow) -> Result<(), String> {
    let _ = window.show();
    let _ = window.set_focus();
    Ok(())
}

/// Alterna o fija el modo pantalla completa nativo de la ventana actual (principal o desacoplada).
#[tauri::command]
fn toggle_window_fullscreen(
    window: tauri::WebviewWindow,
    fullscreen: Option<bool>,
) -> Result<bool, String> {
    let current = window.is_fullscreen().unwrap_or(false);
    let target = fullscreen.unwrap_or(!current);
    window.set_fullscreen(target).map_err(|e| e.to_string())?;
    Ok(target)
}

/// Abre una ventana nativa independiente (multi-monitor) cargando index.html con el canal desacoplado.
/// Debe ser `async` en Windows para evitar deadlock de WebView2 al construir WebviewWindow desde un comando.
#[tauri::command]
async fn open_detached_window(
    app: tauri::AppHandle,
    label: String,
    title: String,
    channel_id: String,
    width: f64,
    height: f64,
    fullscreen: bool,
    cascade_index: Option<u32>,
) -> Result<(), String> {
    let safe_label_raw: String = label
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let safe_label = if safe_label_raw.is_empty() {
        "detached-view".to_string()
    } else if safe_label_raw.starts_with("detached-") {
        safe_label_raw
    } else {
        format!("detached-{safe_label_raw}")
    };

    if let Some(existing) = app.get_webview_window(&safe_label) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        if fullscreen {
            let _ = existing.set_fullscreen(true);
        }
        return Ok(());
    }

    let safe_channel: String = channel_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let init_script = format!("window.__VISOR_DETACHED_CHANNEL__ = \"{safe_channel}\";");

    let mut builder = WebviewWindowBuilder::new(
        &app,
        &safe_label,
        WebviewUrl::App(std::path::PathBuf::from("index.html")),
    )
    .title(&title)
    .inner_size(width.max(640.0), height.max(480.0))
    .min_inner_size(560.0, 420.0)
    .resizable(true)
    .visible(true)
    .fullscreen(fullscreen)
    .initialization_script(&init_script);

    if !fullscreen {
        let idx = cascade_index.unwrap_or(0) % 6;
        let px = 72.0 + f64::from(idx) * 42.0;
        let py = 54.0 + f64::from(idx) * 34.0;
        builder = builder.position(px, py);
    }

    let win = builder.build().map_err(|e| e.to_string())?;
    let _ = win.set_focus();
    Ok(())
}

/// Enfoca y restaura una ventana desacoplada existente por su etiqueta.
#[tauri::command]
fn focus_detached_window(app: tauri::AppHandle, label: String) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(true);
    }
    Ok(false)
}

/// Cierra una ventana desacoplada específica sin afectar la principal ni las demás.
#[tauri::command]
fn close_detached_window(app: tauri::AppHandle, label: String) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(&label) {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Lista las etiquetas de ventanas desacopladas actualmente abiertas.
#[tauri::command]
fn list_detached_windows(app: tauri::AppHandle) -> Vec<String> {
    app.webview_windows()
        .keys()
        .filter(|k| k.starts_with("detached-"))
        .cloned()
        .collect()
}

fn main() {
    let _ = STARTED.set(Instant::now());
    tauri::Builder::default()
        .setup(|app| {
            // Respaldo de seguridad: si WebView2 tarda o falla al montar React,
            // muestra el splash HTML en cuanto la ventana exista. Reintenta hasta 30 s
            // porque a los 2,5 s la ventana puede no estar registrada todavía.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(2500));
                for _ in 0..60 {
                    if let Some(window) = handle.get_webview_window("main") {
                        if !window.is_visible().unwrap_or(false) {
                            let _ = window.show();
                        }
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(500));
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            save_timing_log,
            show_main_window,
            toggle_window_fullscreen,
            open_detached_window,
            focus_detached_window,
            close_detached_window,
            list_detached_windows,
            pacs::pacs_c_echo,
            pacs::pacs_c_find,
            pacs::pacs_c_move,
            pacs::pacs_c_store,
            pacs::pacs_mwl_find,
            pacs::pacs_cancel
        ])
        .run(tauri::generate_context!())
        .expect("error al arrancar el Visor de Tomografía");
}

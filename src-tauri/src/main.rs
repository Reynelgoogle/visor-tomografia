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

use tauri::Manager;

/// Muestra y enfoca la ventana principal cuando React completó el primer montaje.
#[tauri::command]
fn show_main_window(window: tauri::WebviewWindow) -> Result<(), String> {
    let _ = window.show();
    let _ = window.set_focus();
    Ok(())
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

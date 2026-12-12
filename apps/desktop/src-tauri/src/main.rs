#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use tauri::Manager;
use tauri::menu::{Menu, MenuItem, MenuItemKind};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_dialog::{MessageDialogButtons, MessageDialogKind, MessageDialogResult};
use tauri_plugin_opener::OpenerExt;

const SERVICE: &str = "app.next-role.desktop";

const DIRTY: u8 = 1;
const SAVING: u8 = 2;
const QUIT: &str = "next-role-quit";

#[derive(Default)]
struct LeaveGuard {
    status: AtomicU8,
    dialog_open: AtomicBool,
}

#[tauri::command]
fn set_leave_guard(state: tauri::State<'_, LeaveGuard>, dirty: bool, saving: bool) {
    state.status.store(
        u8::from(dirty) * DIRTY + u8::from(saving) * SAVING,
        Ordering::Relaxed,
    );
}

fn confirm_leave(window: &tauri::Window) {
    let state = window.state::<LeaveGuard>();
    if state.dialog_open.swap(true, Ordering::Relaxed) {
        return;
    }
    let closing = window.clone();
    let saving = state.status.load(Ordering::Relaxed) & SAVING != 0;
    let dialog = window
        .dialog()
        .message(if saving {
            "저장 작업이 진행 중이에요. 작업이 끝난 뒤 다시 시도해 주세요."
        } else {
            "아직 저장하지 않은 변경 사항이 사라져요."
        })
        .title("Next Role")
        .parent(window)
        .kind(MessageDialogKind::Warning)
        .buttons(if saving {
            MessageDialogButtons::OkCustom("확인".into())
        } else {
            MessageDialogButtons::YesNoCancelCustom(
                "계속 작업".into(),
                "나가기".into(),
                "취소".into(),
            )
        });
    dialog.show_with_result(move |result| {
        let state = closing.state::<LeaveGuard>();
        state.dialog_open.store(false, Ordering::Relaxed);
        if matches!(result, MessageDialogResult::Custom(label) if label == "나가기")
            && state.status.load(Ordering::Relaxed) & SAVING == 0
        {
            state.status.store(0, Ordering::Relaxed);
            let _ = closing.destroy();
        }
    });
}

fn desktop_menu(app: &tauri::AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    // Tauri places Quit last in the macOS application menu and the Windows File menu.
    if let Some(MenuItemKind::Submenu(first)) = menu.items()?.first()
        && let Some(MenuItemKind::Predefined(quit)) = first.items()?.last()
    {
        first.remove(quit)?;
        first.append(&MenuItem::with_id(
            app,
            QUIT,
            "Next Role 종료",
            true,
            Some("CmdOrCtrl+Q"),
        )?)?;
    }
    Ok(menu)
}

fn credential(key: &str) -> Result<keyring::Entry, &'static str> {
    let allowed = key == "next-role-oauth-flow"
        || (key.starts_with("sb-")
            && key.contains("-auth-token")
            && key.len() <= 160
            && key
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b)));
    if !allowed {
        return Err("허용되지 않는 인증 저장 키예요.");
    }
    keyring::Entry::new(SERVICE, key).map_err(|_| "보안 저장소를 열 수 없어요.")
}

#[tauri::command]
fn auth_storage_get(key: String) -> Result<Option<String>, &'static str> {
    match credential(&key)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err("보안 저장소를 읽을 수 없어요."),
    }
}

#[tauri::command]
fn auth_storage_set(key: String, value: String) -> Result<(), &'static str> {
    if value.len() > 131_072 {
        return Err("인증 정보가 너무 커요.");
    }
    credential(&key)?
        .set_password(&value)
        .map_err(|_| "보안 저장소에 저장할 수 없어요.")
}

#[tauri::command]
fn auth_storage_remove(key: String) -> Result<(), &'static str> {
    match credential(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("보안 저장소에서 삭제할 수 없어요."),
    }
}

#[tauri::command]
fn open_auth_url(app: tauri::AppHandle, url: String) -> Result<(), &'static str> {
    let parsed = url::Url::parse(&url).map_err(|_| "인증 주소가 올바르지 않아요.")?;
    let allowed = parsed.scheme() == "https"
        || (cfg!(debug_assertions)
            && parsed.scheme() == "http"
            && matches!(parsed.host_str(), Some("127.0.0.1" | "localhost" | "[::1]")));
    if !allowed || !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("지원하지 않는 인증 주소예요.");
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|_| "브라우저를 열 수 없어요.")
}

#[tauri::command]
async fn save_download(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<(), &'static str> {
    let name = request
        .headers()
        .get("x-next-role-file-kind")
        .and_then(|v| v.to_str().ok());
    let default_name = match name {
        Some("backup") => "next-role.nrbackup",
        Some("pdf") => "제출본.pdf",
        _ => return Err("저장할 수 없는 파일 형식이에요."),
    };
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 260 * 1024 * 1024 => bytes.clone(),
        _ => return Err("저장할 파일의 형식이나 크기를 확인하세요."),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = app
            .dialog()
            .file()
            .set_file_name(default_name)
            .blocking_save_file()
        else {
            return Ok(());
        };
        let path = selected
            .into_path()
            .map_err(|_| "파일 경로를 열 수 없어요.")?;
        std::fs::write(path, bytes).map_err(|_| "선택한 위치에 파일을 저장할 수 없어요.")
    })
    .await
    .map_err(|_| "파일 저장 작업을 시작할 수 없어요.")?
}

fn main() {
    tauri::Builder::default()
        .menu(desktop_menu)
        .on_menu_event(|app, event| {
            if event.id() == QUIT
                && let Some(window) = app.get_webview_window("main")
            {
                let _ = window.close();
            }
        })
        .manage(LeaveGuard::default())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && window.state::<LeaveGuard>().status.load(Ordering::Relaxed) != 0
            {
                api.prevent_close();
                confirm_leave(window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_auth_url,
            auth_storage_get,
            auth_storage_set,
            auth_storage_remove,
            save_download,
            set_leave_guard
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Next Role");
}

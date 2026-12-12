fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "open_auth_url",
            "auth_storage_get",
            "auth_storage_set",
            "auth_storage_remove",
            "save_download",
            "set_leave_guard",
        ]),
    ))
    .expect("failed to build Next Role app manifest");
}

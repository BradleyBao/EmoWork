export async function startWindowDrag() {
  // The duck also runs in a regular browser, where there is no desktop window to move.
  await window.__TAURI__?.window.getCurrentWindow().startDragging();
}

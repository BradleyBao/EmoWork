export async function startWindowDrag() {
  // The duck also runs in a regular browser, where there is no desktop window to move.
  await window.__TAURI__?.window.getCurrentWindow().startDragging();
}

export async function getCursorPosition() {
  if (!window.__TAURI__?.core?.invoke) return null;
  try {
    return await window.__TAURI__.core.invoke("get_cursor_position");
  } catch {
    return null;
  }
}

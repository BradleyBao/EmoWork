// The browser preview never sends a check-in or records a mood.
const previewReplies = {
  happy: { state: "happy", message: "A little song for you!" },
  calm: { state: "idle", message: "I'll keep you company." },
  tired: { state: "appease", message: "Want to rest your eyes for a minute?" },
  stressed: {
    state: "appease",
    message: "Want to take a slow breath together?",
  },
};

export async function connectPet(
  onDirective,
  onInvalid,
  api = globalThis.__TAURI__,
) {
  function deliver(payload) {
    if (
      payload?.kind !== "check_in" ||
      typeof payload.mood !== "string" ||
      !Object.hasOwn(previewReplies, payload.mood) ||
      payload.state !== previewReplies[payload.mood].state ||
      "activity" in payload ||
      "estimatedMood" in payload ||
      typeof payload.message !== "string" ||
      !payload.message.trim()
    ) {
      onInvalid();
      return;
    }
    onDirective(payload);
  }

  // A broken desktop API must not silently fall back to a simulated reply.
  const preview = api === undefined && !globalThis.__TAURI_INTERNALS__;
  if (!preview && typeof api?.core?.invoke !== "function") {
    throw new Error("Tauri commands unavailable");
  }
  const unlisten = preview
    ? null
    : await api.event.listen("pet-directive", ({ payload }) =>
        deliver(payload),
      );

  return {
    preview,
    async checkIn(mood) {
      if (typeof mood !== "string" || !Object.hasOwn(previewReplies, mood))
        throw new Error("Unknown mood");
      if (preview) {
        deliver({ kind: "check_in", mood, ...previewReplies[mood] });
      } else {
        // Rust sends the reply as an event to this window. The command returns ().
        await api.core.invoke("check_in_mood", { mood });
      }
    },
    disconnect() {
      return unlisten?.();
    },
  };
}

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

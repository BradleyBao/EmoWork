// The browser preview never sends a check-in or records a mood.
const previewReplies = {
  happy: { state: "interacting", message: "A happy little wing flap for you!" },
  calm: { state: "idle", message: "I'll keep you company." },
  tired: { state: "sleeping", message: "Want to rest your eyes for a minute?" },
  stressed: {
    state: "interacting",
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
      !["idle", "sleeping", "interacting"].includes(payload?.state) ||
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
    async checkIn(mood, personality) {
      if (!Object.hasOwn(previewReplies, mood)) throw new Error("Unknown mood");
      if (preview) {
        deliver(previewReplies[mood]);
      } else {
        // Rust sends the reply as an event to this window. The command returns ().
        const args = personality ? { mood, personality } : { mood };
        await api.core.invoke("check_in_mood", args);
      }
    },
    disconnect() {
      return unlisten?.();
    },
  };
}

// Fixed commands only. The webview never supplies a file path or receives raw events.
export function studyBridge(api = globalThis.__TAURI__) {
  return {
    preview: () => api.core.invoke("preview_study"),
    start: (quick) => api.core.invoke("start_activity_demo", { quick }),
    status: () => api.core.invoke("activity_status"),
    stop: () => api.core.invoke("stop_activity_demo"),
    participant: (action) => api.core.invoke("participant_action", { action }),
  };
}

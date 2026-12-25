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
      (!preview &&
        !["local", "openai", "missingkey", "fallback"].includes(
          payload.source,
        )) ||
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
    async checkIn(mood, personality) {
      if (typeof mood !== "string" || !Object.hasOwn(previewReplies, mood))
        throw new Error("Unknown mood");
      if (preview) {
        deliver({ kind: "check_in", mood, ...previewReplies[mood] });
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
    async status() {
      const snapshot = await api.core.invoke("activity_status");
      if (snapshot?.kind !== "passive")
        throw new Error("Invalid activity response");
      const { activity, estimatedMood, state } = snapshot;
      const expectedState =
        activity === "idle" || estimatedMood === "tired" ? "sleeping" : "idle";
      if (
        !["waiting", "stopped", "active", "idle"].includes(activity) ||
        (estimatedMood !== null &&
          (!["active", "idle"].includes(activity) ||
            typeof estimatedMood !== "string" ||
            !Object.hasOwn(previewReplies, estimatedMood))) ||
        state !== expectedState ||
        "mood" in snapshot ||
        "message" in snapshot ||
        "source" in snapshot
      )
        throw new Error("Invalid activity response");
      return snapshot;
    },
    stop: () => api.core.invoke("stop_activity_demo"),
    participant: (action) => api.core.invoke("participant_action", { action }),
  };
}

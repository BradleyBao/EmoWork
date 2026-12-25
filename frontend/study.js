import { studyBridge } from "./bridge.js";

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function schedule(study) {
  if (study.timingMode === "Duration")
    return study.durationMinutes + " minutes";
  const slots = study.weeklySessions;
  const hours = (s) =>
    [s.startTime, s.endTime]
      .map((v) => v.replace(/^(\d\d:\d\d):00$/, "$1"))
      .join("–");
  if (
    slots.every(
      (s, i) => s.day === slots[0].day + i && hours(s) === hours(slots[0]),
    )
  ) {
    const last = slots.length > 1 ? "–" + days[slots.at(-1).day] : "";
    return days[slots[0].day] + last + " · " + hours(slots[0]);
  }
  return slots.map((s) => days[s.day] + " " + hours(s)).join(", ");
}

function scope(study) {
  const signals = [
    study.collectIdleActivity && "active/idle",
    study.collectWindowActivity && "window activity",
    study.collectMouseActivity &&
      (study.mouseCoordinates
        ? "mouse activity with coordinates"
        : "mouse activity"),
    study.collectKeyboardMetadata &&
      (study.keyboardPreciseLogging
        ? "per-press keyboard metadata"
        : "keyboard counts"),
    study.recordSessionLock && "session lock",
    study.recordSystemSleep && "system sleep",
    study.externalQuestionnaire && "an external questionnaire",
  ].filter(Boolean);
  return signals.length ? "Study requests " + signals.join(", ") + "." : "";
}

export function setupStudy(open, show, restoreCheckIn) {
  const api = studyBridge();
  const el = (name) => document.getElementById("study-" + name);
  const panel = el("panel");
  const toggle = el("toggle");
  const threshold = el("threshold");
  const status = el("status");
  const back = el("back");
  const controls = document.querySelector("#state-controls");
  const app = document.querySelector("#app");
  let running = false;
  let timer;
  let generation = 0;

  function render({ activity, state = "idle", estimatedMood = null }) {
    const label = {
      waiting: "Connecting…",
      stopped: "Stopped",
      active: "Active",
      idle: "Idle",
    }[activity];
    const text = estimatedMood
      ? label + " · Estimated mood · " + estimatedMood
      : label;
    // Don't restart an animation on every identical poll.
    if (
      status.dataset.state === activity &&
      status.dataset.pose === state &&
      status.textContent === text
    )
      return;
    status.dataset.state = activity;
    status.dataset.pose = state;
    status.textContent = text;
    const seconds =
      threshold.value === "quick" ? 5 : Number(threshold.dataset.seconds);
    const message = {
      waiting: "Checking for activity…",
      active:
        state === "sleeping"
          ? "I’ll take a little nap."
          : "I’m awake! Pause for " + seconds + " seconds to see me nap.",
      idle: "Time for a nap. Move the mouse to wake me.",
      stopped: "Ready when you are.",
    }[activity];
    show({ state, message });
  }

  function report(error) {
    el("problem").textContent =
      typeof error === "string" ? error : "Study unavailable. Try again.";
    el("error").hidden = false;
  }

  function reset() {
    clearTimeout(timer);
    generation++;
    running = false;
    threshold.disabled = false;
    toggle.textContent = "Start demo";
    render({ activity: "stopped" });
  }

  async function stop() {
    if (!running) return true;
    clearTimeout(timer);
    generation++;
    status.dataset.state = "stopping";
    delete status.dataset.pose;
    status.textContent = "Stopping…";
    try {
      await api.stop();
      reset();
      return true;
    } catch (error) {
      status.textContent = "Stop unconfirmed";
      show({ state: "idle", message: "I couldn’t confirm the demo stopped." });
      report(error);
      return false;
    }
  }

  async function poll(id) {
    try {
      const value = await api.status();
      if (id !== generation) return;
      if (value.activity === "stopped") return reset();
      render(value);
      timer = setTimeout(() => poll(id), 500);
    } catch (error) {
      if (id !== generation) return;
      if (await stop()) report(error);
    }
  }

  async function load() {
    back.disabled = true;
    if (!(await stop())) {
      back.disabled = false;
      return;
    }
    el("error").hidden = el("content").hidden = true;
    show({ state: "idle", message: "Checking Desktop / EmoWork.osk…" });
    try {
      const { study, participantInstalled } = await api.preview();
      el("title").textContent = study.title;
      el("schedule").textContent =
        schedule(study) + " · " + study.dataDestination.toUpperCase();
      el("scope").textContent = scope(study);
      el("participant").textContent = participantInstalled
        ? "Open Participant"
        : "Get Participant ↗";
      el("participant").dataset.action = participantInstalled
        ? "launch"
        : "download";
      el("handoff").textContent =
        "In Participant, select “Choose .osk file” and open EmoWork.osk. " +
        (study.requireVerificationCode ? "Enter the researcher’s code. " : "") +
        "Review consent before enrolling.";
      threshold.value = "study";
      threshold.dataset.seconds = study.idleThresholdSeconds;
      threshold.options[0].textContent =
        study.idleThresholdSeconds + " sec (study)";
      toggle.disabled = threshold.disabled = !study.collectIdleActivity;
      delete status.dataset.state;
      render({ activity: "stopped" });
      if (!study.collectIdleActivity) status.textContent = "Not in this study";
      el("content").hidden = false;
    } catch (error) {
      show({ state: "idle", message: "I couldn’t load the study." });
      report(error);
    } finally {
      back.disabled = false;
      back.focus();
    }
  }

  toggle.addEventListener("click", async () => {
    back.disabled = toggle.disabled = true;
    el("error").hidden = true;
    try {
      if (running) return await stop();
      threshold.disabled = true;
      await api.start(threshold.value === "quick");
      running = true;
      toggle.textContent = "Stop demo";
      render({ activity: "waiting" });
      poll(++generation);
    } catch (error) {
      reset();
      report(error);
    } finally {
      back.disabled = toggle.disabled = false;
    }
  });

  open.hidden = false;
  open.addEventListener("click", () => {
    controls.disabled = true;
    panel.hidden = false;
    app.classList.add("studying");
    app.scrollTop = 0;
    load();
  });
  el("retry").addEventListener("click", load);
  back.addEventListener("click", async () => {
    back.disabled = toggle.disabled = true;
    if (!(await stop())) {
      back.disabled = toggle.disabled = false;
      return;
    }
    panel.hidden = true;
    app.classList.remove("studying");
    controls.disabled = false;
    restoreCheckIn();
    open.focus();
  });
  for (const name of ["reveal", "participant"]) {
    const button = el(name);
    button.addEventListener("click", async () => {
      try {
        await api.participant(button.dataset.action || "reveal");
      } catch (error) {
        report(error);
      }
    });
  }
  window.addEventListener("pagehide", stop);
}

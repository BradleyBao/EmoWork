import { CAMPUS_DUCK_SPRITE } from "./sprite.js";
import { DuckAnimator } from "./animator.js";
import { setupDuckInteraction } from "./interaction.js";
import { connectPet } from "./bridge.js";
import { setupStudy } from "./study.js";

const canvas = document.querySelector("#pet-canvas");
const dialogue = document.querySelector("#dialogue-text");
const moods = document.querySelector("#mood-checkin");
const controls = document.querySelector("#state-controls");
const stateLabel = document.querySelector("#current-state");
const options = document.querySelector("#dialogue-options");
const useOpenAI = document.querySelector("#use-openai");
const personality = document.querySelector("#personality");
const sharingNote = document.querySelector("#sharing-note");
const replySource = document.createElement("small");
replySource.id = "reply-source";
replySource.hidden = true;
dialogue.after(replySource);
const moodDemo = controls.querySelector('[data-demo="mood"]');
const checkInPrompt = "How are you feeling?";
let currentReply;

const animator = new DuckAnimator({
  canvas,
  spriteConfig: CAMPUS_DUCK_SPRITE,
  pixelScale: 6,
  onStateChange(state) {
    stateLabel.textContent =
      state === "walk_quack" ? "walking & quacking" : state;
  },
});

const sources = {
  openai: "OpenAI reply",
  local: "Local reply",
  missingkey: "Local reply · No API key configured",
  fallback: "Local reply · OpenAI unavailable",
};

function show({ state, message, source, mood }) {
  replySource.textContent = sources[source] ?? "";
  replySource.hidden = !replySource.textContent;
  for (const button of moods.querySelectorAll("[data-mood]")) {
    if (button.dataset.mood === mood)
      button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }
  dialogue.textContent = message;
  animator.setState(state);
}

// Reminders here are manual demos only. They never submit a mood to Rust.
const demos = {
  idle: { state: "idle", message: checkInPrompt },
  walking: { state: "walking", message: "Let’s take a few steps." },
  sleeping: { state: "sleeping", message: "Time for a little nap." },
  water: { state: "interacting", message: "How about a sip of water?" },
  grass: {
    state: "walking",
    message: "Let’s step outside for some fresh air.",
  },
  mood: { state: "idle", message: checkInPrompt },
  interacting: { state: "interacting", message: "Hello there!" },
  walk_quack: { state: "walk_quack", message: "Quack!" },
};

function runDemo(button) {
  if (controls.disabled || button.disabled) return;
  currentReply = undefined;
  show(demos[button.dataset.demo]);
  if (button.dataset.demo === "mood") {
    moods.querySelector("button").focus();
  }
}

function bindDemos() {
  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-demo]");
    if (button) runDemo(button);
  });
  window.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey ||
      event.target.isContentEditable ||
      event.target.matches?.("input, textarea, select") ||
      !/^[1-6]$/.test(event.key)
    )
      return;

    runDemo(controls.querySelector(`[data-key="${event.key}"]`));
  });
}

async function start() {
  dialogue.textContent = "Waking up…";
  try {
    await animator.init();
  } catch (error) {
    console.error("Duck initialization failed", error);
    dialogue.textContent =
      "The duck couldn’t load. Check graphics support and reload.";
    return;
  }
  setupDuckInteraction(canvas, animator);
  bindDemos();
  controls.disabled = false;
  moodDemo.disabled = true;

  let pet;
  try {
    const studyPanel = document.querySelector("#study-panel");
    pet = await connectPet(
      (reply) => {
        // An event already queued by Tauri can arrive after the view changes.
        if (!studyPanel.hidden) return;
        currentReply = reply;
        show(reply);
      },
      () => {
        if (studyPanel.hidden)
          dialogue.textContent =
            "I couldn’t read that reply. Please try again.";
      },
    );
  } catch (error) {
    console.error("Check-in connection failed", error);
    const note = document.querySelector("#preview-note");
    note.textContent = "Check-ins are unavailable. Reopen EmoWork to retry.";
    note.hidden = false;
    dialogue.textContent = "You can still try the duck demos.";
    return;
  }

  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) pet.disconnect();
  });
  document.querySelector("#preview-note").hidden = !pet.preview;
  options.hidden = pet.preview;
  const studyButton = document.querySelector("#study-open");
  if (!pet.preview)
    setupStudy(studyButton, show, () => show(currentReply ?? demos.mood));
  useOpenAI.checked = false;
  useOpenAI.addEventListener("change", () => {
    personality.disabled = !useOpenAI.checked;
    sharingNote.hidden = !useOpenAI.checked;
  });
  dialogue.textContent = checkInPrompt;
  moods.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-mood]");
    if (!button || moods.disabled || controls.disabled) return;
    const restoreFocus = document.activeElement === button;
    studyButton.disabled = true;
    moods.disabled = controls.disabled = options.disabled = true;
    replySource.hidden = true;
    if (useOpenAI.checked) dialogue.textContent = "Thinking…";
    try {
      await pet.checkIn(
        button.dataset.mood,
        useOpenAI.checked ? personality.value : undefined,
      );
    } catch (error) {
      console.error("Mood check-in failed", error);
      dialogue.textContent = "Check-in failed. Please choose a mood to retry.";
    } finally {
      studyButton.disabled = false;
      moods.disabled = controls.disabled = options.disabled = false;
      if (restoreFocus && document.activeElement === document.body)
        button.focus();
    }
  });
  moodDemo.disabled = false;
  moods.disabled = false;
}

await start();

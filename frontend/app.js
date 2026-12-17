// This is for testing sprite.js and animator.js @Keer

import { CAMPUS_DUCK_SPRITE } from "./sprite.js";
import { DuckAnimator } from "./animator.js";
import { setupDuckInteraction } from "./interaction.js";

const canvas = document.querySelector("#pet-canvas");
const stateLabel = document.querySelector("#current-state");
const animator = new DuckAnimator({
  canvas,
  spriteConfig: CAMPUS_DUCK_SPRITE,
  pixelScale: 6,
});

function setAndShowState(nextState) {
  animator.setState(nextState);
  if (stateLabel) {
    stateLabel.textContent = animator.getState();
  }
}

await animator.init();
setupDuckInteraction(canvas, animator);

// Bind state test buttons
document.querySelectorAll("#state-controls button[data-state]").forEach((btn) => {
  btn.addEventListener("click", () => {
    setAndShowState(btn.dataset.state);
  });
});

// Sync label when click interaction transitions back to idle automatically
canvas.addEventListener("click", () => {
  if (stateLabel) {
    stateLabel.textContent = animator.getState();
  }
});

// Use keyboard 1,2,3,4,5 to test states
window.addEventListener("keydown", (event) => {
  if (event.key === "1") setAndShowState("idle");
  if (event.key === "2") setAndShowState("walking");
  if (event.key === "3") setAndShowState("sleeping");
  if (event.key === "4") setAndShowState("interacting");
  if (event.key === "5") setAndShowState("walk_quack");
});

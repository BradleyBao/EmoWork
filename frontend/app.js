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
  onStateChange(state) {
    if (stateLabel) stateLabel.textContent = state;
  },
});

await animator.init();
setupDuckInteraction(canvas, animator);

// Bind state test buttons
document
  .querySelectorAll("#state-controls button[data-state]")
  .forEach((btn) => {
    btn.addEventListener("click", () => {
      animator.setState(btn.dataset.state);
    });
  });

// Use keyboard 1,2,3,4,5 to test states
window.addEventListener("keydown", (event) => {
  if (event.key === "1") animator.setState("idle");
  if (event.key === "2") animator.setState("walking");
  if (event.key === "3") animator.setState("sleeping");
  if (event.key === "4") animator.setState("interact_happy");
  if (event.key === "5") animator.setState("walk_quack");
  if (event.key === "6") animator.setState("interact_eyes");
  if (event.key === "7") animator.setState("appease");
});

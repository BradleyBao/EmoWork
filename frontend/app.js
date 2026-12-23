// This is for testing sprite.js and animator.js @Keer

import { CAMPUS_DUCK_SPRITE } from "./sprite.js";
import { DuckAnimator } from "./animator.js";
import { setupDuckInteraction } from "./interaction.js";

const canvas = document.querySelector("#pet-canvas");
const stateLabel = document.querySelector("#current-state");
const dialogue_bubble = document.querySelector("#dialogue-bubble");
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

// Walking (move duck)

const speed = 1.2;     // pixels per frame (adjust to make it faster/slower)
const padding = 16;    // keep away from window edges
let x = window.innerWidth - (canvas.offsetWidth || 112) - padding; // start at right edge
let direction = -1; // -1 = left, 1 = right

function isWalking() {
  const current = stateLabel?.textContent?.trim();
  return current === "walking" || current === "walk_quack";
}

function updateDuckPosition() {
  if (!canvas) return requestAnimationFrame(updateDuckPosition);

  const petWidth = canvas.offsetWidth || 112;
  const minX = padding;
  const maxX = Math.max(minX, window.innerWidth - petWidth - padding);

  if (isWalking()) {
    x += direction * speed;

    if (x <= minX) {
      x = minX;
      direction = 1;
    } else if (x >= maxX) {
      x = maxX;
      direction = -1;
    }
  } else {
    x = Math.min(Math.max(x, minX), maxX);
  }

  const flip = direction === 1 ? -1 : 1;
  const isFixed = getComputedStyle(canvas).position === "fixed";

  if (isFixed) {
    canvas.style.left = `${x}px`;
    canvas.style.transform = `scaleX(${flip})`;
  } else {
    // In small-window flex column, translate relative to the center of the window
    const centerOffset = x - (window.innerWidth - petWidth) / 2;
    canvas.style.left = "0px";
    canvas.style.transform = `translateX(${centerOffset}px) scaleX(${flip})`;
  }

  if (dialogue_bubble) {
    dialogue_bubble.style.left = `${x}px`;
  }

  requestAnimationFrame(updateDuckPosition);
}

requestAnimationFrame(updateDuckPosition);
// This is for testing sprite.js and animator.js @Keer

import { CAMPUS_DUCK_SPRITE } from "./sprite.js";
import { DuckAnimator } from "./animator.js";

const canvas = document.querySelector("#pet-canvas");
const animator = new DuckAnimator({
  canvas,
  spriteConfig: CAMPUS_DUCK_SPRITE,
  pixelScale: 6,
});

await animator.init();

// use keyboard 1,2,3,4 to interact
window.addEventListener("keydown", (event) => {
  if (event.key === "1") animator.setState("idle");
  if (event.key === "2") animator.setState("walking");
  if (event.key === "3") animator.setState("sleeping");
  if (event.key === "4") animator.setState("interacting");
});

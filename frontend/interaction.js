import { startWindowDrag } from "./bridge.js";

const DRAG_THRESHOLD = 5;
const DOUBLE_CLICK_DISTANCE = 5;
const DOUBLE_CLICK_DELAY = 300;

/**
 * Recognize clicks and window drags starting on the duck canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {import('./animator.js').DuckAnimator} animator
 */
export function setupDuckInteraction(canvas, animator) {
  if (!canvas || !animator) return;

  let press = null;
  let pendingClick = null;

  function singleClick() {
    pendingClick = null;
    if (animator.getState() === "idle") {
      animator.triggerInteraction();
    }
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || press) return;

    press = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener("pointermove", (event) => {
    if (press?.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_THRESHOLD) return;

    // The native move can take over before the webview sees a pointerup.
    press = null;
    canvas.releasePointerCapture(event.pointerId);
    startWindowDrag().catch((error) => console.warn("Could not drag the desktop window:", error));
  });

  canvas.addEventListener("pointerup", (event) => {
    if (press?.id !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    press = null;
    if (event.button !== 0 || distance >= DRAG_THRESHOLD) return;

    const { clientX: x, clientY: y, pointerType, timeStamp } = event;
    if (pendingClick) {
      clearTimeout(pendingClick.timer);
      const isDoubleClick =
        pendingClick.pointerType === pointerType &&
        timeStamp - pendingClick.timeStamp <= DOUBLE_CLICK_DELAY &&
        Math.hypot(x - pendingClick.x, y - pendingClick.y) <= DOUBLE_CLICK_DISTANCE;
      if (isDoubleClick) {
        pendingClick = null;
        if (animator.getState() === "idle") {
          animator.setState("walk_quack", { returnTo: "idle" });
        }
        return;
      }
      singleClick();
    }

    pendingClick = { x, y, pointerType, timeStamp, timer: setTimeout(singleClick, DOUBLE_CLICK_DELAY) };
  });

  for (const type of ["pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(type, (event) => {
      if (press?.id === event.pointerId) press = null;
    });
  }
  window.addEventListener("blur", () => {
    press = null;
  });
}

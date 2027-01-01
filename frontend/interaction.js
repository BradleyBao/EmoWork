import { startWindowDrag, getCursorPosition } from "./bridge.js";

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
    if (
      Math.hypot(event.clientX - press.x, event.clientY - press.y) <
      DRAG_THRESHOLD
    )
      return;

    // The native move can take over before the webview sees a pointerup.
    press = null;
    canvas.releasePointerCapture(event.pointerId);
    startWindowDrag().catch((error) =>
      console.warn("Could not drag the desktop window:", error),
    );
  });

  canvas.addEventListener("pointerup", (event) => {
    if (press?.id !== event.pointerId) return;
    const distance = Math.hypot(
      event.clientX - press.x,
      event.clientY - press.y,
    );
    press = null;
    if (event.button !== 0 || distance >= DRAG_THRESHOLD) return;

    const { clientX: x, clientY: y, pointerType, timeStamp } = event;
    if (pendingClick) {
      clearTimeout(pendingClick.timer);
      const isDoubleClick =
        pendingClick.pointerType === pointerType &&
        timeStamp - pendingClick.timeStamp <= DOUBLE_CLICK_DELAY &&
        Math.hypot(x - pendingClick.x, y - pendingClick.y) <=
          DOUBLE_CLICK_DISTANCE;
      if (isDoubleClick) {
        pendingClick = null;
        if (animator.getState() === "idle") {
          animator.setState("walk_quack", { returnTo: "idle" });
        }
        return;
      }
      singleClick();
    }

    pendingClick = {
      x,
      y,
      pointerType,
      timeStamp,
      timer: setTimeout(singleClick, DOUBLE_CLICK_DELAY),
    };
  });

  for (const type of ["pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(type, (event) => {
      if (press?.id === event.pointerId) press = null;
    });
  }

  // Track cursor on a 3x4 Cartesian grid with hysteresis + debounce while in interact_eyes
  const EYE_POLL_MS = 50;
  const EYE_DEBOUNCE_MS = 40;
  const HYSTERESIS_HALF = 8; // 16px total deadband across every grid boundary
  // Matches sprite.js interact_eyes order: col ∈ {-2,-1,0,1}, row ∈ {-1,0,1}
  const EYE_GRID_TO_INDEX = {
    "0,0": 0,
    "0,-1": 1,
    "1,-1": 2,
    "1,0": 3,
    "1,1": 4,
    "0,1": 5,
    "-1,1": 6,
    "-1,0": 7,
    "-1,-1": 8,
    "-2,0": 9,
    "-2,-1": 10,
    "-2,1": 11,
  };

  let currentCol = 0;
  let currentRow = 0;
  let pendingEyeKey = null;
  let eyeDebounceTimer = null;

  function stepAxis(value, current, min, max, boundaries) {
    let next = current;
    while (next > min && value < boundaries[next - min - 1] - HYSTERESIS_HALF) {
      next -= 1;
    }
    while (next < max && value > boundaries[next - min] + HYSTERESIS_HALF) {
      next += 1;
    }
    return next;
  }

  function updateEyeDirection(clientX, clientY) {
    if (animator.getState() !== "interact_eyes") return;
    const rect = canvas.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);

    const nextCol = stepAxis(dx, currentCol, -2, 1, [-140, -36, 36]);
    const nextRow = stepAxis(dy, currentRow, -1, 1, [-36, 36]);
    const key = `${nextCol},${nextRow}`;

    if (nextCol === currentCol && nextRow === currentRow) {
      if (eyeDebounceTimer) {
        clearTimeout(eyeDebounceTimer);
        eyeDebounceTimer = null;
        pendingEyeKey = null;
      }
      return;
    }

    if (key === pendingEyeKey) return;
    pendingEyeKey = key;
    if (eyeDebounceTimer) clearTimeout(eyeDebounceTimer);
    eyeDebounceTimer = setTimeout(() => {
      eyeDebounceTimer = null;
      pendingEyeKey = null;
      if (animator.getState() !== "interact_eyes") return;
      currentCol = nextCol;
      currentRow = nextRow;
      animator.setEyeDirection(EYE_GRID_TO_INDEX[key] ?? 0);
    }, EYE_DEBOUNCE_MS);
  }

  // Instant tracking inside the window (and in regular browsers)
  window.addEventListener("pointermove", (event) => {
    updateEyeDirection(event.clientX, event.clientY);
  });

  // Global cursor polling in Tauri so tracking works outside the transparent window
  if (window.__TAURI__?.core?.invoke) {
    let polling = false;
    setInterval(async () => {
      if (polling || animator.getState() !== "interact_eyes") return;
      polling = true;
      try {
        const pos = await getCursorPosition();
        if (pos) updateEyeDirection(pos.x, pos.y);
      } finally {
        polling = false;
      }
    }, EYE_POLL_MS);
  }

  window.addEventListener("blur", () => {
    press = null;
  });
}

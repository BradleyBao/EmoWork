// Mouse interactions (click on idle duck to play happy interaction; dragging/patrolling TODO)

/**
 * Bind click interaction so clicking the duck while idle transitions to the happy animation.
 * @param {HTMLCanvasElement} canvas
 * @param {import('./animator.js').DuckAnimator} animator
 */
export function setupDuckInteraction(canvas, animator) {
  if (!canvas || !animator) return;

  canvas.style.cursor = "pointer";
  canvas.addEventListener("click", () => {
    if (animator.getState() === "idle") {
      animator.triggerInteraction();
    }
  });
}

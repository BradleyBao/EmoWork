// Mouse interactions (click on idle duck to play a single wing flap; dragging/patrolling TODO)

/**
 * Bind click interaction so clicking the duck while idle triggers a one-shot interaction.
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

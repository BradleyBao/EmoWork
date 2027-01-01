// Procedural rendering engine (subtle 1-2px pixel-art motion + state transitions)

import {
  Application,
  Assets,
  Container,
  Graphics,
  Sprite,
  TextureStyle,
} from "pixi.js";

// Keep pixel edges crisp
TextureStyle.defaultOptions.scaleMode = "nearest";

const STATE_SPEEDS = {
  idle: 0.08,
  walking: 0.13,
  walk_quack: 0.1,
  sleeping: 0.06,
  interact_happy: 0.12,
  interact_eyes: 0.08,
  appease: 0.08,
};

// Subtle 10-frame sequences (logical pixel offsets; at pixelScale=6, 0.17 ~= 1px, 0.33 ~= 2px)
const STATE_FRAMES = {
  idle: [
    { tex: 1, dy: 0.0 },
    { tex: 1, dy: 0.0 },
    { tex: 1, dy: -0.2 },
    { tex: 1, dy: -0.2 },
    { tex: 1, dy: 0.0 },
    { tex: 1, dy: 0.0 },
    { tex: 1, dy: 0.0 },
    { tex: 1, dy: 0.0 },
    { tex: 0, dy: 0.0 },
    { tex: 0, dy: 0.0 },
  ],
  walking: [
    { tex: 0, dy: 0.0 },
    { tex: 1, dy: -0.15 },
    { tex: 2, dy: -0.3 },
    { tex: 3, dy: -0.15 },
    { tex: 4, dy: 0.0 },
    { tex: 5, dy: -0.15 },
    { tex: 4, dy: -0.3 },
    { tex: 3, dy: -0.15 },
    { tex: 2, dy: 0.0 },
    { tex: 1, dy: -0.15 },
  ],
  walk_quack: [
    { tex: 0, dy: 0.0 },
    { tex: 1, dy: -0.15 },
    { tex: 2, dy: -0.3 },
    { tex: 3, dy: -0.35, quack: true },
    { tex: 3, dy: -0.2 },
    { tex: 4, dy: 0.0 },
    { tex: 5, dy: -0.15 },
    { tex: 0, dy: 0.0 },
    { tex: 0, dy: 0.3 },
  ],
  sleeping: [
    { tex: 0, dy: 0.0 },
    { tex: 0, dy: -0.1 },
    { tex: 1, dy: -0.15 },
    { tex: 1, dy: -0.2 },
    { tex: 2, dy: -0.25 },
    { tex: 2, dy: -0.2 },
    { tex: 3, dy: -0.1 },
    { tex: 3, dy: 0.0 },
    { tex: 0, dy: 0.1 },
    { tex: 0, dy: 0.0 },
  ],
  interact_happy: [
    { tex: 0, dy: 0.0 },
    { tex: 1, dy: -0.2 },
    { tex: 2, dy: -0.35 },
    { tex: 2, dy: -0.5 },
    { tex: 2, dy: -0.35 },
    { tex: 2, dy: -0.15 },
    { tex: 2, dy: -0.3 },
    { tex: 1, dy: -0.2 },
    { tex: 0, dy: -0.1 },
    { tex: 0, dy: 0.0 },
  ],
  appease: [
    { tex: 0, dy: 0.0, rot: 0.0 },
    { tex: 1, dy: 0.0, rot: -0.04 },
    { tex: 2, dy: -0.1, rot: -0.07 },
    { tex: 3, dy: -0.15, rot: -0.09 },
    { tex: 3, dy: -0.05, rot: -0.06 },
    { tex: 3, dy: -0.15, rot: -0.09 },
    { tex: 3, dy: -0.05, rot: -0.06 },
    { tex: 2, dy: -0.05, rot: -0.05 },
    { tex: 1, dy: 0.0, rot: -0.02 },
    { tex: 0, dy: 0.0, rot: 0.0 },
  ],
};

// The sprite supplies the wing motion. Draw only the check-in accents.
function drawReaction(layer, state, pose, frame) {
  layer.clear();
  if (state === "happy") {
    const note = (x, y, color) => {
      layer
        .rect(x, y + 3, 2, 1.5)
        .rect(x + 1, y, 1, 3)
        .rect(x + 2, y + 0.5, 1.5, 1)
        .fill(color);
    };
    note(0.5, 1.5 + pose.dy, 0x0d9488);
    note(20, 2.5 + Math.abs(frame - 5) * 0.5, 0xc64f7d);
  } else if (state === "appease") {
    // Leave room for the sprite's question mark on the right.
    const top = 0.5 + Math.abs(frame - 5) * 0.2;
    layer
      .rect(1, top, 1.5, 1)
      .rect(3.5, top, 1.5, 1)
      .rect(0.5, top + 1, 5, 1.5)
      .rect(1.5, top + 2.5, 3, 1)
      .rect(2.5, top + 3.5, 1, 1)
      .fill(0xe14d69)
      .rect(1, top + 1, 1, 1)
      .fill(0xffc2c8);
  }
}

export class DuckAnimator {
  /**
   * @param {object} options
   * @param {HTMLCanvasElement} options.canvas - for canvas
   * @param {object} options.spriteConfig - objects from sprite.js
   * @param {number} [options.pixelScale=6] - pixel magnification
   * @param {function(string): void} [options.onStateChange] - called when a state is set
   */
  constructor({ canvas, spriteConfig, pixelScale = 6, onStateChange }) {
    if (!canvas) {
      throw new Error("DuckAnimator requires a target <canvas> element.");
    }
    this.canvas = canvas;
    this.spriteConfig = spriteConfig;
    this.pixelScale = pixelScale;
    this.onStateChange = onStateChange;

    this.app = null;
    this.stageContainer = new Container();
    this.reaction = new Graphics();
    this.duckSprite = new Sprite();

    this.textureMap = new Map(); // path -> Texture
    this.currentState = "idle";
    this.currentTextures = [];
    this.currentSequence = [];
    this.frameIndex = 0;
    this.elapsedFrames = 0;
    this.baseFitScale = 1;
    this.returnState = null;
    this.eyeTargetIndex = 0;
    this.eyeStepElapsed = 0;
    this.initialized = false;
  }

  async init() {
    if (this.initialized) return;

    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const baseSize = this.spriteConfig.frameSize || { width: 32, height: 32 };
    const logicalWidth = baseSize.width * this.pixelScale;
    const logicalHeight = baseSize.height * this.pixelScale;

    this.app = new Application();
    await this.app.init({
      canvas: this.canvas,
      width: logicalWidth,
      height: logicalHeight,
      resolution: dpr,
      autoDensity: true,
      backgroundAlpha: 0,
      antialias: false,
      roundPixels: true,
    });

    this.stageContainer.scale.set(this.pixelScale);
    this.stageContainer.roundPixels = true;
    this.duckSprite.roundPixels = true;
    this.duckSprite.anchor.set(0.5);
    this.duckSprite.position.set(baseSize.width / 2, baseSize.height / 2);

    this.stageContainer.addChild(this.reaction, this.duckSprite);
    this.app.stage.addChild(this.stageContainer);

    await this.preloadAnimations();
    this.setState(this.currentState);

    this.app.ticker.add(this._update, this);
    this.initialized = true;
  }

  async preloadAnimations() {
    const animations = this.spriteConfig.animations || {};
    const uniquePaths = new Set();

    Object.values(animations).forEach((paths) => {
      if (Array.isArray(paths)) {
        paths.forEach((p) => p && uniquePaths.add(p));
      }
    });

    await Promise.all(
      Array.from(uniquePaths).map(async (path) => {
        try {
          const texture = await Assets.load(path);
          texture.source.scaleMode = "nearest";
          this.textureMap.set(path, texture);
        } catch (err) {
          console.warn(`[DuckAnimator] Failed to load texture: ${path}`, err);
        }
      }),
    );
  }

  _applyFrameTexture(texture) {
    if (!texture) return;
    this.duckSprite.texture = texture;

    const baseSize = this.spriteConfig.frameSize || { width: 32, height: 32 };
    const texWidth = texture.width || baseSize.width;
    const texHeight = texture.height || baseSize.height;
    this.baseFitScale = Math.min(
      baseSize.width / texWidth,
      baseSize.height / texHeight,
    );
    this.duckSprite.scale.set(this.baseFitScale);
  }

  _applySequenceFrame(index) {
    if (this.currentTextures.length === 0) return;
    const seq = this.currentSequence;
    const pose =
      seq.length > 0 ? seq[index % seq.length] : { tex: index, dy: 0 };

    const texture =
      this.currentTextures[pose.tex % this.currentTextures.length];
    this._applyFrameTexture(texture);

    const baseSize = this.spriteConfig.frameSize || { width: 32, height: 32 };
    this.duckSprite.position.set(
      baseSize.width / 2,
      baseSize.height / 2 + (pose.dy || 0),
    );
    this.duckSprite.rotation = pose.rot || 0;
    drawReaction(this.reaction, this.currentState, pose, index);

    if (pose.quack) {
      this._playQuackSound();
    }
  }

  _playQuackSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {});
      }
      const now = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.09);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.16);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.19);
    } catch {
      // Ignore audio errors when autoplay is restricted or unavailable
    }
  }

  /**
   * @param {string} nextState
   * @param {object} [options]
   * @param {string|null} [options.returnTo=null] - optional state to return to after 1 cycle
   */
  setState(nextState, { returnTo = null } = {}) {
    const animations = this.spriteConfig.animations || {};
    // Happy loops with notes. A click uses the same frames once without notes.
    let clip =
      nextState === "happy" || nextState === "interacting"
        ? "interact_happy"
        : nextState;
    if (!animations[clip]) {
      clip = "idle";
      nextState = "idle";
    }
    const paths = animations[clip] || [];
    const textures = paths
      .map((path) => this.textureMap.get(path))
      .filter(Boolean);

    if (textures.length === 0) return;

    this.currentState = nextState;
    this.currentTextures = textures;
    this.currentSequence = STATE_FRAMES[clip] || [];
    this.currentSpeed = STATE_SPEEDS[clip] ?? 0.08;
    this.frameIndex = 0;
    this.elapsedFrames = 0;
    this.returnState =
      returnTo ?? (nextState === "interacting" ? "idle" : null);
    this._applySequenceFrame(0);
    // WebKit can pause animation frames while still delivering desktop replies.
    this.app?.render();
    this.onStateChange?.(nextState);
  }

  /** Play the happy/interacting animation once and return to idle. */
  triggerInteraction() {
    this.setState("interacting");
  }

  /** Set the target eye direction (0..11 matching sprite.js interact_eyes). */
  setEyeDirection(index) {
    if (
      this.currentState !== "interact_eyes" ||
      this.currentTextures.length === 0
    )
      return;
    const maxIdx = this.currentTextures.length - 1;
    this.eyeTargetIndex = Math.max(0, Math.min(maxIdx, index | 0));
  }

  _showEyeFrame(index) {
    this.frameIndex = index;
    this._applyFrameTexture(this.currentTextures[index]);
    const baseSize = this.spriteConfig.frameSize || { width: 32, height: 32 };
    this.duckSprite.position.set(baseSize.width / 2, baseSize.height / 2);
    this.duckSprite.rotation = 0;
  }

  _stepEyeTransition() {
    // 3x4 Cartesian grid mapping for sprite.js interact_eyes indices: col ∈ {-2,-1,0,1}, row ∈ {-1,0,1}
    const INDEX_TO_GRID = [
      [0, 0], // 0: center
      [0, -1], // 1: mid-up
      [1, -1], // 2: mid-up-right
      [1, 0], // 3: mid-right
      [1, 1], // 4: mid-down-right
      [0, 1], // 5: mid-down
      [-1, 1], // 6: mid-down-left
      [-1, 0], // 7: mid-left
      [-1, -1], // 8: mid-up-left
      [-2, 0], // 9: far-left
      [-2, -1], // 10: far-left-up
      [-2, 1], // 11: far-left-down
    ];
    const [curCol, curRow] = INDEX_TO_GRID[this.frameIndex] || [0, 0];
    const [tgtCol, tgtRow] = INDEX_TO_GRID[this.eyeTargetIndex] || [0, 0];
    if (curCol === tgtCol && curRow === tgtRow) return;

    // Move one cell per axis along the shortest monotonic grid path (no dipping through center)
    const nextCol = curCol + Math.sign(tgtCol - curCol);
    const nextRow = curRow + Math.sign(tgtRow - curRow);
    const nextIndex = INDEX_TO_GRID.findIndex(
      ([c, r]) => c === nextCol && r === nextRow,
    );
    this._showEyeFrame(nextIndex >= 0 ? nextIndex : this.eyeTargetIndex);
  }

  getState() {
    return this.currentState;
  }

  setScale(nextScale) {
    if (!nextScale || nextScale <= 0) return;
    this.pixelScale = nextScale;
    this.stageContainer.scale.set(nextScale);

    const baseSize = this.spriteConfig.frameSize || { width: 32, height: 32 };
    if (this.app?.renderer) {
      this.app.renderer.resize(
        baseSize.width * nextScale,
        baseSize.height * nextScale,
      );
    }
  }

  _update(ticker) {
    if (this.currentState === "interact_eyes") {
      if (
        this.currentTextures.length > 0 &&
        this.frameIndex !== this.eyeTargetIndex
      ) {
        this.eyeStepElapsed += ticker.deltaTime;
        // ~60ms per step at 60fps (deltaTime ~= 1 per frame)
        if (this.eyeStepElapsed >= 3.5) {
          this.eyeStepElapsed = 0;
          this._stepEyeTransition();
        }
      }
      return;
    }

    const totalFrames =
      this.currentSequence.length || this.currentTextures.length;
    if (totalFrames <= 1) return;

    this.elapsedFrames += this.currentSpeed * ticker.deltaTime;

    if (this.elapsedFrames >= 1) {
      const step = Math.floor(this.elapsedFrames);
      this.elapsedFrames -= step;
      const nextIndex = this.frameIndex + step;

      if (this.returnState && nextIndex >= totalFrames) {
        const nextState = this.returnState;
        this.returnState = null;
        this.setState(nextState);
        return;
      }

      this.frameIndex = nextIndex % totalFrames;
      this._applySequenceFrame(this.frameIndex);
    }
  }

  destroy() {
    if (this.app) {
      this.app.ticker?.remove(this._update, this);
      this.app.destroy(true, { children: true });
      this.app = null;
    }
    this.initialized = false;
  }
}

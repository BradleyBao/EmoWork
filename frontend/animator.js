// Procedural rendering engine (subtle 1-2px pixel-art motion + state transitions)

import { Application, Assets, Container, Graphics, Sprite, TextureStyle } from "pixi.js";

// Keep pixel edges crisp
TextureStyle.defaultOptions.scaleMode = "nearest";

const STATE_SPEEDS = {
  idle: 0.08,
  walking: 0.13,
  walk_quack: 0.10,
  sleeping: 0.06,
  interacting: 0.12,
  happy: 0.13,
  appease: 0.06,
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
  happy: [
    { tex: 1, dy: 0 },
    { tex: 2, dy: -0.4 },
    { tex: 2, dy: -0.8 },
    { tex: 2, dy: -0.4 },
    { tex: 1, dy: 0 },
    { tex: 0, dy: 0 },
    { tex: 1, dy: -0.2 },
    { tex: 2, dy: -0.5 },
    { tex: 2, dy: -0.2 },
    { tex: 1, dy: 0 },
  ],
  appease: [
    { tex: 1, lift: 1 },
    { tex: 1, lift: 1.5 },
    { tex: 1, lift: 2 },
    { tex: 1, lift: 2 },
    { tex: 1, lift: 1.5 },
    { tex: 1, lift: 1 },
    { tex: 1, lift: 0.5 },
    { tex: 0, lift: 0 },
    { tex: 1, lift: 0 },
    { tex: 1, lift: 0.5 },
  ],
  interacting: [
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
};

// Pixel accents in the duck's 24 × 24 frame. Draw behind the body so the
// shoulder stays hidden as the far wing reaches out.
function drawReaction(layer, state, pose, frame) {
  layer.clear();
  if (state === "happy") {
    const note = (x, y, color) => {
      layer.rect(x, y + 3, 2, 1.5)
        .rect(x + 1, y, 1, 3)
        .rect(x + 2, y + 0.5, 1.5, 1).fill(color);
    };
    note(0.5, 1.5 + pose.dy, 0x0d9488);
    note(20, 2.5 + Math.abs(frame - 5) * 0.5, 0xc64f7d);
  } else if (state === "appease") {
    const tip = 10.5 - pose.lift * 2.5;
    const elbow = 13.5 - pose.lift * 1.5;
    layer.rect(0.5, tip, 2, 1.25).fill(0xc5c6c8)
      .rect(0.5, tip + 1.25, 2.5, elbow - tip - 1.25)
      .rect(1.5, elbow, 3, 15 - elbow)
      .rect(3, 13.5, 3, 2.5).fill(0x9d9ea2)
      .rect(0.5, tip + 1.25, 1, elbow - tip - 1.25)
      .rect(1.5, elbow, 1.25, 15 - elbow)
      .rect(2.75, 15, 3, 1.25).fill(0x77787d)
      .rect(2.75, 13.5, 1.25, 1.5).fill(0x484b54);

    const top = 4 - pose.lift;
    layer.rect(15.5, top, 2, 1).rect(18.5, top, 2, 1)
      .rect(14.5, top + 1, 7, 2).rect(15.5, top + 3, 5, 1)
      .rect(16.5, top + 4, 3, 1).rect(17.5, top + 5, 1, 1).fill(0xe14d69)
      .rect(15.5, top + 1, 1, 1).fill(0xffc2c8);
  }
}

export class DuckAnimator {
  /**
   * @param {object} options
   * @param {HTMLCanvasElement} options.canvas - for canvas
   * @param {object} options.spriteConfig - objects from sprite.js
   * @param {(state: string) => void} [options.onStateChange]
   * @param {number} [options.pixelScale=6] - pixel magnification
   */
  constructor({ canvas, spriteConfig, pixelScale = 6, onStateChange }) {
    if (!canvas) {
      throw new Error("DuckAnimator requires a target <canvas> element.");
    }
    this.canvas = canvas;
    this.onStateChange = onStateChange;
    this.spriteConfig = spriteConfig;
    this.pixelScale = pixelScale;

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
      })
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
      baseSize.height / texHeight
    );
    this.duckSprite.scale.set(this.baseFitScale);
  }

  _applySequenceFrame(index) {
    if (this.currentTextures.length === 0) return;
    const seq = this.currentSequence;
    const pose = seq.length > 0 ? seq[index % seq.length] : { tex: index, dy: 0 };

    const texture = this.currentTextures[pose.tex % this.currentTextures.length];
    this._applyFrameTexture(texture);

    const baseSize = this.spriteConfig.frameSize || { width: 32, height: 32 };
    this.duckSprite.position.set(
      baseSize.width / 2,
      baseSize.height / 2 + (pose.dy || 0)
    );
    this.duckSprite.rotation = 0;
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
    const targetState = animations[nextState] ? nextState : "idle";
    const paths = animations[targetState] || [];
    const textures = paths
      .map((path) => this.textureMap.get(path))
      .filter(Boolean);

    if (textures.length === 0) return;

    this.currentState = targetState;
    this.currentTextures = textures;
    this.currentSequence = STATE_FRAMES[targetState] || [];
    this.frameIndex = 0;
    this.elapsedFrames = 0;
    this.returnState = returnTo ?? (targetState === "interacting" ? "idle" : null);
    this._applySequenceFrame(0);
    // WebKit can suspend animation frames while IPC still delivers new states.
    // Paint the first frame alongside the new dialogue, even with a paused ticker.
    this.app?.render();
    this.onStateChange?.(this.currentState);
  }

  /** Play the click interaction once and return to idle. */
  triggerInteraction() {
    this.setState("interacting", { returnTo: "idle" });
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
        baseSize.height * nextScale
      );
    }
  }

  _update(ticker) {
    const totalFrames =
      this.currentSequence.length || this.currentTextures.length;
    if (totalFrames <= 1) return;

    const speed = STATE_SPEEDS[this.currentState] ?? 0.08;
    this.elapsedFrames += speed * ticker.deltaTime;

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

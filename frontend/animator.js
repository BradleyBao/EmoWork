// TODO Procedural rendering engine (breathing, blinking, eye tracking, jump/teleport effects, "Zzz" particles)

import { Application, Assets, Container, Sprite, TextureStyle } from "pixi.js";
//Pixi
// for nearest
TextureStyle.defaultOptions.scaleMode = "nearest";

const STATE_SPEEDS = {
  idle: 0.05,
  walking: 0.12,
  sleeping: 0.02,
  interacting: 0.1,
};

export class DuckAnimator {
  /**
   * @param {object} options
   * @param {HTMLCanvasElement} options.canvas - for canvas
   * @param {object} options.spriteConfig - objects from sprite.js
   * @param {number} [options.pixelScale=6] - pixel maximation
   */
  constructor({ canvas, spriteConfig, pixelScale = 6 }) {
    if (!canvas) {
      throw new Error("DuckAnimator requires a target <canvas> element.");
    }
    this.canvas = canvas;
    this.spriteConfig = spriteConfig;
    this.pixelScale = pixelScale;

    this.app = null;
    this.stageContainer = new Container();
    this.duckSprite = new Sprite();

    this.textureMap = new Map(); // path -> Texture
    this.currentState = "idle";
    this.currentTextures = [];
    this.frameIndex = 0;
    this.elapsedFrames = 0;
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

    this.stageContainer.addChild(this.duckSprite);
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
    const fitScale = Math.min(baseSize.width / texWidth, baseSize.height / texHeight);
    this.duckSprite.scale.set(fitScale);
  }

// change duck action: 'idle' | 'walking' | 'sleeping' | 'interacting'
/** @param {string} nextState */
  setState(nextState) {
    const animations = this.spriteConfig.animations || {};
    const targetState = animations[nextState] ? nextState : "idle";
    const paths = animations[targetState] || [];
    const textures = paths
      .map((path) => this.textureMap.get(path))
      .filter(Boolean);

    if (textures.length === 0) return;

    this.currentState = targetState;
    this.currentTextures = textures;
    this.frameIndex = 0;
    this.elapsedFrames = 0;
    this._applyFrameTexture(this.currentTextures[0]);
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
    if (this.currentTextures.length <= 1) return;

    const speed = STATE_SPEEDS[this.currentState] ?? 0.06;
    this.elapsedFrames += speed * ticker.deltaTime;

    if (this.elapsedFrames >= 1) {
      const step = Math.floor(this.elapsedFrames);
      this.elapsedFrames -= step;
      this.frameIndex = (this.frameIndex + step) % this.currentTextures.length;
      this._applyFrameTexture(this.currentTextures[this.frameIndex]);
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

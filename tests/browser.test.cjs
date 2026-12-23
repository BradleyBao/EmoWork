// Run against the static frontend with Playwright installed under tests/ (see README).
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const url = process.env.EMOWORK_TEST_URL || "http://127.0.0.1:48763";
let browser;
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--enable-unsafe-swiftshader"],
  });
});
after(async () => browser?.close());

async function openApp(t, setup) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (!response.ok()) errors.push(response.url());
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  if (setup) await page.addInitScript(setup);
  await page.goto(url);
  await page.waitForSelector("#state-controls:enabled", { state: "attached" });
  return page;
}

test("browser preview, demo shortcuts, click recovery and small windows", async (t) => {
  const page = await openApp(t);
  const state = () => page.textContent("#current-state");
  assert.equal(await page.isVisible("#preview-note"), true);
  assert.ok(await page.isHidden("#dialogue-options"));
  for (const [mood, pose, text] of [
    ["happy", "happy", /song/],
    ["calm", "idle", /company/],
    ["tired", "appease", /rest/],
    ["stressed", "appease", /breath/],
  ]) {
    await page.click(`[data-mood="${mood}"]`);
    assert.equal(
      await page.getAttribute("[aria-current=true]", "data-mood"),
      mood,
    );
    assert.equal(await state(), pose);
    assert.match(await page.textContent("#dialogue-text"), text);
  }
  for (const [key, pose, text] of [
    ["1", "idle", /feeling/],
    ["2", "walking", /steps/],
    ["3", "sleeping", /nap/],
    ["4", "interacting", /water/],
    ["5", "walking", /outside/],
    ["6", "idle", /feeling/],
  ]) {
    await page.keyboard.press(key);
    assert.equal(await state(), pose);
    assert.match(await page.textContent("#dialogue-text"), text);
  }
  assert.equal(await page.locator("[aria-current=true]").count(), 0);
  assert.equal(await page.getAttribute(":focus", "data-mood"), "happy");
  await page.keyboard.press("Control+3");
  assert.equal(await state(), "idle");
  await page.click("#pet-canvas");
  assert.equal(await state(), "interacting");
  await page.waitForFunction(
    () => document.querySelector("#current-state").textContent === "idle",
  );
  await page.click("summary");
  for (const demo of ["interacting", "walk_quack", "idle"]) {
    await page.click(`[data-demo="${demo}"]`);
    assert.equal(
      await state(),
      demo === "walk_quack" ? "walking & quacking" : demo,
    );
  }
  for (const [width, height] of [
    [800, 600],
    [500, 500],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    const fits = await page
      .locator("#app")
      .evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.querySelector("#mood-checkin").getBoundingClientRect().bottom <=
            innerHeight,
      );
    assert.ok(fits, `check-in at ${width}x${height}`);
  }
});

test("desktop waits for its one listener, prevents double submits and recovers after failure", async (t) => {
  const page = await openApp(t, () => {
    window.calls = [];
    window.__TAURI__ = {
      event: {
        listen: (name, handler) =>
          new Promise((resolve) => {
            window.calls.push(name);
            window.emit = (payload) => handler({ payload });
            window.ready = () => resolve(() => window.calls.push("unlisten"));
          }),
      },
      core: {
        invoke(command, args) {
          window.calls.push([command, args]);
          return new Promise((resolve, reject) => {
            window.finish = resolve;
            window.fail = () => reject(new Error("busy"));
          });
        },
      },
    };
  });
  assert.ok(await page.isDisabled("[data-mood=happy]"));
  await page.evaluate(() => window.ready());
  await page.click("[data-mood=tired]");
  assert.ok(await page.isHidden("#preview-note"));
  assert.ok(await page.isDisabled("[data-mood=happy]"));
  await page.evaluate(() =>
    document.querySelector("[data-mood=happy]").click(),
  );
  await page.evaluate(() => window.fail());
  await page.waitForSelector("#mood-checkin:enabled");
  assert.match(await page.textContent("#dialogue-text"), /retry/);
  await page.click("[data-mood=happy]");
  await page.evaluate(() => {
    window.emit({
      kind: "check_in",
      mood: "happy",
      state: "happy",
      source: "local",
      message: "<b>Native reply</b>",
    });
    window.finish();
  });
  assert.equal(await page.textContent("#current-state"), "happy");
  assert.equal(await page.textContent("#dialogue-text"), "<b>Native reply</b>");
  assert.equal(await page.locator("#dialogue-text b").count(), 0);
  await page.keyboard.press("4");
  await page.keyboard.press("5");
  await page.keyboard.press("6");
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pagehide")),
  );
  assert.deepEqual(await page.evaluate(() => window.calls), [
    "pet-directive",
    ["check_in_mood", { mood: "tired" }],
    ["check_in_mood", { mood: "happy" }],
    "unlisten",
  ]);
});

test("failed desktop listener leaves demos usable and never fabricates a reply", async (t) => {
  const page = await openApp(t, () => {
    window.__TAURI__ = {
      event: {
        async listen() {
          throw new Error("unavailable");
        },
      },
      core: {
        invoke() {
          throw new Error("unexpected command");
        },
      },
    };
  });
  assert.ok(await page.isDisabled("[data-mood=tired]"));
  await page.keyboard.press("2");
  assert.equal(await page.textContent("#current-state"), "walking");
  assert.match(await page.textContent("#preview-note"), /unavailable/);
});

test("OpenAI is opt-in, shows the response source and recovers after fallback", async (t) => {
  const page = await openApp(t, () => {
    window.calls = [];
    window.__TAURI__ = {
      event: {
        async listen(_, handler) {
          window.respond = (payload) => {
            handler({ payload });
            window.finish();
          };
          return () => {};
        },
      },
      core: {
        invoke(command, args) {
          window.calls.push([command, args]);
          return new Promise((resolve) => {
            window.finish = resolve;
          });
        },
      },
    };
  });
  await page.setViewportSize({ width: 500, height: 500 });
  const respond = async (source, message) => {
    await page.evaluate((payload) => window.respond(payload), {
      source,
      message,
      kind: "check_in",
      mood: "tired",
      state: "appease",
    });
    await page.waitForSelector("#mood-checkin:enabled");
    assert.equal(await page.textContent("#dialogue-text"), message);
    assert.equal(await page.textContent("#current-state"), "appease");
  };
  assert.equal(await page.isChecked("#use-openai"), false);
  assert.ok(await page.isDisabled("#personality"));
  await page.check("#use-openai");
  assert.ok(await page.isVisible("#sharing-note"));
  await page.selectOption("#personality", "calm");
  await page.click("[data-mood=tired]");
  assert.match(await page.textContent("#dialogue-text"), /Thinking/);
  assert.ok(await page.isDisabled("#use-openai"));
  await page.keyboard.press("4");
  assert.match(await page.textContent("#dialogue-text"), /Thinking/);
  await respond("fallback", "Take a rest.");
  assert.match(
    await page.textContent("#reply-source"),
    /Local reply.*unavailable/,
  );
  await page.selectOption("#personality", "energetic");
  await page.click("[data-mood=tired]");
  await respond("openai", "A little nap sounds lovely.");
  assert.equal(await page.textContent("#reply-source"), "OpenAI reply");
  await page.uncheck("#use-openai");
  await page.click("[data-mood=tired]");
  await respond("local", "Rest your eyes.");
  assert.equal(await page.textContent("#reply-source"), "Local reply");
  assert.deepEqual(await page.evaluate(() => window.calls), [
    ["check_in_mood", { mood: "tired", personality: "calm" }],
    ["check_in_mood", { mood: "tired", personality: "energetic" }],
    ["check_in_mood", { mood: "tired" }],
  ]);
});

test("check-in reactions loop, a direct interaction ends, and interruptions clear accents", async (t) => {
  const page = await openApp(t);
  const frames = await page.evaluate(async () => {
    const { DuckAnimator } = await import("/animator.js");
    const { CAMPUS_DUCK_SPRITE } = await import("/sprite.js");
    const duck = new DuckAnimator({
      canvas: document.createElement("canvas"),
      spriteConfig: CAMPUS_DUCK_SPRITE,
    });
    // Reuse the page's textures and step the sequence without a second renderer.
    await duck.preloadAnimations();
    return ["happy", "appease", "sleeping", "interacting"].map((state) => {
      duck.setState(state);
      // Advance past an entire sequence without waiting on the display's refresh rate.
      duck._update({ deltaTime: 240 });
      return [duck.getState(), duck.reaction.context.instructions.length > 0];
    });
  });
  assert.deepEqual(frames, [
    ["happy", true],
    ["appease", true],
    ["sleeping", false],
    ["idle", false],
  ]);
});

test("the canvas updates even when the webview pauses animation frames", async (t) => {
  const page = await openApp(t);
  await page.evaluate(async () => {
    const { DuckAnimator } = await import("/animator.js");
    const setState = DuckAnimator.prototype.setState;
    DuckAnimator.prototype.setState = function (...args) {
      this.app.ticker.stop();
      return setState.apply(this, args);
    };
  });
  const canvas = page.locator("#pet-canvas");
  const poses = [];
  for (const mood of ["tired", "happy", "calm", "tired"]) {
    await page.click(`[data-mood="${mood}"]`);
    poses.push(await canvas.screenshot());
  }
  assert.ok(!poses[0].equals(poses[1]), "the heart should give way to notes");
  assert.ok(!poses[1].equals(poses[2]), "Calm should clear the notes");
  assert.ok(
    poses[0].equals(poses[3]),
    "Tired should restore the same first frame",
  );
});

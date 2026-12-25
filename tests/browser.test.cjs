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
  assert.ok(await page.isHidden("#study-open"));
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

async function pauseAnimation(page) {
  await page.evaluate(async () => {
    const { DuckAnimator } = await import("/animator.js");
    const setState = DuckAnimator.prototype.setState;
    DuckAnimator.prototype.setState = function (...args) {
      this.app.ticker.stop();
      return setState.apply(this, args);
    };
  });
}

test("the canvas updates even when the webview pauses animation frames", async (t) => {
  const page = await openApp(t);
  await pauseAnimation(page);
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

function studyDesktop() {
  window.calls = [];
  window.activity = "waiting";
  window.checkIn = {
    kind: "check_in",
    mood: "tired",
    state: "appease",
    message: "Take a breather.",
    source: "local",
  };
  window.__TAURI__ = {
    event: {
      async listen(name, handler) {
        if (name === "pet-directive")
          window.emitCheckIn = () => handler({ payload: window.checkIn });
        return () => {};
      },
    },
    core: {
      async invoke(command, args = {}) {
        window.calls.push([command, args]);
        if (window.failCommand === command) throw "Study unavailable";
        if (command === "preview_study") {
          return {
            participantInstalled: false,
            study: {
              title: "Reading <b>study</b>",
              collectIdleActivity: true,
              idleThresholdSeconds: 60,
              timingMode: "Weekly",
              weeklySessions: [
                { day: 1, startTime: "06:30:00", endTime: "20:30:00" },
              ],
              dataDestination: "Csv",
              requireVerificationCode: true,
              collectKeyboardMetadata: true,
              keyboardPreciseLogging: true,
              collectMouseActivity: true,
              collectWindowActivity: true,
              recordSessionLock: true,
              recordSystemSleep: true,
            },
          };
        }
        if (command === "check_in_mood") window.emitCheckIn();
        if (command === "activity_status")
          return (
            window.studyResult ?? {
              kind: "passive",
              activity: window.activity,
              estimatedMood: null,
              state: window.activity === "idle" ? "sleeping" : "idle",
            }
          );
        return null;
      },
    },
  };
}

test("returning from a nap restores the check-in without resubmitting", async (t) => {
  const page = await openApp(t, studyDesktop);
  await pauseAnimation(page);
  const canvas = page.locator("#pet-canvas");
  await page.click("[data-mood=tired]");
  await page.waitForSelector("[data-mood=tired][aria-current=true]");
  const comforting = await canvas.screenshot();
  await page.evaluate(() => {
    window.activity = "idle";
    window.checkIn = {
      ...window.checkIn,
      mood: "happy",
      state: "happy",
      message: "Late event",
    };
  });
  await page.click("#study-open");
  await page.click("#study-toggle");
  await page.waitForSelector("#study-status[data-state=idle]");
  await page.evaluate(() => window.emitCheckIn());
  assert.equal(await page.textContent("#current-state"), "sleeping");
  assert.ok(await page.isHidden("#reply-source"));
  assert.ok(
    !comforting.equals(await canvas.screenshot()),
    "the study should clear the heart",
  );
  await page.click("#study-back");
  await page.waitForSelector("[data-mood=tired][aria-current=true]");
  assert.ok(
    comforting.equals(await canvas.screenshot()),
    "the same reaction should return",
  );
  assert.equal(await page.textContent("#dialogue-text"), "Take a breather.");
  assert.equal(await page.textContent("#reply-source"), "Local reply");
  assert.equal(await page.textContent("#current-state"), "appease");
  assert.deepEqual(
    await page.evaluate(() =>
      window.calls.filter(([name]) => name === "check_in_mood"),
    ),
    [["check_in_mood", { mood: "tired" }]],
  );
});

test("study labels temporary estimates and ignores late check-ins", async (t) => {
  const page = await openApp(t, studyDesktop);
  await page.evaluate(() => {
    window.activity = "active";
    window.studyResult = {
      kind: "passive",
      activity: "active",
      estimatedMood: "tired",
      state: "sleeping",
    };
  });
  await page.click("#study-open");
  await page.click("#study-toggle");
  const status = page.locator("#study-status");
  await status.filter({ hasText: /estimated mood.*tired/i }).waitFor();
  const message = await page.textContent("#dialogue-text");
  await page.evaluate(() => window.emitCheckIn());
  assert.equal(await page.textContent("#dialogue-text"), message);
  assert.equal(await page.textContent("#current-state"), "sleeping");
  await page.evaluate(() => delete window.studyResult);
  await status
    .filter({ hasText: /\bactive\b/i, hasNotText: /estimated mood|tired/i })
    .waitFor();
  assert.equal(await page.textContent("#current-state"), "idle");
});

test("a check-in mixed into activity status stops the demo", async (t) => {
  const page = await openApp(t, studyDesktop);
  await page.evaluate(() => {
    window.studyResult = { ...window.checkIn, activity: "active" };
  });
  await page.click("#study-open");
  await page.click("#study-toggle");
  await page.waitForSelector("#study-error");
  assert.match(await page.textContent("#study-error"), /study unavailable/i);
  assert.equal(await page.textContent("#study-status"), "Stopped");
  assert.ok(
    await page.evaluate(() =>
      window.calls.some(([command]) => command === "stop_activity_demo"),
    ),
  );
  assert.notEqual(await page.textContent("#dialogue-text"), "Take a breather.");
});

test("a delayed study reading cannot replace a manual check-in after Back", async (t) => {
  const page = await openApp(t, studyDesktop);
  await page.evaluate(() => {
    window.studyResult = new Promise((resolve) => {
      window.finishPoll = () =>
        resolve({
          kind: "passive",
          activity: "idle",
          estimatedMood: null,
          state: "sleeping",
        });
    });
  });
  await page.click("#study-open");
  await page.click("#study-toggle");
  await page.waitForFunction(() =>
    window.calls.some(([command]) => command === "activity_status"),
  );
  await page.click("#study-back");
  await page.click("[data-mood=tired]");
  await page.getByText("Take a breather.", { exact: true }).waitFor();
  await page.evaluate(() => window.finishPoll());
  assert.equal(await page.textContent("#dialogue-text"), "Take a breather.");
  assert.equal(await page.textContent("#reply-source"), "Local reply");
});

test("study preview stays local, updates the duck and stops on exit", async (t) => {
  const page = await openApp(t, studyDesktop);
  await page.check("#use-openai");
  await page.click("#study-open");
  await page.waitForSelector("#study-toggle:enabled");
  assert.equal(await page.textContent("#study-title"), "Reading <b>study</b>");
  assert.deepEqual(await page.evaluate(() => window.calls), [
    ["preview_study", {}],
  ]);
  assert.equal(await page.inputValue("#study-threshold"), "study");
  await page.click("#study-toggle");
  await page.waitForFunction(() =>
    window.calls.some(([name]) => name === "activity_status"),
  );
  const status = page.locator("#study-status");
  assert.doesNotMatch(await status.textContent(), /^(active|idle)\b/i);
  await page.evaluate(() => (window.activity = "active"));
  await status.filter({ hasText: /\bactive\b/i }).waitFor();
  await page.evaluate(() => (window.activity = "idle"));
  await status.filter({ hasText: /\bidle\b/i }).waitFor();
  assert.equal(await page.textContent("#current-state"), "sleeping");
  await page.click("#study-toggle");
  await page.selectOption("#study-threshold", "quick");
  await page.click("#study-toggle");
  await page.click("#study-back");
  await page.waitForSelector("#study-panel", { state: "hidden" });
  assert.ok(await page.isVisible("#mood-checkin"));
  const actions = await page.evaluate(() =>
    window.calls.filter(([name]) => name !== "activity_status"),
  );
  assert.deepEqual(actions, [
    ["preview_study", {}],
    ["start_activity_demo", { quick: false }],
    ["stop_activity_demo", {}],
    ["start_activity_demo", { quick: true }],
    ["stop_activity_demo", {}],
  ]);
});

test("study errors allow retry and Participant handoff requires a click", async (t) => {
  const page = await openApp(t, studyDesktop);
  await page.evaluate(() => (window.failCommand = "preview_study"));
  await page.click("#study-open");
  await page.waitForSelector("#study-error[role=alert]");
  assert.ok(await page.isHidden("#study-toggle:enabled"));
  await page.evaluate(() => (window.failCommand = "start_activity_demo"));
  await page.click("#study-retry");
  await page.waitForSelector("#study-toggle:enabled");
  assert.ok(await page.isHidden("#study-error"));
  await page.click("#study-toggle");
  await page.waitForSelector("#study-error");
  assert.doesNotMatch(
    await page.textContent("#study-status"),
    /^(active|idle)\b/i,
  );
  assert.deepEqual(await page.evaluate(() => window.calls.map(([c]) => c)), [
    "preview_study",
    "preview_study",
    "start_activity_demo",
  ]);
  if (await page.isHidden("#study-reveal"))
    await page.click("#study-panel details summary");
  await page.click("#study-reveal");
  await page.click("#study-participant");
  assert.deepEqual(await page.evaluate(() => window.calls.slice(-2)), [
    ["participant_action", { action: "reveal" }],
    ["participant_action", { action: "download" }],
  ]);
});

test("a disconnected activity demo clears its pose and can restart", async (t) => {
  const page = await openApp(t, studyDesktop);
  await page.click("#study-open");
  await page.evaluate(() => {
    window.activity = "idle";
  });
  await page.click("#study-toggle");
  await page.waitForSelector("#study-status[data-state=idle]");
  await page.evaluate(() => {
    window.failCommand = "activity_status";
  });
  await page.waitForSelector("#study-error");
  assert.equal(await page.textContent("#current-state"), "idle");
  assert.equal(await page.textContent("#study-status"), "Stopped");
  await page.evaluate(() => {
    window.failCommand = null;
    window.activity = "active";
  });
  await page.click("#study-toggle");
  await page.waitForSelector("#study-status[data-state=active]");
  await page.keyboard.press("3");
  assert.equal(await page.textContent("#current-state"), "idle");
  await page.evaluate(() => {
    window.activity = "stopped";
  });
  await page.waitForSelector("#study-status[data-state=stopped]");
  assert.equal(await page.isEnabled("#study-threshold"), true);
});

test("no session collector disables the demo and still allows Participant handoff", async (t) => {
  const page = await openApp(t, studyDesktop);
  await page.evaluate(() => {
    const { invoke } = window.__TAURI__.core;
    window.__TAURI__.core.invoke = async (...args) => {
      const result = await invoke(...args);
      if (args[0] === "preview_study") {
        result.study.collectIdleActivity = false;
        result.participantInstalled = true;
      }
      return result;
    };
  });
  await page.click("#study-open");
  await page.waitForSelector("#study-toggle:disabled");
  await page.click("#study-panel summary");
  for (const [width, height] of [
    [800, 600],
    [500, 500],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    assert.ok(
      await page
        .locator("#app")
        .evaluate((app) => app.scrollWidth <= app.clientWidth),
    );
  }
  await page.click("#study-participant");
  assert.deepEqual(await page.evaluate(() => window.calls), [
    ["preview_study", {}],
    ["participant_action", { action: "launch" }],
  ]);
});

test("leaving the study never hides a failed stop", async (t) => {
  const page = await openApp(t, studyDesktop);
  await page.click("#study-open");
  await page.click("#study-toggle");
  await page.evaluate(() => {
    window.failCommand = "stop_activity_demo";
  });
  await page.click("#study-back");
  await page.waitForSelector("#study-error");
  assert.equal(await page.textContent("#study-status"), "Stop unconfirmed");
  assert.ok(await page.isVisible("#study-panel"));
  await page.click("#study-retry");
  await page.waitForSelector("#study-back:enabled");
  assert.ok(await page.isVisible("#study-error"));
  await page.evaluate(() => {
    window.failCommand = null;
  });
  await page.click("#study-back");
  await page.waitForSelector("#mood-checkin");
});

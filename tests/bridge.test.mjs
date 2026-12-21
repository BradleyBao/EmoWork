import assert from "node:assert/strict";
import test from "node:test";
import { connectPet, studyBridge } from "../frontend/bridge.js";

const moods = {
  happy: "happy",
  calm: "idle",
  tired: "appease",
  stressed: "appease",
};

test("browser preview handles each mood locally and rejects unknown values", async () => {
  const replies = [];
  const pet = await connectPet((reply) => replies.push(reply), assert.fail);
  assert.equal(pet.preview, true);
  for (const [mood, state] of Object.entries(moods)) {
    await pet.checkIn(mood);
    const reply = replies.shift();
    assert.equal(reply.kind, "check_in");
    assert.equal(reply.mood, mood);
    assert.equal(reply.state, state);
    assert.ok(reply.message.trim());
  }
  await assert.rejects(pet.checkIn("constructor"));
  assert.deepEqual(replies, []);
  pet.disconnect();
});

test("registers once before sending, renders only event payloads and detaches", async () => {
  const calls = [];
  const replies = [];
  let listener;
  const api = {
    event: {
      async listen(name, fn) {
        assert.equal(name, "pet-directive");
        assert.equal(listener, undefined);
        listener = fn;
        return () => {
          listener = undefined;
        };
      },
    },
    core: {
      async invoke(command, args) {
        assert.ok(listener);
        calls.push([command, args]);
      },
    },
  };
  const pet = await connectPet(
    (reply) => replies.push(reply),
    assert.fail,
    api,
  );
  assert.equal(pet.preview, false);
  await assert.rejects(pet.checkIn("unknown"));
  for (const [mood, state] of Object.entries(moods)) {
    await pet.checkIn(mood);
    assert.deepEqual(calls.shift(), ["check_in_mood", { mood }]);
    assert.deepEqual(replies, []);
    const payload = {
      kind: "check_in",
      source: "local",
      mood,
      state,
      message: "Reply from the desktop",
    };
    listener({ payload });
    assert.deepEqual(replies.splice(0), [payload]);
  }
  await pet.disconnect();
  assert.equal(listener, undefined);
});

test("malformed events cannot switch animation or overwrite dialogue with arbitrary data", async () => {
  let listener;
  let invalid = 0;
  const api = {
    core: { invoke: assert.fail },
    event: {
      listen: (_, fn) => {
        listener = fn;
      },
    },
  };
  await connectPet(assert.fail, () => invalid++, api);
  const reply = {
    kind: "check_in",
    source: "local",
    mood: "tired",
    state: "appease",
    message: "Hi",
  };
  const badReplies = [
    null,
    {},
    { state: "idle", message: "Hi" },
    { ...reply, source: "invalid" },
    { ...reply, message: " " },
    { ...reply, message: 1 },
    { ...reply, mood: "constructor" },
    { ...reply, mood: ["tired"] },
    { ...reply, mood: "happy" },
    { ...reply, state: "sleeping" },
    { ...reply, state: "interacting" },
    { ...reply, kind: "passive" },
    { ...reply, activity: "active" },
    { ...reply, estimatedMood: "tired" },
    {
      kind: "passive",
      activity: "idle",
      estimatedMood: null,
      state: "sleeping",
    },
  ];
  for (const payload of badReplies) listener({ payload });
  assert.equal(invalid, badReplies.length);
});

test("desktop failures are reported without simulating successful check-ins", async () => {
  const fail = async () => {
    throw new Error("Unavailable");
  };
  await assert.rejects(
    connectPet(assert.fail, assert.fail, {
      core: { invoke: assert.fail },
      event: { listen: fail },
    }),
    /Unavailable/,
  );
  const api = { event: { listen: () => () => {} }, core: { invoke: fail } };
  const pet = await connectPet(assert.fail, assert.fail, api);
  await assert.rejects(pet.checkIn("tired"), /Unavailable/);
});

test("activity snapshots cannot impersonate replies or carry invalid estimates", async () => {
  const idle = {
    kind: "passive",
    activity: "idle",
    estimatedMood: null,
    state: "sleeping",
  };
  let result = idle;
  const bridge = studyBridge({
    core: {
      async invoke(command) {
        assert.equal(command, "activity_status");
        return result;
      },
    },
  });
  assert.deepEqual(await bridge.status(), idle);
  for (result of [
    null,
    "idle",
    {},
    { ...idle, kind: "check_in" },
    { ...idle, state: "appease" },
    { ...idle, activity: "busy" },
    { ...idle, activity: "stopped" },
    { ...idle, state: "idle" },
    { ...idle, activity: "active" },
    { ...idle, message: "hello" },
    { ...idle, mood: "tired" },
    { ...idle, source: "openai" },
    { ...idle, estimatedMood: undefined },
    { ...idle, estimatedMood: "constructor" },
    { ...idle, activity: "waiting", state: "idle", estimatedMood: "happy" },
  ])
    await assert.rejects(bridge.status(), /Invalid activity/);
});

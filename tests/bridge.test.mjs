import assert from "node:assert/strict";
import test from "node:test";
import { connectPet } from "../frontend/bridge.js";

const moods = {
  happy: "interacting",
  calm: "idle",
  tired: "sleeping",
  stressed: "interacting",
};

test("browser preview handles each mood locally and rejects unknown values", async () => {
  const replies = [];
  const pet = await connectPet((reply) => replies.push(reply), assert.fail);
  assert.equal(pet.preview, true);
  for (const [mood, state] of Object.entries(moods)) {
    await pet.checkIn(mood);
    const reply = replies.shift();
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
    const payload = { state, message: "Reply from the desktop" };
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
  for (const payload of [
    null,
    {},
    { state: "idle", message: " " },
    { state: "idle", message: 1 },
    { state: "unknown", message: "Hi" },
  ]) {
    listener({ payload });
  }
  assert.equal(invalid, 5);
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

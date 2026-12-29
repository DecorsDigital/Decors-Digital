import test from "node:test";
import assert from "node:assert/strict";
import { reactions, reactionUpdate, messageView } from "../app/operations/reactions.mjs";

test("each viewer has one replaceable reaction, but only counts and their own choice are returned", () => {
  const message = { _id: "m1", body: "Ready", reactions: {} };
  const react = (who, code) => {
    const patch = reactionUpdate(who, code);
    const path = Object.keys(patch.$set || patch.$unset)[0];
    assert.match(path, /^reactions\.[A-Za-z0-9_-]+$/);
    if (patch.$set) message.reactions[path.slice(10)] = patch.$set[path];
    else delete message.reactions[path.slice(10)];
  };
  const a = "a.b@example.org";
  react(a, "like"); react(a, "like"); react("b", "like");
  assert.deepEqual(messageView(message, a).reactions, { counts: { like: 2 }, mine: "like" });
  react(a, "love");
  assert.deepEqual(messageView(message, "b").reactions, { counts: { love: 1, like: 1 }, mine: "like" });
  react(a, null);
  assert.deepEqual(messageView(message, a).reactions, { counts: { like: 1 }, mine: null });
  assert.deepEqual(messageView({ body: "legacy" }, "b"), { body: "legacy", reactions: { counts: {}, mine: null } });
});

test("invalid reactions and non-string values cannot become stored choices", () => {
  for (const code of ["", "constructor", "__proto__", "extra", undefined, {}, ["like"], 0]) {
    assert.equal(reactionUpdate("viewer", code), null);
  }
  for (const [code] of reactions) assert.ok(reactionUpdate("viewer", code).$set);
});

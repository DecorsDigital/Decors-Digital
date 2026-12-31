import assert from "node:assert/strict";
import test from "node:test";
import { conversationPage, readMark, setMessageImportance } from "../app/operations/messaging.mjs";

test("important history filters the authorized room before limiting, without reading hidden replies", async () => {
  const scope = { channel: "task", room: "design" };
  const rows = Array.from({ length: 155 }, (_, i) => ({ ...scope, createdAt: new Date(500 - i) }));
  rows[154].important = true;
  rows.unshift({ ...scope, room: "other", important: true, createdAt: new Date(800) });
  const reads = [];
  const ops = {
    messages: { find(query, options) {
      assert.equal(options.projection["attachment.data"], 0);
      let result = rows.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value));
      return {
        sort(order) { assert.deepEqual(order, { createdAt: -1, _id: -1 }); return this; },
        limit(n) { result = result.slice(0, n); return this; },
        toArray() { return result; },
      };
    } },
    message_reads: { updateOne(filter, update, { upsert }) { reads.push({ filter, update, upsert }); } },
  };
  const page = (only) => conversationPage(ops, scope, "reader", scope.channel, scope.room, only);
  assert.deepEqual(await page(true), [rows[155]]);
  assert.deepEqual(reads, []);
  const normal = await page(false);
  assert.equal(normal.length, 150);
  assert.equal(normal[0], rows[1]);
  assert.deepEqual(reads, [readMark("reader", "task", "design", rows[1].createdAt).updateOne]);
  assert.deepEqual(scope, { channel: "task", room: "design" });
});

test("only the sender in the authorized room can change the shared flag", async () => {
  const changes = [];
  const messages = { async updateOne(filter, patch) {
    changes.push({ filter, patch });
    return { matchedCount: Number(filter.sender === "author" && filter.room === "design" && filter._id === "feedback") };
  } };
  const scope = { channel: "project", room: "design" };
  const set = (sender, value, filter = scope) => setMessageImportance(messages, filter, sender, "feedback", value);
  for (const invalid of [null, "true", 1, {}, { $ne: false }]) assert.equal(await set("author", invalid), false);
  assert.equal(changes.length, 0);
  assert.equal(await set("author", true), true);
  assert.deepEqual(changes[0], { filter: { ...scope, _id: "feedback", sender: "author" }, patch: { $set: { important: true } } });
  assert.equal(await set("other", false), false);
  assert.equal(await set("author", false, { ...scope, room: "other" }), false);
  assert.equal(await set("author", false), true);
  assert.deepEqual(changes.at(-1).patch, { $unset: { important: "" } });
  const dm = { participants: { $all: ["author", "colleague"] } };
  await set("author", true, dm);
  assert.deepEqual(changes.at(-1).filter, { ...dm, _id: "feedback", sender: "author" });
});

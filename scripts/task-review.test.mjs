import assert from "node:assert/strict";
import test from "node:test";
import { kpiView, rateTask, taskRatings } from "../app/operations/kpi-store.mjs";

const today = "2026-12-23";
const scope = { deletedAt: { $exists: false }, members: "assigned" };
const denied = { status: 403 };
function setup() {
  const project = { _id: "p", name: "Identity", manager: "lead", members: ["artist", "video", "peer@example.org", "other", "lead"] };
  const task = { _id: "task", project: "p", name: "Film", supervisor: "lead",
    assignees: ["artist", "video", "peer@example.org"], status: "In Review", reviewDay: today };
  const people = [
    { _id: "artist", name: "Designer", designation: "Graphics Designer" },
    { _id: "video", name: "Editor", designation: "Director", additionalDesignation: "Video Editor" },
    { _id: "peer@example.org", name: "Peer", designation: "Copywriter" },
  ];
  const records = new Map();
  const cursor = (rows) => ({ sort() { return this; }, toArray: async () => rows });
  const store = {
    find(filter) {
      const samples = [...records.values()];
      return cursor(filter._id ? samples.filter((s) => filter._id.$in.includes(s._id)) :
        samples.filter((s) => filter.author === s.author && filter.month === s.month));
    },
    async updateOne(filter, change, options) {
      const stored = records.get(filter._id);
      if (!stored) assert.equal(options.upsert, true);
      const row = stored || { ...filter, ...change.$setOnInsert, reviews: {} };
      for (const [path, value] of Object.entries(change.$set)) {
        assert.match(path, /^reviews\.[a-zA-Z0-9_-]+$/);
        row.reviews[path.slice(8)] = value;
      }
      records.set(row._id, row);
      return { matchedCount: stored ? 1 : 0 };
    },
  };
  const ops = {
    tasks: { findOne: async (filter) => filter._id === task._id && !task.deletedAt ? task : null,
      find: (filter) => cursor(filter.status ? [task] : []) },
    projects: { findOne: async (filter) => filter._id === "p" && filter.members === scope.members ? project : null,
      find: () => cursor([project]) },
  };
  const actor = (id) => ({ id, access: {}, profile: {}, db: { collection: () => store },
    users: { find: (filter) => cursor(people.filter((p) => filter._id.$in.includes(p._id))) } });
  const rate = (id, score, employee = "artist", day = today, filter = scope) =>
    rateTask(actor(id), ops, filter, { task: "task", score, employee, comment: "Draft " + score, by: "forged" }, day);
  const view = (id) => kpiView(actor(id), ops, scope, new URLSearchParams(), today);
  return { actor, ops, task, records, rate, view };
}

test("assigned creatives get a task rating without any file or manual submission", async () => {
  const { records, rate, view } = setup();
  const peer = "peer@example.org";
  assert.deepEqual((await view(peer)).queue.map((row) => row.employee), ["artist", "video"]);
  assert.equal((await view("artist")).quality.score, null);
  await rate(peer, 2);
  await rate(peer, 4);
  await rate("lead", 5);
  await rate("artist", 3, "video");
  assert.equal(records.size, 2);
  const owner = await view("artist");
  assert.deepEqual(owner.quality, { score: 4.5, rated: 1, reviews: 2, total: 1 });
  assert.deepEqual(owner.work[0].files, []);
  assert.deepEqual(owner.work[0].feedback.sort(), ["Draft 4", "Draft 5"]);
  assert.equal((await view("video")).quality.score, 3);
  const row = (await view(peer)).queue[0];
  assert.equal(row.myScore, 4);
  assert.doesNotMatch(JSON.stringify(row), /Draft 5|forged|"reviews"/);
});

test("a reviewer needs both current project scope and a task assignment, not merely a role", async () => {
  const { task, actor, ops, rate, records } = setup();
  for (const id of ["other", "artist", "admin"]) await assert.rejects(rate(id, 4), denied);
  await assert.rejects(rate("lead", 4, "unassigned"), denied);
  await assert.rejects(rate("lead", 4, "peer@example.org"), denied);
  await assert.rejects(rate("lead", 4, "artist", today, { members: "removed" }), denied);
  await assert.rejects(taskRatings(actor("other"), ops, scope, task._id, today), denied);
  await assert.rejects(rate("lead", 4, "artist", "2027-01-01"), denied);
  for (const score of [0, -1, 2.5, 6, "4", {}, null]) await assert.rejects(rate("lead", score), { status: 400 });
  await assert.rejects(rateTask(actor("lead"), ops, scope, { task: "task", employee: "artist", score: 4, comment: "x".repeat(501) }, today), { status: 400 });
  task.status = "In Progress";
  await assert.rejects(rate("lead", 4), denied);
  task.status = "Completed";
  task.delivery = { completed: today, assignees: ["video"] };
  await assert.rejects(rate("lead", 4), denied);
  task.deletedAt = new Date();
  await assert.rejects(rate("lead", 4, "video"), denied);
  assert.equal(records.size, 0);
});

test("legacy files and votes stay on a single record and the first month is preserved", async () => {
  const { records, task, rate, view } = setup();
  const id = JSON.stringify([task._id, "artist"]);
  records.set(id, { _id: id, id: "legacy", name: task.name, task: task._id, project: task.project, author: "artist",
    authorName: "Designer", day: today, month: today.slice(0, 7), files: [{ name: "Original.pdf", fileId: "stored" }],
    reviews: { old: { by: "former", score: 3 } } });
  await rate("lead", 5);
  const report = await view("artist");
  assert.equal(report.work[0].files[0].name, "Original.pdf");
  assert.equal(report.quality.score, 4);
  assert.equal(report.quality.total, 1);
  task.status = "Completed";
  task.delivery = { completed: "2027-01-01", assignees: task.assignees };
  await assert.rejects(rate("lead", 2, "artist", "2027-01-01"), denied);
  assert.equal(records.size, 1);
});

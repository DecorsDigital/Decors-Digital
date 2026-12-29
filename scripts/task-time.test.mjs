import assert from "node:assert/strict";
import test from "node:test";
import { timerBlockReason, taskTimePipeline, clockLabel, elapsedMs } from "../app/operations/task-time.mjs";

test("team time includes all active sessions but only one copy of saved time", () => {
  const now = Date.parse("2026-12-29T09:00:00Z");
  const team = ["2026-12-29T08:40:00Z", "2026-12-29T08:55:00Z"];
  assert.equal(clockLabel(elapsedMs(team, 3600000, now)), "01:25:00");
  assert.equal(clockLabel(elapsedMs(team, 3600000, now + 1000)), "01:25:02");
  assert.equal(clockLabel(elapsedMs(team.slice(1), 4800000, now)), "01:25:00");
  assert.equal(clockLabel(elapsedMs([], 3600000, now)), "01:00:00");
});

test("restarting and refreshing a task resumes at the saved time, not at zero", () => {
  const resume = "2026-12-28T09:30:00.000Z";
  const at = Date.parse(resume);
  const saved = 3599700;
  assert.equal(clockLabel(elapsedMs(resume, saved, at)), "00:59:59");
  assert.equal(clockLabel(elapsedMs(resume, saved, at + 1300)), "01:00:01");
  // A reload, background refresh or delayed tick must not add the same interval twice.
  for (let i = 0; i < 3; i++) {
    assert.equal(clockLabel(elapsedMs(resume, saved, at + 63100)), "01:01:02");
  }
});

test("a second start adds only the new session, not the stopped interval", () => {
  const first = "2026-12-28T07:00:00Z";
  const second = "2026-12-28T11:30:00Z";
  const saved = elapsedMs(first, 0, Date.parse(first) + 19250);
  const resumed = elapsedMs(second, saved, Date.parse(second) + 20750);
  assert.equal(resumed, 40000);
  assert.equal(clockLabel(resumed), "00:00:40");
  assert.equal(clockLabel(elapsedMs(second, 0, Date.parse(second))), "00:00:00");
});

test("clock skew never reduces saved time, and totals can exceed 24 hours", () => {
  const start = "2026-12-28T11:00:00Z";
  assert.equal(elapsedMs(start, 10_000, Date.parse(start) - 60000), 10_000);
  assert.equal(clockLabel(28 * 3600000 + 70999), "28:01:10");
});

test("resume totals are grouped by task without limiting session history", () => {
  const pipeline = taskTimePipeline(["one", "two"], "me");
  assert.deepEqual(pipeline[0].$match, { project: { $in: ["one", "two"] }, status: { $in: ["Tracked", "Approved"] } });
  assert.equal(pipeline.some((stage) => stage.$limit), false);
  assert.equal(pipeline[1].$group._id, "$task");
  assert.deepEqual(taskTimePipeline(["old"], "me", "specific")[0].$match,
    { project: { $in: ["old"] }, status: { $in: ["Tracked", "Approved"] }, task: "specific", user: "me" });
});

test("timer access follows task assignments, not project membership or a team clock", () => {
  const actor = { id: "me", access: { projects: true } };
  const task = { _id: "card", status: "To Do", assignees: ["teammate", "me"] };
  assert.equal(timerBlockReason(task, actor), "");
  assert.equal(timerBlockReason({ ...task, status: "In Progress" }, actor), "");
  assert.equal(timerBlockReason({ _id: "old", assignee: "me", status: "To Do" }, actor), "");
  assert.equal(timerBlockReason({ ...task, assignees: ["teammate"] }, actor), "Not assigned to you");
  assert.equal(timerBlockReason({ ...task, assignees: [] }, { ...actor, access: { accounts: true } }), "");
  assert.equal(timerBlockReason({ ...task, status: "Completed" }, actor), "Task completed");
  assert.equal(timerBlockReason(task, actor, { task: "other" }), "Another timer is running");
  assert.equal(timerBlockReason(task, actor, { task: "card" }), "");
});

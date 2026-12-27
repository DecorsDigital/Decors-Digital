import assert from "node:assert/strict";
import test from "node:test";
import { Readable, Writable } from "node:stream";
import { GridFSBucket } from "mongodb";
import { designations } from "../app/operations/employee.mjs";
import { taskStatusEvent } from "../app/operations/projects.mjs";
import { permissions, statuses } from "../app/operations/rules.mjs";
import { readWorkspaceLocation, workspaceLocationSearch } from "../app/operations/workspace-location.mjs";
import { canSubmitWork, deliverySummary, deliveryUpdate, qualitySummary, reviewHistory,
  uploadLimit, workFileType, workResult } from "../app/operations/kpis.mjs";
import { getWorkFile, kpiView, rateWork, submitWork } from "../app/operations/kpi-store.mjs";

const today = "2026-12-27", month = "2026-12";
const sample = { _id: "one", id: "sample", author: "creator", authorName: "Artist", files: [], project: "project", month, reviews: {} };
const actor = (id, designation = "Video Editor") => ({
  id, name: "Test employee", access: permissions("employee"), profile: { designation },
});
const task = { _id: "t", name: "Creative asset", deadline: "2026-12-10", project: "project", assignees: ["creator", "second"] };
const query = (text = "") => new URLSearchParams(text);
const isStatus = (status) => (error) => error.status === status;
const scope = { deletedAt: { $exists: false }, members: "peer" };

test("KPI navigation survives reload without opening People to employees", () => {
  const access = permissions("employee");
  const search = workspaceLocationSearch("", { tab: "KPIs" });
  assert.equal(readWorkspaceLocation(search, access).tab, "KPIs");
  assert.equal(readWorkspaceLocation("?page=people", access).tab, "Home");
});

test("upload eligibility is specific to both creative designations, not managers or other roles", () => {
  assert.deepEqual(designations.filter(canSubmitWork), ["Graphics Designer", "Video Editor"]);
  assert.equal(canSubmitWork("Graphic Designer"), true);
  assert.equal(canSubmitWork("Designer"), true);
  for (const title of ["Creative Director", "HR", "admin", "Design", null, ""]) assert.equal(canSubmitWork(title), false);
});

test("monthly quality gives equal weight to reviewed tasks and excludes unrated ones", () => {
  const one = workResult({ ...sample, reviews: { a: { score: 4 }, b: { score: 2 } } }, "creator");
  const two = workResult({ ...sample, reviews: { c: { score: 5 } } }, "creator");
  const pending = workResult(sample, "creator");
  assert.deepEqual(qualitySummary([one, two, pending]), { score: 4, total: 3, rated: 2, reviews: 3 });
  assert.equal(qualitySummary([pending]).score, null);
  assert.equal(qualitySummary([]).score, null);
});

test("authors receive feedback, not vote records or access to internal file handles", () => {
  const item = { ...sample, reviews: { a: { by: "someone", score: 4, comment: "Clean" }, b: { by: "another", score: 2, comment: "Revise" } },
    files: [{ name: "art.png", type: "image/png", fileId: "internal", size: 3 }] };
  const own = workResult(item, "creator");
  assert.equal(own.average, 3);
  assert.deepEqual(own.feedback, ["Clean", "Revise"]);
  assert.equal(own.files[0].fileId, undefined);
  assert.equal(own.reviews, undefined);
  const peer = workResult(item, "someone");
  assert.equal(peer.myScore, 4);
  assert.equal(peer.myComment, "Clean");
  assert.equal(peer.feedback, undefined);
  assert.doesNotMatch(JSON.stringify(peer), /another|Revise|internal/);
});

test("delivery uses the final handoff, excludes approval wait and upcoming tasks, honors due month, legacy and team assignments", () => {
  const secondReview = deliveryUpdate(task, "In Review", "2026-12-12");
  const revised = { ...task, ...deliveryUpdate(task, "In Review", "2026-12-04"), ...secondReview };
  const accepted = { ...revised, ...deliveryUpdate(revised, "Completed", "2026-12-14"), status: "Completed", assignees: ["other"], deadline: "2027-01-01" };
  const rows = [
    accepted,
    { ...task, _id: "on", status: "Completed", reviewDay: task.deadline, assignees: undefined, assignee: "creator" },
    { ...task, _id: "pending", status: "In Review", reviewDay: "2026-12-09" },
    { ...task, _id: "overdue", status: "In Progress" },
    { ...task, _id: "today", deadline: today, status: "To Do" },
    { ...task, _id: "undated", deadline: "" }, { ...task, _id: "old", deadline: "2026-11-16" },
    { ...task, _id: "other", assignees: ["peer"] }, { ...task, _id: "removed", deletedAt: new Date() },
    { ...task, _id: "legacy", status: "Completed" },
  ];
  const result = deliverySummary(rows, "creator", month, today);
  assert.equal(result.entries.length, 6);
  assert.equal(result.onTime, 1);
  assert.equal(result.late, 1);
  assert.equal(result.overdue, 1);
  assert.equal(result.scored, 3);
  assert.equal(result.percent, 33);
  assert.equal(deliverySummary([accepted], "second", month, today).late, 1);
  assert.equal(deliverySummary([accepted], "other", "2027-01", today).percent, null);
  assert.equal(deliverySummary([rows[2]], "creator", month, today).percent, null);
});

test("legacy task history uses the last review event and Dhaka midnight, not edit or acceptance time", () => {
  const activity = (at) => ({ ...taskStatusEvent(task, { _id: task.project }, "In Review", actor("creator")), createdAt: new Date(at) });
  const history = reviewHistory([activity("2026-12-10T18:00:00Z"), activity("2026-12-10T17:59:59Z")]);
  const result = deliverySummary([{ ...task, status: "Completed" }], "creator", month, today, history);
  assert.equal(result.late, 1);
  assert.equal(result.entries[0].submitted, "2026-12-11");
});

test("only authenticated teammates may rate once per month, never themselves", async () => {
  const work = structuredClone(sample);
  const records = { findOne: async () => work, async updateOne(filter, change) {
    assert.equal(filter.month, month);
    for (const [field, value] of Object.entries(change.$set)) {
      assert.match(field, /^reviews\.[a-zA-Z0-9_-]+$/);
      work.reviews[field.slice(8)] = value;
    }
    return { matchedCount: 1 };
  } };
  const ops = { projects: { findOne: async (filter) => filter.members === "peer" && filter._id === "project" } };
  const rate = (id, score, day = today, member = true, comment = "") =>
    rateWork({ ...actor(id), db: { collection: () => records } }, ops, member ? scope : { members: "outsider" },
      { id: sample.id, score, comment, author: "forged", reviewer: "forged" }, day);
  await assert.rejects(rate("creator", 5), isStatus(403));
  await assert.rejects(rate("peer", 5, "2027-01-01"), isStatus(403));
  await assert.rejects(rate("outsider", 3, today, false), isStatus(403));
  for (const bad of [0, -1, 2.5, "3", 6, {}, null]) await assert.rejects(rate("peer", bad), isStatus(400));
  await assert.rejects(rate("peer", 3, today, true, "x".repeat(501)), isStatus(400));
  await rate("peer@example.com", 2);
  await rate("peer@example.com", 5);
  await rate("peer2", 3);
  assert.equal(workResult(work, "creator").count, 2);
  assert.equal(workResult(work, "creator").average, 4);
  assert.equal(workResult(work, "peer@example.com").myScore, 5);
});

test("directory and personal reports are restricted to the employee and HR or admin", async () => {
  const cursor = (rows) => ({ sort() { return this; }, async toArray() { return rows; } });
  const reports = [{ ...sample, reviews: { one: { score: 4, by: "peer", comment: "Good" } } }];
  const db = { collection: () => ({ find: (filter) => cursor(typeof filter.author === "string" ? reports : []) }) };
  const users = { find: () => cursor([{ name: "Creator", _id: "creator" }]) };
  const ops = { tasks: { find: () => cursor([]) }, projects: { find: () => cursor([]) } };
  const employee = { ...actor("peer", "Copywriter"), db, users };
  const view = (who, params) => kpiView(who, ops, scope, query(params), today);
  await assert.rejects(view(employee, "employee=creator"), isStatus(403));
  await assert.rejects(view(employee, "kpis=2026-13"), isStatus(400));
  await assert.rejects(view(employee, "kpis=2027-01"), isStatus(400));
  const mine = await view(employee, "kpis=2026-12");
  assert.equal(mine.eligible, false);
  assert.deepEqual(mine.directory, []);
  for (const role of ["admin", "hr"]) {
    const result = await view({ ...employee, access: permissions(role) }, "employee=creator");
    assert.equal(result.quality.score, 4);
    assert.equal(result.mine, false);
    assert.equal(result.work[0].files.length, 0);
    assert.equal(result.queue.length, 0);
  }
});

test("file checks reject active content, spoofed extensions and invalid video headers", () => {
  assert.equal(workFileType("image.jpg", Buffer.from("<script>")), null);
  assert.equal(workFileType("image.svg", Buffer.from("<svg>")), null);
  assert.equal(workFileType("showreel.mp4", Buffer.from("1234ftypisom")), "video/mp4");
  assert.equal(workFileType("file.webm", Buffer.from("not video")), null);
  assert.equal(workFileType("brief.pdf", Buffer.from("%PDF-1.4")), "application/pdf");
});

function upload(name = "Artwork.pdf", taskId = task._id) {
  const body = new FormData();
  body.set("task", taskId);
  body.set("files", new Blob(["%PDF-1.4\nexample"]), name);
  return new Request("https://example.test/api/admin/operations/?submitWork", {
    method: "POST", headers: { "X-Work-Upload": "1" }, body,
  });
}

test("multipart uploads reject wrong roles, non-assignees, excessive content and duplicate tasks", async () => {
  const person = actor("creator"), db = { collection() { return { findOne: async () => sample }; } };
  const ops = { tasks: { findOne: async () => task }, projects: { findOne: async () => ({ _id: task.project }) } };
  await assert.rejects(submitWork(upload(), actor("creator", "Copywriter"), ops, scope), isStatus(403));
  await assert.rejects(submitWork(upload(), actor("peer"), ops, scope), isStatus(403));
  const big = upload(); big.headers.set("content-length", String(uploadLimit + 100000));
  await assert.rejects(submitWork(big, person, ops, scope), isStatus(413));
  const cross = upload(); cross.headers.set("sec-fetch-site", "cross-site");
  await assert.rejects(submitWork(cross, person, ops, scope), isStatus(403));
  await assert.rejects(submitWork(upload(), { ...person, db }, ops, scope), isStatus(409));
  const fresh = { ...person, db: { collection: () => ({ findOne: async () => null }) } };
  await assert.rejects(submitWork(upload("bad.jpg"), fresh, ops, scope), isStatus(415));
});

test("multi-file upload, scoped video range downloads and duplicate race cleanup", async (t) => {
  const stored = new Map();
  let saved, duplicate = false;
  t.mock.method(GridFSBucket.prototype, "openUploadStream", () => {
    const chunks = [];
    const out = new Writable({ write(chunk, enc, done) { chunks.push(chunk); done(); },
      final(done) { stored.set(out.id, Buffer.concat(chunks)); done(); } });
    out.id = String(stored.size); return out;
  });
  t.mock.method(GridFSBucket.prototype, "delete", async (id) => stored.delete(id));
  t.mock.method(GridFSBucket.prototype, "openDownloadStream", (id, { start, end }) => Readable.from([stored.get(id).subarray(start, end)]));
  const works = { findOne: async (filter) => filter.id === sample.id ? saved : null,
    async insertOne(record) {
      if (duplicate) throw Object.assign(new Error("Duplicate"), { code: 11000 });
      saved = record;
    } };
  const person = { ...actor("creator"), db: { collection: () => works } };
  const ops = { tasks: { findOne: async () => task }, projects: { findOne: async (filter) => filter.members === "peer" ? { _id: task.project } : null } };
  const body = new FormData();
  body.append("task", task._id);
  body.append("files", new Blob(["%PDF-1.4\nexample"]), "Art.pdf");
  body.append("files", new Blob(["1234ftypisom"]), "Showreel.mp4");
  const request = new Request("https://example.test/", { method: "POST", headers: { "x-work-upload": "1" }, body });
  assert.ok((await submitWork(request, person, ops, scope)).ok);
  assert.equal(stored.size, 2);
  assert.equal(saved.author, "creator");
  assert.equal(saved.files[1].type, "video/mp4");
  const url = query("kpiFile=sample&index=1");
  await assert.rejects(getWorkFile(person, ops, {}, url, null), isStatus(403));
  const video = await getWorkFile(person, ops, scope, url, "bytes=4-7");
  assert.equal(video.status, 206);
  assert.equal(video.headers.get("Content-Range"), "bytes 4-7/12");
  assert.equal(await video.text(), "ftyp");
  const invalid = await getWorkFile(person, ops, scope, url, "bytes=30-");
  assert.equal(invalid.status, 416);
  duplicate = true;
  await assert.rejects(submitWork(upload(), person, ops, scope), isStatus(409));
  assert.equal(stored.size, 2);
});

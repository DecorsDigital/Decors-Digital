import assert from "node:assert/strict";
import test from "node:test";
import { assignments, staffDepartments, departments, designations } from "../app/operations/employee.mjs";
import { requestChange, decideChange } from "../app/operations/profile-review.mjs";
import { permissions } from "../app/operations/rules.mjs";
import { canSubmitWork } from "../app/operations/kpis.mjs";
import { normalizeUsername } from "../app/operations/username.mjs";
import { linkParts } from "../app/operations/links.mjs";
import { listRequisitions, decisionFilter, pageSize, requisitionStatuses } from "../app/operations/requisitions.mjs";
import { desktopPreference } from "../app/admin/push-client.mjs";
import { tones, preferredTone, playAlert } from "../app/admin/notification-sound.mjs";

const now = new Date("2026-12-28T04:00:00.000Z");
const active = { isActive: true, workspaceAccount: true };
const person = { _id: "staff", ...active, name: "Test Employee", email: "test@example.org", username: "old.name", joined: "2026-01-04",
  department: departments[0], designation: designations[0], phone: "12345678", workspaceRole: "employee", address: "Office" };
const input = { ...person, section: "profile", name: "New Name", reason: "Correction", extraDepartments: [departments[1]],
  additionalDesignation: designations[1], workspaceRole: "admin", employeeId: "wrong", email: "evil@example.test" };
const decision = { id: person._id, section: "profile", requestedAt: now.toISOString(), decision: "Approved" };
const status = (code) => (err) => err.status === code;
const get = (obj, path) => path.split(".").reduce((val, name) => val?.[name], obj);

function profiles() {
  const record = structuredClone(person);
  const matches = (query) => Object.entries(query).every(([path, value]) => {
    const saved = get(record, path);
    if (value instanceof Date) return +value === +saved;
    if (value?.$nin) return !value.$nin.includes(saved);
    return saved === value;
  });
  const users = {
    findOne: async (query) => matches(query) ? structuredClone(record) : null,
    async updateOne(filter, change) {
      if (!matches(filter)) return { matchedCount: 0 };
      for (const [path, value] of Object.entries(change.$set)) {
        const fields = path.split("."), last = fields.pop();
        fields.reduce((value, key) => value[key] ??= {}, record)[last] = value;
      }
      for (const path of Object.keys(change.$unset || {})) {
        const fields = path.split("."), last = fields.pop();
        delete fields.reduce((value, key) => value[key], record)[last];
      }
      return { matchedCount: 1 };
    },
  };
  const existing = new Set();
  const client = { db: () => ({ collection: () => ({
    createIndex: async () => {}, findOne: async ({ username }) => existing.has(username) ? { _id: "other" } : null,
  }) }) };
  return { employee: { users, id: record._id, profile: record, client, access: permissions("employee") },
    admin: { users, id: "reviewer", client, access: permissions("admin") }, record, existing };
}

test("legacy primary department still works and a second department and title do not grant access roles", () => {
  assert.deepEqual(staffDepartments(person), [departments[0]]);
  const record = assignments({ ...input, extraDepartments: [departments[1], departments[0], departments[1]] });
  assert.deepEqual(record.departments, departments.slice(0, 2));
  assert.equal(record.designation, person.designation);
  assert.equal(record.additionalDesignation, designations[1]);
  assert.equal(record.workspaceRole, undefined);
  assert.equal(assignments({ ...input, extraDepartments: ["not-listed"] }), null);
  assert.equal(assignments({ ...input, extraDepartments: "IT" }), null);
  assert.equal(assignments({ ...input, additionalDesignation: person.designation }), null);
  assert.equal(assignments({ ...input, additionalDesignation: "admin" }), null);
  assert.equal(canSubmitWork(designations[0], "Video Editor"), true);
  assert.equal(canSubmitWork(designations[0], "HR"), false);
});

test("profile changes remain locked until an administrator approves the exact proposal", async () => {
  const { employee, admin, record } = profiles();
  await requestChange(employee, input, now);
  const pending = record.detailReview.profile;
  assert.equal(pending.status, "Pending");
  assert.equal(record.name, person.name);
  assert.equal(pending.proposed.workspaceRole, undefined);
  assert.equal(pending.proposed.email, undefined);
  assert.equal(pending.proposed.employeeId, undefined);
  await assert.rejects(requestChange(employee, input, new Date(+now + 1)), status(409));
  await assert.rejects(decideChange(employee, decision, now), status(403));
  await assert.rejects(decideChange({ ...admin, id: person._id }, decision, now), status(403));
  await assert.rejects(decideChange({ ...admin, access: permissions("hr") }, decision, now), status(403));
  await assert.rejects(decideChange(admin, { ...decision, requestedAt: new Date(+now + 1) }, now), status(409));
  await assert.rejects(decideChange(admin, { ...decision, requestedAt: { $ne: "bad" } }, now), status(409));
  await decideChange(admin, { ...decision, name: "Injected", workspaceRole: "admin", proposed: { phone: "other" } }, now);
  assert.equal(record.name, input.name);
  assert.equal(record.phone, person.phone);
  assert.equal(record.email, person.email);
  assert.equal(record.workspaceRole, "employee");
  assert.deepEqual(record.departments, departments.slice(0, 2));
  assert.equal(record.detailReview.profile.applied, true);
  assert.equal(record.detailReview.profile.proposed, undefined);
  await assert.rejects(decideChange(admin, decision, now), status(409));
});

test("declined changes leave all employee data untouched and can be requested again", async () => {
  const { employee, admin, record } = profiles();
  await requestChange(employee, input, now);
  await decideChange(admin, { ...decision, decision: "Declined" }, now);
  assert.equal(record.name, person.name);
  assert.equal(record.detailReview.profile.status, "Declined");
  await requestChange(employee, input, new Date(+now + 5000));
  await assert.rejects(decideChange(admin, decision, now), status(409));
});

test("profile validation rejects empty requests, invalid dates, spoofed sections and inactive users", async () => {
  const { employee } = profiles();
  for (const data of [{...person, section: "profile", reason: "No edit"}, {...input, section: "workspaceRole"},
    {...input, joined: "2026-02-30"}, {...input, reason: ""}, {...input, name: {}}, {...input, phone: ""}]) {
    await assert.rejects(requestChange(employee, data, now), status(400));
  }
  employee.profile.isActive = false;
  await assert.rejects(requestChange(employee, input, now), status(403));
});

test("approved login changes claim the normalized username; taken names and replays cannot replace it", async () => {
  const { employee, admin, record, existing } = profiles();
  const proposed = { section: "username", username: "Another.Name", reason: "New login" };
  const review = { ...decision, section: "username" };
  await assert.rejects(requestChange(employee, { ...proposed, username: "a b" }, now), status(400));
  await requestChange(employee, proposed, now);
  assert.equal(record.username, person.username);
  existing.add("another.name");
  await assert.rejects(decideChange(admin, review, now), status(409));
  existing.clear();
  await decideChange(admin, { ...review, username: "other.value" }, now);
  assert.equal(record.username, normalizeUsername(proposed.username));
  assert.equal(record.workspaceUsernameKey, record.username);
  assert.equal(record.email, person.email);
  assert.equal(record.detailReview.username.applied, true);
  await assert.rejects(decideChange(admin, review, now), status(409));
});

test("bank authorization stays separate from profile edits", async () => {
  const { employee, admin, record } = profiles();
  const change = { section: "bank", reason: "Change bank", holder: "Private", accountNumber: "000000000" };
  await requestChange(employee, change, now);
  assert.equal(record.detailReview.bank.proposed, undefined);
  await decideChange(admin, { ...decision, section: "bank" }, now);
  assert.equal(record.detailReview.bank.status, "Approved");
  await assert.rejects(requestChange(employee, change, now), status(409));
  await requestChange(employee, input, now);
  assert.equal(record.detailReview.profile.status, "Pending");
});

test("status pages scope items and counts to the same employee, with no 100-request cutoff", async () => {
  const all = Array.from({ length: 127 }, (_, i) => ({ _id: i, type: "Requisition", user: i % 2 ? "staff" : "someone", status: requisitionStatuses[i % 3] }));
  const rows = [...all, ...all.map((item) => ({ ...item, type: "Leave" }))];
  const select = (filter) => rows.filter((item) => Object.entries(filter).every(([name, v]) => item[name] === v));
  const requests = {
    aggregate: ([{ $match }]) => ({ toArray: () => requisitionStatuses.map((name) => ({
      _id: name, total: select($match).filter((row) => row.status === name).length,
    })) }),
    find(filter) { let start = 0, size = 0; return {
      sort() { return this; }, skip(n) { start = n; return this; }, limit(n) { size = n; return this; },
      toArray() { return select(filter).slice(start, start + size); },
    }; },
  };
  for (const role of ["employee", "hr", "admin"]) {
    const actor = { id: "staff", access: permissions(role) };
    const visible = all.filter((r) => role !== "employee" || r.user === actor.id);
    for (const filter of ["", ...requisitionStatuses]) {
      const result = await listRequisitions(actor, requests, filter, 0);
      assert.equal(result.count, visible.filter((r) => !filter || r.status === filter).length);
      assert.equal(Object.values(result.totals).reduce((a,b)=>a+b), visible.length);
      assert.ok(result.items.every((row) => row.type === "Requisition" && (role !== "employee" || row.user === actor.id) && (!filter || row.status === filter)));
      assert.ok(result.items.length <= pageSize);
    }
    if (actor.access.people) assert.equal((await listRequisitions(actor, requests, "", 4)).items.length, pageSize);
  }
  assert.deepEqual(decisionFilter("abc", "staff"), { _id: "abc", status: "Pending", user: { $ne: "staff" } });
});

test("chat and requisitions link pasted URLs without swallowing punctuation, parentheses or Bangla text", () => {
  const value = "দেখুন (https://example.org/a_(b)?x=1&y=2),\nwww.example.com/report।";
  const parts = linkParts(value);
  assert.equal(parts.map((piece) => piece.text).join(""), value);
  assert.deepEqual(parts.filter((piece) => piece.href).map((piece) => piece.href), ["https://example.org/a_(b)?x=1&y=2", "https://www.example.com/report"]);
  for (const unsafe of ["javascript:alert(1)", "data:text/html,test", "file:///home/test", "https://", "https://name:secret@example.org"]) {
    assert.ok(linkParts(unsafe).every((piece) => !piece.href));
  }
});

test("desktop opt-in survives logout without leaking across employees; opt-out stays off", () => {
  const memory = new Map();
  globalThis.window = {localStorage:{getItem:(key)=>memory.get(key) ?? null, setItem:(key,value)=>memory.set(key,value), removeItem:(key)=>memory.delete(key)}};
  try {
    memory.set("decors-desktop-notifications", "on");
    memory.set("decors-push-owner", "staff");
    assert.equal(desktopPreference("other"), false);
    assert.equal(desktopPreference("staff"), true);
    memory.delete("decors-push-owner");
    assert.equal(desktopPreference("staff"), true);
    assert.equal(desktopPreference("other"), false);
    desktopPreference("staff", false);
    assert.equal(desktopPreference("staff"), false);
    desktopPreference("other", true);
    assert.equal(desktopPreference("other"), true);
    assert.equal(desktopPreference("staff"), false);
  } finally { delete globalThis.window; }
});

test("employees have a stable default tone, an explicit selection and a short preview", () => {
  assert.equal(preferredTone("staff").id, preferredTone("staff", "unknown").id);
  assert.ok(new Set(["a", "b", "c", "d", "e"].map(id => preferredTone(id).id)).size > 1);
  let plays = 0;
  for (const tone of tones) {
    assert.equal(preferredTone("staff", tone.id).id, tone.id);
    playAlert({ currentTime: 0, destination: {}, createGain: () => ({ connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }),
      createOscillator: () => ({ connect() {}, frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start() { plays++; }, stop(value) { assert.ok(value < 1); } }) }, tone);
  }
  assert.equal(plays, tones.length);
});

test("review pushes match inbox IDs without exposing an employee's email", async () => {
  const { reviewEventId } = await import("../app/operations/inbox.js");
  const { pushPayload } = await import("../app/operations/web-push.mjs");
  const id = reviewEventId("ops:someone@example.org", "profile", now);
  assert.equal(JSON.parse(pushPayload(id)).id, id);
  assert.equal(id.includes("someone"), false);
  assert.notEqual(id, reviewEventId("ops:other@example.org", "profile", now));
  assert.notEqual(id, reviewEventId("ops:someone@example.org", "bank", now));
});

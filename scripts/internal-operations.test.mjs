import test from "node:test";
import assert from "node:assert/strict";
import { canClock, requestIp } from "../app/operations/office-network.mjs";
import { dhakaDate, firstAttendanceCorrectionDay, payrollTransition, permissions, taskTransition } from "../app/operations/rules.mjs";

test("attendance day rolls over at Dhaka midnight", () => {
  assert.equal(dhakaDate(new Date("2026-12-09T17:59:59Z")), "2026-12-09");
  assert.equal(dhakaDate(new Date("2026-12-09T18:00:00Z")), "2026-12-10");
});

test("attendance corrections include today and the previous seven Dhaka calendar dates", () => {
  assert.equal(firstAttendanceCorrectionDay("2027-01-03"), "2026-12-27");
  assert.equal(firstAttendanceCorrectionDay(dhakaDate(new Date("2026-12-09T18:00:00Z"))), "2026-12-03");
});

test("employees may submit their own task but may not verify it", () => {
  assert.equal(taskTransition("To Do", "In Progress", false, true), true);
  assert.equal(taskTransition("In Progress", "In Review", false, true), true);
  assert.equal(taskTransition("In Progress", "In Review", false, false), false);
  assert.equal(taskTransition("In Review", "Completed", false, true), true);
  assert.equal(taskTransition("In Review", "Completed", true, false), true);
  assert.equal(taskTransition("To Do", "Completed", true, false), false);
});

test("payroll transitions require the applicable role and preserve ordering", () => {
  assert.equal(payrollTransition("Draft", "Review", permissions("finance")), true);
  assert.equal(payrollTransition("Review", "Approved", permissions("finance")), false);
  assert.equal(payrollTransition("Review", "Approved", permissions("hr")), true);
  assert.equal(payrollTransition("Approved", "Paid", permissions("hr")), false);
  assert.equal(payrollTransition("Approved", "Paid", permissions("finance")), true);
  assert.equal(payrollTransition("Paid", "Draft", permissions("admin")), false);
});

test("project managers and employees have no payroll administration", () => {
  for (const role of ["project-manager", "employee"]) {
    assert.equal(permissions(role).payroll, false);
    assert.equal(permissions(role).people, false);
  }
});

import { attendanceDay, minutes, strongPassword } from "../app/operations/activity.mjs";

test("attendance colors distinguish fulfillment, late arrival, leave, and scheduled absence", () => {
  const options = {
    day: "2026-12-07", today: "2026-12-09", joined: "2026-11-01", workingDays: [1],
    entry: { status: "Present", checkIn: "2026-12-07T03:00:00Z", checkOut: "2026-12-07T10:00:00Z" },
  };
  assert.equal(attendanceDay(options), "Fulfilled");
  assert.equal(attendanceDay({ ...options, entry: { ...options.entry, status: "Late" } }), "Late");
  assert.equal(attendanceDay({ ...options, leave: true }), "Leave");
  assert.equal(attendanceDay({ ...options, entry: null }), "Absent");
  assert.equal(attendanceDay({ ...options, entry: null, workingDays: [] }), "No record");
});

test("minimum-length registration passwords need all character categories", () => {
  assert.equal(strongPassword("Demo#123"), true);
  assert.equal(strongPassword("Demo1234"), false);
  assert.equal(strongPassword("De#1234"), false);
  assert.equal(strongPassword("a".repeat(72) + "A1!"), false);
});

test("decimal hours are stored as minutes", () => {
  assert.equal(minutes("1.25"), 75);
  assert.equal(minutes("0"), null);
  assert.equal(minutes("-7"), null);
});

test("Hostinger attendance requires matching proxy IPs and the configured office IP", () => {
  const hostname = "cultured-magenta-boar-43.hostingersite.com";
  const office = "182.48.93.72";
  const outside = "192.0.2.12";
  const policy = { enabled: true, ips: [office] };
  const request = (realIp, forwarded, host = hostname) => new Request(`https://${host}/api/admin/operations/`, {
    headers: { "x-real-ip": realIp, "x-forwarded-for": forwarded },
  });

  assert.equal(canClock(policy, requestIp(request(office, `${outside}, ${office}`), false)), true);
  assert.equal(canClock({ enabled: false, ips: [office] }, null), true);
  assert.equal(canClock({ enabled: false, ips: [office] }, outside), true);
  assert.equal(canClock({ enabled: true, ips: [office, outside] }, outside), true);
  assert.equal(canClock(policy, requestIp(request(outside, `${office}, ${outside}`), false)), false);
  assert.equal(requestIp(request(office, outside), false), null);
  assert.equal(requestIp(request(office, office, "decorsdigital.com"), false), office);
  assert.equal(requestIp(request(office, office, "unconfigured.example"), false), null);
  assert.equal(requestIp(request(outside, office), true), office);
});

test("employee IDs are stable for existing signup records and preserve assigned IDs", async () => {
  const { employeeId } = await import("../app/operations/employee-id.mjs");
  const profile = { _id: "ops:employee@example.test", joined: "2026-12-14" };
  const identifier = employeeId(profile);
  assert.match(identifier, /^DW-20261214-[0-9A-F]{12}$/);
  assert.notEqual(identifier, employeeId({ ...profile, _id: "ops:other@example.test" }));
  assert.equal(identifier, employeeId({ ...profile, joined: "2027-01-01", employeeId: identifier }));
});

test("paid salary emails use the employee, payroll month, and configured addresses", async () => {
  const { salaryPaidMail } = await import("../app/operations/mail.js");
  const { salaryInvoiceNumber } = await import("../app/operations/employee-id.mjs");
  const mail = salaryPaidMail("Sample Employee", "2026-12", "hr@example.test", "no-reply@example.test");
  assert.equal(salaryInvoiceNumber("2026-12-15", "EMP-007"), "PS-15-12-2026-EMP-007");
  assert.equal(mail.subject, "Your Salary Has Been Paid | December 2026 | Decor’s Digital");
  assert.match(mail.text, /Dear Sample Employee,[\s\S]+December 2026[\s\S]+hr@example\.test/);
  assert.equal(mail.replyTo, "no-reply@example.test");
});

test("report exports produce paginated PDFs with real rows and an empty state", async () => {
  const { reportPdf } = await import("../app/operations/report-pdf.js");
  for (const rows of [[], Array.from({ length: 120 }, (_, index) => ["Sample employee", String(index)])]) {
    const pdf = reportPdf("Attendance report", "December 2026", ["Employee", "Line"], rows);
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    const count = Number(pdf.toString().match(/\/Count (\d+)/)?.[1]);
    assert.equal(count > 1, rows.length > 0);
  }
});

test("custom usernames normalize case and use the same syntax in forms and on the server", async () => {
  const { normalizeUsername, usernamePattern, duplicateUsername } = await import("../app/operations/username.mjs");
  assert.equal(normalizeUsername("Alex.Morgan-2"), "alex.morgan-2");
  assert.equal(normalizeUsername(" alex_morgan "), "alex_morgan");
  assert.equal(normalizeUsername("alex@example.test"), null);
  assert.equal(normalizeUsername("-alex"), null);
  assert.equal(normalizeUsername("a".repeat(31)), null);
  assert.equal(new RegExp("^" + usernamePattern + "$", "v").test("Alex.Morgan-2"), true);
  assert.equal(duplicateUsername({ code: 11000, keyPattern: { workspaceUsernameKey: 1 } }), true);
  assert.equal(Boolean(duplicateUsername({ code: 11000, keyPattern: { _id: 1 } })), false);
});

test("leadership and creative job designations do not elevate workspace permissions", async () => {
  const { departments, designations } = await import("../app/operations/employee.mjs");
  assert.ok(departments.includes("Leadership") && departments.includes("Creative"));
  for (const title of ["CEO", "Director", "Graphics Designer"]) assert.ok(designations.includes(title));
  assert.equal(permissions("employee").accounts, false);
  assert.equal(permissions("employee").finance, false);
});

test("email URLs remain clickable while arbitrary HTML is escaped", async () => {
  const { linkifyMail, announcementMail, employeeConfirmationMail } = await import("../app/operations/mail.js");
  const html = linkifyMail('See https://example.com/path?x=1&y=2#test.\n<script>alert(1)</script>');
  assert.match(html, /href="https:\/\/example\.com\/path\?x=1&amp;y=2#test"/);
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<script>"));
  const former = process.env.NEXTAUTH_URL;
  process.env.NEXTAUTH_URL = "https://decorsdigital.com";
  try {
    assert.match(announcementMail("Notice", "Visit https://example.com/a").html, /href="https:\/\/example\.com\/a"/);
    assert.match(employeeConfirmationMail("test-token").html, /href="https:\/\/decorsdigital\.com\/admin\/auth\/employee-confirm\/#test-token"/);
  } finally {
    if (former === undefined) delete process.env.NEXTAUTH_URL; else process.env.NEXTAUTH_URL = former;
  }
});

test("a username review request builds an inbox event without duplicate announcements", async () => {
  const { workspaceInbox, messageScope } = await import("../app/operations/inbox.js");
  const now = new Date();
  const review = { _id: "employee-1", name: "Employee", detailReview: { username: { status: "Pending", requestedAt: now } } };
  const chain = (rows) => ({ sort() { return this; }, limit() { return this; }, toArray: async () => rows });
  const collection = (rows = []) => ({ find: () => chain(rows), findOne: async () => null, distinct: async () => [] });
  const users = { find(filter) { return chain(filter.workspaceAccount && filter.isActive ? [review] : []); } };
  const actor = { id: "admin", users, access: permissions("admin") };
  let messageFilter;
  const ops = { attendance: collection(), requests: collection(), time_entries: collection(),
    messages: { find(filter) { messageFilter = filter; return chain([{ _id: "msg", sender: "employee-1", senderName: "Employee",
      channel: "project", room: "project-1", body: "Update", createdAt: now },
      { _id: "feedback", channel: "project", room: "project-1", sender: "employee-1", senderName: "Employee",
        body: "Change request", important: true, createdAt: now }]); } },
    inbox: collection(), message_reads: collection(), payroll: collection(), announcements: collection([{ _id: "notice", title: "Office notice", createdAt: now }]),
    projects: collection([{ _id: "project-1", client: "client-1" }]), tasks: collection(),
    project_events: collection([{ _id: "assigned", user: "admin", project: "project-1", title: "New project assigned", detail: "Example", subject: "project:project-1", createdAt: now }]) };
  const rows = await workspaceInbox(actor, ops);
  assert.equal(rows.filter((item) => item.id.startsWith("details:")).length, 1);
  assert.equal(rows.filter((item) => item.id === "announcement:notice").length, 1);
  assert.equal(rows.find((item) => item.id === "message:msg").subject, "project:project-1");
  assert.equal(rows.find((item) => item.id === "message:msg").important, false);
  const highlighted = rows.find((item) => item.id === "message:feedback");
  assert.equal(highlighted.important, true);
  assert.equal(highlighted.highlighted, true);
  assert.match(highlighted.title, /^Important/);
  assert.equal(rows.find((item) => item.id === "project-event:assigned").subject, "project:project-1");
  assert.ok(messageFilter.$or.some((clause) => clause.participants === "admin"));
  assert.ok(messageFilter.$or.some((clause) => clause.channel === "project" && clause.room.$in.includes("project-1")));
});


import { assigneeIds, assignmentIds, matchesAssignees, taskFitsTeam, taskReviewer, teamIds, taskSearchPattern } from "../app/operations/projects.mjs";

test("multi-assignee records preserve legacy task ownership and deduplicate people", () => {
  assert.deepEqual(assigneeIds({ assignee: "one" }), ["one"]);
  assert.deepEqual(assigneeIds({ assignee: "old", assignees: ["one", "two", "one"] }), ["one", "two"]);
  assert.deepEqual(assignmentIds(["one", "two", "one"]), ["one", "two"]);
  assert.deepEqual(assignmentIds(undefined, "legacy"), ["legacy"]);
  assert.equal(assignmentIds([{}]), null);
  assert.equal(assignmentIds(new Array(51).fill("x")), null);
  assert.equal(matchesAssignees({ assignees: ["one", "two"] }, ["two", "three"]), true);
  assert.equal(matchesAssignees({ assignee: "one" }, ["three"]), false);
});

test("all task assignees and supervisors must belong to the selected project", () => {
  const project = { manager: "manager", members: ["one", "two"] };
  assert.deepEqual(teamIds(project), ["one", "two", "manager"]);
  assert.equal(taskFitsTeam({ assignees: ["one", "two"], supervisor: "manager" }, project), true);
  assert.equal(taskFitsTeam({ assignees: ["one", "outsider"] }, project), false);
  assert.equal(taskFitsTeam({ assignee: "one", supervisor: "outsider" }, project), false);
  assert.equal(taskFitsTeam({ assignee: "two" }, { ...project, members: ["one"] }), false);
  assert.equal(taskReviewer({ assignees: ["one", "two"], supervisor: "two" }, project, { id: "two", access: permissions("employee") }), false);
  assert.equal(taskReviewer({ assignees: ["one", "two"] }, project, { id: "manager", access: permissions("employee") }), true);
});

test("revision workflow requires review, then assignee revision, then resubmission", () => {
  assert.equal(taskTransition("In Review", "Changes Requested", true, false), true);
  assert.equal(taskTransition("In Review", "Changes Requested", false, true), false);
  assert.equal(taskTransition("To Do", "Changes Requested", true, false), false);
  assert.equal(taskTransition("Changes Requested", "In Revision", false, true), true);
  assert.equal(taskTransition("Changes Requested", "In Revision", false, false), false);
  assert.equal(taskTransition("Changes Requested", "In Progress", false, true), false);
  assert.equal(taskTransition("In Revision", "In Review", false, true), true);
  assert.equal(taskTransition("In Revision", "Completed", true, false), false);
  assert.equal(taskTransition("In Review", "Completed", true, false), true);
});

test("global task search is a literal, length-limited pattern", () => {
  assert.equal(new RegExp(taskSearchPattern("Logo (v2)+"), "i").test("Logo (v2)+"), true);
  assert.equal(new RegExp(taskSearchPattern(".*")).test("unrelated"), false);
  assert.equal(taskSearchPattern("x".repeat(150)).length, 100);
});

test("attachment previews allow only safe types verified by content", async () => {
  const { attachmentPreviewType } = await import("../app/operations/attachment-preview.mjs");
  const bytes = (text) => Buffer.from(text);
  assert.equal(attachmentPreviewType("logo.png", Buffer.from([137,80,78,71,13,10,26,10])), "image/png");
  assert.equal(attachmentPreviewType("photo.jpg", Buffer.from([255,216,255,0])), "image/jpeg");
  assert.equal(attachmentPreviewType("photo.webp", bytes("RIFF0000WEBP")), "image/webp");
  assert.equal(attachmentPreviewType("report.pdf", bytes("%PDF-1.7")), "application/pdf");
  assert.equal(attachmentPreviewType("notes.txt", bytes("<script>alert(1)</script>")), "text/plain; charset=utf-8");
  assert.equal(attachmentPreviewType("fake.png", bytes("<html>test</html>")), null);
  assert.equal(attachmentPreviewType("fake.pdf", bytes("<html>test</html>")), null);
  assert.equal(attachmentPreviewType("file.svg", bytes("<svg/>")), null);
  assert.equal(attachmentPreviewType("file.csv", Buffer.from([0, 255])), null);
});

test("conversation read marks preserve independent rooms and IDs containing colons", async () => {
  const { threadKey, splitThread, messageReadClauses, messageWasRead, readMark } = await import("../app/operations/messaging.mjs");
  const date = new Date("2026-12-21T09:00:00Z");
  const marks = [{ channel: "direct", room: "ops:person@example.com", through: date }, { channel: "team", room: "", through: date }];
  assert.deepEqual(splitThread(threadKey("direct", "ops:person@example.com")), { channel: "direct", room: "ops:person@example.com" });
  assert.deepEqual(splitThread("team"), { channel: "team", room: "" });
  assert.equal(splitThread("unknown:abc"), null);
  assert.equal(messageWasRead({ participants: ["me", "ops:person@example.com"], sender: "ops:person@example.com", createdAt: date }, marks), true);
  assert.equal(messageWasRead({ channel: "project", room: "one", createdAt: date }, marks), false);
  assert.equal(messageWasRead({ channel: "team", createdAt: new Date(+date + 1) }, marks), false);
  assert.deepEqual(messageReadClauses("me", marks)[0], { participants: "me", sender: "ops:person@example.com", createdAt: { $lte: date } });
  assert.deepEqual(readMark("me", "team", "", date).updateOne.update.$max, { through: date });
});

test("unread conversation query counts only incoming messages in permitted rooms", async () => {
  const { unreadConversations } = await import("../app/operations/messaging.mjs");
  let captured;
  const ops = { messages: { aggregate(pipeline) { captured = pipeline; return { toArray: async () => [{ _id: { channel: "team", room: "" }, count: 3 }] }; } } };
  const scope = [{ channel: "team" }, { participants: "me" }];
  const result = await unreadConversations("me", ops, scope, []);
  assert.deepEqual(captured[0].$match, { sender: { $ne: "me" }, $or: scope });
  assert.equal(result[0].count, 3);
});

test("meal weeks start on Sunday, contain five workdays and handle month boundaries", async () => {
  const { menuDays, weekStart, isMealDay, shiftDay } = await import("../app/operations/feedback.mjs");
  assert.equal(weekStart("2027-01-01"), "2026-12-27");
  assert.deepEqual(menuDays("2027-01-01").map((day) => day.day), ["2026-12-27","2026-12-28","2026-12-29","2026-12-30","2026-12-31"]);
  assert.equal(isMealDay("2027-01-01"), false);
  assert.equal(isMealDay("2027-01-03"), true);
  assert.equal(shiftDay("2026-12-27", 7), "2027-01-03");
});
test("meal ratings reset daily, workplace categories reset monthly and legacy culture cannot repeat", async () => {
  const { feedbackPeriod, feedbackSubmitted, validScore } = await import("../app/operations/feedback.mjs");
  const profile = { lastRatingMonth: "2026-12", feedbackPeriods: { meal: "2026-12-22", collaboration: "2026-12" } };
  assert.equal(feedbackSubmitted(profile, "culture", "2026-12-23"), true);
  assert.equal(feedbackSubmitted(profile, "collaboration", "2026-12-23"), true);
  assert.equal(feedbackSubmitted(profile, "meal", "2026-12-22"), true);
  assert.equal(feedbackSubmitted(profile, "meal", "2026-12-23"), false);
  assert.equal(feedbackSubmitted(profile, "collaboration", "2027-01-03"), false);
  assert.equal(feedbackPeriod("meal", "2026-12-23"), "2026-12-23");
  for (const value of [0, 6, 1.5, NaN]) assert.equal(validScore(value), false);
  assert.equal(validScore(5), true);
});
test("mentions require a selected authorized teammate and actual mention text; all stays in the room", async () => {
  const { mentionRecipients, mentionAll, mentionedName } = await import("../app/operations/feedback.mjs");
  const candidates = [{ _id: "a", name: "Asha Karim" }, { _id: "b", name: "B. Rahman" }];
  assert.deepEqual(mentionRecipients("Hi @Asha Karim!", ["a","outsider"], candidates, "project").recipients, [{ id: "a", name: "Asha Karim" }]);
  assert.equal(mentionRecipients("Hi @Asha Karim!", ["b"], candidates, "project").recipients.length, 0);
  assert.equal(mentionRecipients("@all please check", [], candidates, "project").recipients.length, 2);
  assert.equal(mentionRecipients("@all please check", [], candidates, "direct").recipients.length, 0);
  assert.equal(mentionAll("email@example.com @alligator"), false);
  assert.equal(mentionedName("Hi @B. Rahman,", "B. Rahman"), true);
  assert.equal(mentionedName("Hi @B. Rahmanian", "B. Rahman"), false);
});
test("Strategist is an employee designation without privileged RBAC access", async () => {
  const { designations } = await import("../app/operations/employee.mjs");
  assert.ok(designations.includes("Strategist"));
  assert.equal(permissions("employee").accounts, false);
});

import { attendanceRevision, correctionDay, correctionRequestFilter, eligibleAttendanceDay, manualAttendanceTimes, saveCorrection } from "../app/operations/attendance-correction.mjs";

test("manual requests lock the requested date and are limited to the existing correction window", () => {
  const today = "2026-12-22";
  assert.equal(eligibleAttendanceDay("2026-12-15", today), true);
  assert.equal(eligibleAttendanceDay("2026-12-14", today), false);
  assert.equal(eligibleAttendanceDay("2026-12-23", today), false);
  assert.equal(eligibleAttendanceDay("2026-02-30", "2026-03-01"), false);
  assert.equal(correctionDay({}, "2026-12-21", today), "2026-12-21");
  assert.equal(correctionDay({ start: "2026-12-21" }, "2026-12-21", today), "2026-12-21");
  assert.throws(() => correctionDay({ start: "2026-12-21" }, "2026-12-20", today), /date requested/);
});

test("manual times use Dhaka time and reject reversed, malformed and future attendance", () => {
  const now = new Date("2026-12-22T08:00:00Z");
  const times = manualAttendanceTimes("2026-12-22", "09:00", "14:00", now);
  assert.equal(times.checkIn.toISOString(), "2026-12-22T03:00:00.000Z");
  assert.equal(times.checkOut.toISOString(), "2026-12-22T08:00:00.000Z");
  assert.equal(manualAttendanceTimes("2026-12-22", "09:00:01", "", now).checkOut, null);
  assert.throws(() => manualAttendanceTimes("2026-12-22", "10:00", "09:00", now), /at or after/);
  assert.throws(() => manualAttendanceTimes("2026-12-22", "09:00", "14:01", now), /future/);
  assert.throws(() => manualAttendanceTimes("2026-12-22", "24:00", "", now), /valid Dhaka time/);
});

test("manual approval creates only the requesting employee's record and links both writes to the same transaction", async () => {
  const item = { _id: "req-1", user: "emp-1", start: "2026-12-21" };
  const now = new Date("2026-12-22T08:00:00Z");
  const times = manualAttendanceTimes(item.start, "09:00", "17:00", now);
  const session = {};
  let record, reviewed;
  const ops = {
    attendance: {
      async findOne(filter, options) { assert.deepEqual(filter, { _id: "2026-12-21:emp-1", user: "emp-1", day: item.start }); assert.equal(options.session, session); return null; },
      async insertOne(value, options) { record = value; assert.equal(options.session, session); },
    },
    requests: { async updateOne(filter, changes, options) { assert.deepEqual(filter, correctionRequestFilter(item._id, "admin")); reviewed = changes.$set; assert.equal(options.session, session); return { modifiedCount: 1 }; } },
  };
  await saveCorrection({ ops, item, reviewer: "admin", day: item.start, version: "", times, status: "Present", decision: "Verified", now, session });
  assert.equal(record.user, item.user);
  assert.equal(record.source, "manual");
  assert.equal(record.correctionRequestId, item._id);
  assert.equal(reviewed.status, "Approved");
  assert.equal(reviewed.manualAttendance.checkIn, times.checkIn);
  assert.equal(reviewed.manualAttendance.checkOut, times.checkOut);
  assert.equal(reviewed.manualAttendance.previous, null);
  assert.deepEqual(correctionRequestFilter(item._id, "admin"), { _id: item._id, type: "Attendance correction", status: "Pending", user: { $ne: "admin" } });
});

test("existing attendance needs its current revision and preserves a recorded check-out", async () => {
  const item = { _id: "req-2", user: "emp-2", start: "2026-12-21" };
  const now = new Date("2026-12-22T08:00:00Z");
  const current = { ...manualAttendanceTimes(item.start, "10:00", "17:00", now), createdAt: now, status: "Late" };
  const times = manualAttendanceTimes(item.start, "09:00", "17:00", now);
  let written = 0, review;
  const ops = {
    attendance: { async findOne() { return current; }, async updateOne(filter, change) { written++; assert.equal(filter.user, item.user); assert.equal(change.$set.source, "manual"); return { matchedCount: 1 }; } },
    requests: { async updateOne(filter, changes) { review = changes.$set; return { modifiedCount: 1 }; } },
  };
  const args = { ops, item, reviewer: "admin", day: item.start, times, status: "Present", decision: "", now, session: {} };
  await assert.rejects(saveCorrection({ ...args, version: "" }), /changed since/);
  await assert.rejects(saveCorrection({ ...args, version: attendanceRevision(current), times: { ...times, checkOut: null } }), /cannot be removed/);
  assert.equal(written, 0);
  await saveCorrection({ ...args, version: attendanceRevision(current) });
  assert.equal(written, 1);
  assert.equal(review.manualAttendance.previous.checkIn, current.checkIn);
  assert.equal(review.manualAttendance.previous.checkOut, current.checkOut);
  assert.equal(review.manualAttendance.previous.status, "Late");
});

test("meal delegation changes just meal access, not the underlying role or other permissions", async () => {
  const { roles, mealAssignment } = await import("../app/operations/rules.mjs");
  for (const role of roles) {
    const base = permissions(role);
    assert.equal(base.manageMeals, ["admin", "office-operator"].includes(role), role);
    assert.deepEqual(permissions(role, true), { ...base, manageMeals: true });
    assert.deepEqual(permissions(role, false), { ...base, manageMeals: role === "admin" });
  }
  assert.equal(permissions("employee", "true").manageMeals, false);
  assert.equal(permissions("unknown", true).manageMeals, false);
  for (const enabled of [true, false]) {
    const { filter, changes } = mealAssignment(enabled);
    assert.deepEqual(changes, { mealManager: enabled });
    assert.deepEqual(filter.workspaceRole.$in, roles.filter((role) => role !== "admin"));
    assert.equal(filter.workspaceAccount, true);
    assert.deepEqual(filter.registrationStatus.$nin, ["pending", "declined"]);
    assert.equal(filter.isActive, enabled ? true : undefined);
  }
  for (const value of ["true", null, undefined, 0, {}]) assert.equal(mealAssignment(value), null);
});

test("meal feedback is private to meal managers and never includes other rating categories or identities", async () => {
  const { mealManagementFeedback } = await import("../app/operations/feedback.mjs");
  const { permissions } = await import("../app/operations/rules.mjs");
  let calls = 0;
  const ops = { feedback: {
    aggregate(pipeline) {
      calls++;
      assert.deepEqual(pipeline[0], { $match: { category: "meal" } });
      assert.ok(!pipeline.some((stage) => stage.$match?.count));
      assert.ok(pipeline.some((stage) => stage.$limit === 30));
      return { toArray: async () => [
        { _id: "2026-12-23", count: 1, average: 2 },
        { _id: "2026-12-22", count: 2, average: 3.5 },
        { _id: "2026-12-21", count: 3, average: 4 },
      ] };
    },
    find(query, options) {
      calls++;
      assert.deepEqual(query.category, "meal");
      assert.deepEqual(query.period.$in, ["2026-12-21"]);
      assert.deepEqual(options.projection, { _id: 0, period: 1, comment: 1 });
      return { limit: () => ({ toArray: async () => [{ period: "2026-12-21", comment: "More vegetables" }] }) };
    },
  } };
  for (const role of ["employee", "hr", "finance", "project-manager"]) assert.equal(await mealManagementFeedback(permissions(role), ops), null);
  assert.equal(calls, 0);
  for (const role of ["admin", "office-operator"]) assert.deepEqual(await mealManagementFeedback(permissions(role), ops), {
    rows: [
      { period: "2026-12-23", count: 1, average: null },
      { period: "2026-12-22", count: 2, average: null },
      { period: "2026-12-21", count: 3, average: 4 },
    ],
    comments: [{ period: "2026-12-21", comment: "More vegetables" }],
  });
  assert.equal(calls, 4);
});

test("a first meal vote creates a visible count but does not query private suggestions", async () => {
  const { mealManagementFeedback } = await import("../app/operations/feedback.mjs");
  const ops = { feedback: {
    aggregate: () => ({ toArray: async () => [{ _id: "2026-12-30", count: 1, average: 5 }] }),
    find: () => assert.fail("Small groups cannot publish comments"),
  } };
  assert.deepEqual(await mealManagementFeedback(permissions("project-manager", true), ops), {
    rows: [{ period: "2026-12-30", count: 1, average: null }], comments: [],
  });
  assert.equal(await mealManagementFeedback(permissions("office-operator", false), ops), null);
});

import { readWorkspaceLocation, workspaceLocationSearch, workspaceTabs } from "../app/operations/workspace-location.mjs";
import { taskStatusEvent, projectEventFilter, sortWorkspaceTasks } from "../app/operations/projects.mjs";

test("workspace URLs retain exact sections and project/task selection on reload", () => {
  for (const tab of workspaceTabs(permissions("admin"))) {
    const state = { tab, projectId: "project-1", taskId: "task-1", projectView: "board", thread: "direct:person-1", attendancePerson: "employee-1" };
    const query = workspaceLocationSearch("?campaign=internal", state);
    const restored = readWorkspaceLocation(query, permissions("admin"));
    assert.equal(restored.tab, tab);
    assert.equal(new URLSearchParams(query).get("campaign"), "internal");
    if (tab === "Projects") {
      assert.equal(restored.projectId, "project-1");
      assert.equal(restored.taskId, "task-1");
      assert.equal(restored.projectView, "board");
    } else assert.equal(restored.projectId, "");
    if (tab === "Attendance") assert.equal(restored.attendancePerson, "employee-1");
    if (tab === "Messages") assert.equal(restored.thread, "direct:person-1");
  }
  assert.equal(readWorkspaceLocation("?page=overview").tab, "Home");
  assert.equal(readWorkspaceLocation("?page=somewhere").tab, "Home");
  assert.equal(readWorkspaceLocation("?page=settings", permissions("employee")).tab, "Home");
  assert.equal(readWorkspaceLocation("?page=attendance&employee=other", permissions("employee")).attendancePerson, "");
  assert.equal(readWorkspaceLocation("?page=messages&thread=unknown:room").thread, "team");
  assert.equal(readWorkspaceLocation("?page=projects").projectView, "list");
});

test("every allowed status transition sends one scoped event to the project manager, supervisor and assignees", () => {
  const project = { _id: "p", manager: "manager", members: ["a", "b", "supervisor"] };
  const task = { _id: "t", name: "Artwork", assignees: ["a", "b", "removed"], supervisor: "supervisor" };
  const moves = [
    ["Backlog", "To Do"], ["To Do", "In Progress"], ["In Progress", "In Review"],
    ["In Review", "Changes Requested"], ["Changes Requested", "In Revision"],
    ["In Revision", "In Review"], ["In Review", "Completed"],
  ];
  for (const [from, to] of moves) {
    const actor = { id: "a", access: permissions("admin") };
    assert.equal(taskTransition(from, to, true, true), true);
    const event = taskStatusEvent({ ...task, status: from }, project, to, actor, to === "Changes Requested" ? { note: "Revise headline" } : null);
    assert.equal(event.kind, "task-status");
    assert.equal(event.subject, "task:t");
    assert.deepEqual(event.recipients, ["b", "supervisor", "manager"]);
    assert.ok(event.detail.includes(from + " → " + to));
    if (to === "Changes Requested") assert.ok(event.detail.includes("Revise headline"));
    assert.equal(event.project, "p");
  }
  const employeeFilter = projectEventFilter({ id: "b", access: permissions("employee") }, ["p"]);
  assert.deepEqual(employeeFilter, { project: { $in: ["p"] }, $or: [{ user: "b" }, { kind: "task-status", createdBy: { $ne: "b" }, recipients: "b" }] });
  const adminFilter = projectEventFilter({ id: "admin", access: permissions("admin") }, ["p"]);
  assert.deepEqual(adminFilter, { project: { $in: ["p"] }, $or: [{ user: "admin" }, { kind: "task-status", createdBy: { $ne: "admin" } }] });
});

test("unified task list prioritizes due dates and keeps completed work last", () => {
  const tasks = [
    { name: "Completed", status: "Completed", deadline: "2026-12-01" },
    { name: "Later", status: "To Do", deadline: "2026-12-29" },
    { name: "Soon", status: "In Review", deadline: "2026-12-23" },
    { name: "Unscheduled", status: "Backlog" },
  ];
  assert.deepEqual(sortWorkspaceTasks(tasks).map((task) => task.name), ["Soon", "Later", "Unscheduled", "Completed"]);
  assert.equal(tasks[0].name, "Completed");
});


import { showDesktopAlert } from "../app/admin/desktop-alerts.mjs";

test("desktop alert displays directly without depending on service-worker readiness", async () => {
  class Native {
    static permission = "granted";
    constructor() { queueMicrotask(() => this.onshow?.()); }
    close() {}
  }
  let registrationCalls = 0;
  const result = await showDesktopAlert({
    title: "Decor's OS", options: {}, NotificationClass: Native,
    getRegistration: () => { registrationCalls++; throw new Error("Not needed"); },
  });
  assert.equal(result, "native");
  assert.equal(registrationCalls, 0);
});

test("desktop alert falls back to persistent notifications and times out on stalled registration", async () => {
  class UnsupportedNative {
    static permission = "granted";
    constructor() { throw new TypeError("Unsupported"); }
  }
  let calls = 0;
  const args = { title: "Decor's OS", options: {}, NotificationClass: UnsupportedNative };
  assert.equal(await showDesktopAlert({ ...args, getRegistration: async () => ({ showNotification: async () => { calls++; } }) }), "service-worker");
  assert.equal(calls, 1);
  await assert.rejects(showDesktopAlert({ ...args, getRegistration: () => new Promise(() => {}), timeoutMs: 10 }), /did not become ready/);
});

test("blocked browser notification permission is reported without trying delivery", async () => {
  class Blocked { static permission = "denied"; }
  await assert.rejects(showDesktopAlert({ title: "Test", options: {}, NotificationClass: Blocked }), /Allow notifications/);
});

import { mailConfiguration, workspaceMailConfigured, HR_MAILBOX } from "../app/operations/mail-settings.mjs";
import { normalizePushSubscription, pushPayload, subscriptionId, subscribeWorkspacePush, deliverWorkspacePush } from "../app/operations/web-push.mjs";
import webpush from "web-push";

test("HR SMTP configuration authenticates as the actual domain mailbox and preserves legacy until configured", () => {
  const legacy = { EMAIL_USER: "legacy@example.com", EMAIL_PASS: "example-password" };
  assert.equal(mailConfiguration(legacy).from, legacy.EMAIL_USER);
  const hr = mailConfiguration({ ...legacy, HR_SMTP_PASS: "fixture-password" });
  assert.equal(hr.from, HR_MAILBOX);
  assert.deepEqual(hr.transport.auth, { user: HR_MAILBOX, pass: "fixture-password" });
  assert.equal(hr.transport.host, "smtp.hostinger.com");
  assert.equal(hr.transport.port, 465);
  assert.equal(hr.transport.secure, true);
  const tls = mailConfiguration({ HR_SMTP_PASS: "fixture-password", HR_SMTP_PORT: "587" });
  assert.equal(tls.transport.requireTLS, true);
  assert.equal(tls.transport.secure, false);
  assert.equal(workspaceMailConfigured({}), false);
  assert.throws(() => mailConfiguration({ HR_SMTP_PASS: "fixture", HR_SMTP_PORT: "25" }));
});

test("Web Push accepts only supported HTTPS push services and valid key lengths", () => {
  const keys = { p256dh: webpush.generateVAPIDKeys().publicKey, auth: Buffer.alloc(16, 5).toString("base64url") };
  const good = { endpoint: "https://fcm.googleapis.com/fcm/send/example", keys };
  assert.deepEqual(normalizePushSubscription(good), good);
  for (const endpoint of ["http://fcm.googleapis.com/send", "https://localhost/send", "https://127.0.0.1/send", "https://fcm.googleapis.com.evil.test/send", "https://fcm.googleapis.com:444/send", "https://other@fcm.googleapis.com/send"]) {
    assert.equal(normalizePushSubscription({ ...good, endpoint }), null);
  }
  assert.equal(normalizePushSubscription({ ...good, keys: { ...keys, auth: "bad" } }), null);
  assert.equal(subscriptionId(good.endpoint).length, 64);
  assert.deepEqual(JSON.parse(pushPayload("dm:123", "direct")), { id: "dm:123", kind: "direct" });
  assert.throws(() => pushPayload("https://example.com", "direct"));
});

test("Web Push sends only to the intended owner's active devices, deletes expired endpoints, and sends no sensitive text", async () => {
  const signing = webpush.generateVAPIDKeys();
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/example", keys: { p256dh: webpush.generateVAPIDKeys().publicKey, auth: Buffer.alloc(16, 1).toString("base64url") } };
  const saved = { _id: subscriptionId(sub.endpoint), user: "employee-a", subscription: sub };
  let filter, deleted;
  const fake = { collection(name) {
    if (name === "ops_push_config") return { findOne: async () => signing };
    return {
      find(query) { filter = query; return { limit() { return { toArray: async () => [saved] }; } }; },
      deleteOne: async (query) => { deleted = query; },
    };
  } };
  const sent = await deliverWorkspacePush(fake, ["employee-a", "employee-a"], { id: "dm:message", kind: "direct", body: "confidential" }, { send: async (subscription, payload, config) => {
    assert.equal(subscription.endpoint, sub.endpoint);
    assert.deepEqual(JSON.parse(payload), { id: "dm:message", kind: "direct" });
    assert.equal(config.urgency, "high");
  } });
  assert.deepEqual(filter.user, { $in: ["employee-a"] });
  assert.ok(filter.expiresAt.$gt instanceof Date);
  assert.deepEqual(sent, { accepted: 1, attempted: 1 });
  const failed = await deliverWorkspacePush(fake, ["employee-a"], { id: "dm:message", kind: "direct" }, { send: async () => { throw Object.assign(new Error("gone"), { statusCode: 410 }); } });
  assert.equal(failed.accepted, 0);
  assert.deepEqual(deleted, { _id: saved._id, user: saved.user });
});

import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("push subscription is tied to the signed-in account, rather than caller identity", async () => {
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/new-device",
    keys: { p256dh: webpush.generateVAPIDKeys().publicKey, auth: Buffer.alloc(16, 1).toString("base64url") }, user: "not-the-signed-in-user" };
  let write;
  const actor = { id: "employee-b", sessionExpiry: Date.now() + 3600000, db: { collection: () => ({
    updateOne: async (...args) => { write = args; },
    find: () => ({ sort: () => ({ skip: () => ({ project: () => ({ toArray: async () => [] }) }) }) }),
  }) } };
  assert.equal(await subscribeWorkspacePush(actor, sub), true);
  assert.equal(write[0]._id, subscriptionId(sub.endpoint));
  assert.equal(write[1].$set.user, actor.id);
  assert.equal(write[1].$set.subscription.user, undefined);
  assert.ok(+write[1].$set.expiresAt <= actor.sessionExpiry);
});

test("push-capable service worker displays a generic direct message when the workspace is in the background", async () => {
  const handlers = {}, notifications = [], posted = [];
  const self = { addEventListener: (type, handler) => { handlers[type] = handler; },
    location: { origin: "https://decorsdigital.com" },
    clients: { matchAll: async () => [{ url: "https://decorsdigital.com/admin/?page=projects", focused: false, visibilityState: "hidden", postMessage: (message) => posted.push(message) }] },
    registration: { getNotifications: async () => [], showNotification: async (title, options) => notifications.push({ title, options }) },
  };
  runInNewContext(readFileSync(new URL("../public/decors-notifications.js", import.meta.url), "utf8"), { self, URL });
  let task;
  handlers.push({ data: { json: () => ({ id: "dm:fixture", kind: "direct", body: "confidential text" }) }, waitUntil: (promise) => { task = promise; } });
  await task;
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].options.body, "You have a new direct message.");
  assert.equal(notifications[0].options.silent, false);
  assert.equal(notifications[0].options.tag, "decors:dm:fixture");
  assert.equal(posted[0].type, "decors-notification-received");
  assert.equal(posted[0].id, "dm:fixture");
});

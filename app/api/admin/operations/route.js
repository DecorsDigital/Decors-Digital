import { StaffError, staffRead, staffAction } from "../../../operations/staff-hub.mjs";
import { noticeScope, noticeAudience } from "../../../operations/announcements.mjs";
import { closeTaskTimers, taskTimePipeline, timerBlockReason } from "../../../operations/task-time.mjs";
import { messageView, reactionUpdate } from "../../../operations/reactions.mjs";
import { KpiError, getWorkFile, kpiView, rateTask, taskRatings } from "../../../operations/kpi-store.mjs";
import { deliveryUpdate } from "../../../operations/kpis.mjs";
import { AttendanceCorrectionError, attendanceRevision, correctionDay, correctionRequestFilter, manualAttendanceTimes, saveCorrection } from "../../../operations/attendance-correction.mjs";
import { feedbackCategories, feedbackPeriod, feedbackSubmitted, isMealDay, menuDays, validScore, weekStart, mentionRecipients, mealManagementFeedback } from "../../../operations/feedback.mjs";
import { conversationPage, readMark, setMessageImportance, splitThread, threadKey, unreadConversations } from "../../../operations/messaging.mjs";
import { attachmentPreviewType } from "../../../operations/attachment-preview.mjs";
import { duplicateUsername, normalizeUsername, usernameAvailable, usernameHelp } from "../../../operations/username.mjs";
import { reportPdf } from "../../../operations/report-pdf";
import { listRequisitions, requisitionStatuses, decisionFilter } from "../../../operations/requisitions.mjs";
import { assignments } from "../../../operations/employee.mjs";
import { ProfileError, requestChange, decideChange } from "../../../operations/profile-review.mjs";
import { employeeId, salaryInvoiceNumber } from "../../../operations/employee-id.mjs";
import { seal, unseal } from "../../../operations/payroll-private.mjs";
import { canClock, normalizeIp, requestIp } from "../../../operations/office-network.mjs";
import { markInboxRead, messageScope, workspaceInbox, reviewEventId } from "../../../operations/inbox";
import { pushKeys, subscribeWorkspacePush, unsubscribeWorkspacePush, deliverWorkspacePush } from "../../../operations/web-push.mjs";
import { HR_MAILBOX, workspaceMailConfigured } from "../../../operations/mail-settings.mjs";
import { announcementMail, salaryPaidMail, sendWorkspaceMail, workspaceOrigin } from "../../../operations/mail";
import { canCreateTask, canStartProjectFor, managesProject, assigneeIds, assignmentIds, teamIds, taskFitsTeam, taskReviewer, taskSearchPattern, taskStatusEvent } from "../../../operations/projects.mjs";
import { minutes } from "../../../operations/activity.mjs";
import { payslip, PAYSLIP_TEMPLATE } from "../../../operations/payslip";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { getToken } from "next-auth/jwt";
import clientPromise from "../../../utils/mongodb";
import { datedRequestTypes, dhakaDate, firstAttendanceCorrectionDay, payrollTransition, workspacePermissions, staffAccessChanges, mealAssignment, requestTypes, roles, statuses, taskTransition } from "../../../operations/rules.mjs";

export const dynamic = "force-dynamic";

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function check(condition, message = "You do not have access to this action.", status = 403) {
  if (!condition) throw new RequestError(message, status);
}

function field(value, max = 160) {
  check(typeof value === "string" && value.trim() && value.length <= max, "A required field is missing or too long.", 400);
  return value.trim();
}

function date(value) {
  check(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value), "Choose a valid date.", 400);
  const parsed = new Date(value);
  check(Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value, "Choose a valid date.", 400);
  return value;
}

function money(value) {
  check(typeof value === "string" && /^\d{1,9}(\.\d{1,2})?$/.test(value), "Enter a valid BDT amount.", 400);
  return Math.round(Number(value) * 100);
}

function pdfDownload(filename, bytes) {
  return new Response(bytes, { headers: { "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
    "Content-Disposition": 'attachment; filename="' + filename + '"' } });
}

async function unreadRows(actor, ops) {
  const [marks, scope] = await Promise.all([ops.message_reads.find({ user: actor.id }).toArray(), messageScope(actor, ops)]);
  return unreadConversations(actor.id, ops, scope, marks);
}
async function messageUnread(actor, ops) {
  const rows = await unreadRows(actor, ops);
  return { count: rows.reduce((sum, row) => sum + row.count, 0),
    conversations: Object.fromEntries(rows.map((row) => [threadKey(row._id.channel, row._id.room), row.count])),
    directContacts: rows.filter((row) => row._id.channel === "direct").map((row) => [row._id.room, row.senderName || "Team member"]) };
}

async function context(request) {
  const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
  check(token?.sub, "Sign in to continue.", 401);
  const client = await clientPromise;
  const auth = client.db("decors_digital");
  const db = client.db("admin_system");
  const users = auth.collection("users");
  const id = token.sub;
  let profile;
  if (token.role === "admin") {
    if (id === "admin") {
      check(process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD && token.username === process.env.ADMIN_USERNAME);
      profile = { name: "Administrator", workspaceRole: "admin" };
    } else {
      check(/^[a-f0-9]{24}$/i.test(id));
      profile = await auth.collection("admins").findOne({ _id: new ObjectId(id), role: "admin", isActive: { $ne: false } });
      check(profile);
      profile.workspaceRole = "admin";
    }
  } else {
    profile = await users.findOne({ _id: id, workspaceAccount: true, isActive: true });
    check(profile && roles.includes(profile.workspaceRole) && profile.workspaceRole !== "admin");
  }
  const role = profile.workspaceRole;
  return { id, role, name: profile.name, access: workspacePermissions(role, profile), users, db, client, profile, sessionExpiry: Number(token.exp) * 1000 };
}

function collections(db) {
  return Object.fromEntries(["attendance", "requests", "clients", "projects", "tasks", "payroll", "messages", "settings", "leave_balances", "time_entries", "timers", "inbox", "bank_details", "announcements", "announcement_delivery", "policies", "kpi_targets", "ratings", "feedback", "meal_menus", "message_reads", "project_events"]
    .map((name) => [name, db.collection("ops_" + name)]));
}

const activeRecord = { deletedAt: { $exists: false } };
function projectScope(actor) {
  return { ...activeRecord, ...(actor.access.accounts ? {} : { $or: [{ manager: actor.id }, { members: actor.id }] }) };
}
function manageProjectScope(actor) {
  return { ...activeRecord, ...(actor.access.accounts ? {} : { manager: actor.id }) };
}

async function conversationFilter(actor, ops, channel, room) {
  if (channel === "team") return { channel: "team" };
  const roomId = field(room);
  if (channel === "direct") {
    check(roomId !== actor.id);
    return { participants: { $all: [actor.id, roomId] } };
  }
  if (channel === "task") {
    const task = await ops.tasks.findOne({ _id: roomId, ...activeRecord }, { projection: { project: 1 } });
    check(task && await ops.projects.findOne({ _id: task.project, ...projectScope(actor) }));
  } else if (channel === "project") {
    check(await ops.projects.findOne({ _id: roomId, ...projectScope(actor) }));
  } else if (channel === "client") {
    check(await ops.projects.findOne({ client: roomId, ...projectScope(actor) }));
  } else {
    throw new RequestError("Choose a valid chat channel.");
  }
  return { channel, room: roomId };
}

async function mentionCandidates(actor, ops, channel, room) {
  await conversationFilter(actor, ops, channel, room);
  const ids = new Set();
  if (channel === "direct") ids.add(room);
  else if (channel !== "team") {
    const task = channel === "task" ? await ops.tasks.findOne({ _id: room, ...activeRecord }) : null;
    const projects = await ops.projects.find({ ...activeRecord, ...(channel === "client" ? { client: room } : { _id: task?.project || room }) },
      { projection: { members: 1, manager: 1, managerName: 1 } }).toArray();
    for (const project of projects) for (const id of teamIds(project)) ids.add(id);
  }
  const people = await actor.users.find({ workspaceAccount: true, isActive: true, _id: channel === "team" ? { $ne: actor.id } : { $in: [...ids].filter((id) => id !== actor.id) } },
    { projection: { name: 1 } }).sort({ name: 1 }).toArray();
  // Administrator accounts live in a separate collection; expose only names and IDs.
  const adminIds = [...ids].filter((id) => /^[a-f0-9]{24}$/i.test(id) && id !== actor.id).map((id) => new ObjectId(id));
  const admins = channel === "team" || adminIds.length ? await actor.client.db("decors_digital").collection("admins").find(
    { role: "admin", isActive: { $ne: false }, ...(channel === "team" ? {} : { _id: { $in: adminIds } }) }, { projection: { name: 1, username: 1 } }).toArray() : [];
  const adminPeople = admins.map((person) => ({ _id: String(person._id), name: person.name || "Administrator" }));
  if ((channel === "team" || ids.has("admin")) && process.env.ADMIN_USERNAME) adminPeople.push({ _id: "admin", name: "Administrator" });
  const unique = new Map([...people, ...adminPeople].filter((person) => person._id !== actor.id).map((person) => [person._id, person]));
  return [...unique.values()];
}

async function mealView(actor, ops, day) {
  const today = dhakaDate(new Date());
  const start = weekStart(day);
  const menu = await ops.meal_menus.findOne({ _id: start }, { projection: { days: 1 } });
  const management = await mealManagementFeedback(actor.access, ops);
  return { today, start, days: menuDays(start).map((entry) => ({ ...entry, menu: menu?.days?.[entry.day] || "" })),
    submitted: feedbackSubmitted(actor.profile, "meal", today), ...(management ? { management } : {}) };
}
async function feedbackView(actor, ops) {
  const today = dhakaDate(new Date());
  const submitted = Object.fromEntries(feedbackCategories.map(({ id }) => [id, feedbackSubmitted(actor.profile, id, today)]));
  if (!actor.access.accounts) return { today, submitted };
  const monthly = feedbackCategories.filter(({ id }) => id !== "meal");
  const meals = await mealManagementFeedback(actor.access, ops);
  const rows = await ops.feedback.aggregate([
    { $match: { category: { $in: monthly.map(({ id }) => id) } } },
    { $group: { _id: { category: "$category", period: "$period" }, count: { $sum: 1 }, average: { $avg: "$score" } } },
    { $match: { count: { $gte: 3 } } }, { $sort: { "_id.period": -1 } }, { $limit: 180 },
  ]).toArray();
  const summary = Object.fromEntries(monthly.map(({ id }) => [id, rows.filter((row) => row._id.category === id).slice(0, 12).map((row) => ({ period: row._id.period, count: row.count, average: row.average }))]));
  summary.meal = meals.rows;
  // Keep old culture scores accessible, without reinterpreting prior meal/balance scores as new categories.
  const legacy = await ops.ratings.aggregate([
    { $group: { _id: "$month", count: { $sum: 1 }, average: { $avg: "$culture" }, meal: { $avg: "$meal" }, balance: { $avg: "$balance" } } },
    { $match: { count: { $gte: 3 } } }, { $sort: { _id: -1 } }, { $limit: 12 },
  ]).toArray();
  // Combine culture cohorts if both old and new forms were used in the same month.
  for (const row of legacy) {
    const current = summary.culture.find((entry) => entry.period === row._id);
    if (current) { current.average = (current.average * current.count + row.average * row.count) / (current.count + row.count); current.count += row.count; }
    else summary.culture.push({ period: row._id, count: row.count, average: row.average });
  }
  summary.culture.sort((a, b) => b.period.localeCompare(a.period));
  const comments = await ops.feedback.find({ $or: monthly.map(({ id }) => ({ category: id, period: { $in: rows.filter((row) => row._id.category === id).map((row) => row._id.period) } })), comment: { $ne: "" } },
    { projection: { _id: 0, category: 1, period: 1, comment: 1 } }).limit(300).toArray();
  comments.push(...meals.comments.map((entry) => ({ ...entry, category: "meal" })));
  const legacyComments = legacy.length ? await ops.ratings.find({ month: { $in: legacy.map((row) => row._id) }, comment: { $ne: "" } }, { projection: { _id: 0, month: 1, comment: 1 } }).limit(300).toArray() : [];
  return { today, submitted, summary, comments, legacy, legacyComments };
}

async function conversationHistory(actor, ops, query) {
  const channel = query.get("channel");
  const room = channel === "team" ? "" : query.get("room");
  const filter = await conversationFilter(actor, ops, channel, room);
  const rows = await conversationPage(ops, filter, actor.id, channel, room, query.get("important") === "1");
  return rows.map((row) => messageView(row, actor.id));
}

async function attendanceHistory(actor, employee) {
  check(!employee || employee === actor.id || actor.access.people);
  const user = employee || actor.id;
  const today = dhakaDate(new Date());
  const first = new Date(Date.parse(today) - 182 * 86400000).toISOString().slice(0, 10);
  const ops = collections(actor.db);
  const [attendance, leave] = await Promise.all([
    ops.attendance.find({ user, day: { $gte: first, $lte: today } }).sort({ day: -1 }).toArray(),
    ops.requests.find({ user, type: "Leave", status: "Approved", start: { $lte: today }, end: { $gte: first } }).toArray(),
  ]);
  return { attendance, leave };
}

async function snapshot(actor, request) {
  const { id, users, access } = actor;
  const ops = collections(actor.db);
  const projects = await ops.projects.find(projectScope(actor)).sort({ createdAt: -1 }).limit(100).toArray();
  const focus = new URL(request.url).searchParams;
  const focusTask = focus.get("focusTask") ? await ops.tasks.findOne({ _id: field(focus.get("focusTask")), ...activeRecord }) : null;
  const focusProjectId = focusTask?.project || focus.get("focusProject");
  if (focusProjectId && !projects.some((p) => p._id === focusProjectId)) {
    const item = await ops.projects.findOne({ _id: field(focusProjectId), ...projectScope(actor) });
    if (item) projects.unshift(item);
  }
  const recent = (collection, query, limit = 100, options) => collection.find(query, options).sort({ createdAt: -1, _id: -1 }).limit(limit).toArray();
  const projectIds = projects.map((project) => project._id);
  const [attendance, requests, clients, tasks, people, payroll, messages, settings, timeEntries, timer, pendingTime, balances, taskTotals, activeSessions, officePolicy] = await Promise.all([
    recent(ops.attendance, { user: id }, 200),
    recent(ops.requests, { type: { $ne: "Requisition" }, ...(!access.people ? { user: id } : {}) }),
    recent(ops.clients, access.projects ? { $or: [...(access.accounts ? [{}] : [{ owner: id }]), { _id: { $in: projects.map((p) => p.client) } }] } : { _id: { $in: projects.map((p) => p.client) } }),
    recent(ops.tasks, { ...activeRecord, project: { $in: projects.map((p) => p._id) } }, 500),
    users.find({ workspaceAccount: true, ...(!access.people ? { isActive: true } : !access.accounts ? { $or: [{ isActive: true }, { registrationStatus: "pending" }] } : {}) },
      { projection: { name: 1, designation: 1, isActive: 1, ...(access.people ? { workspaceRole: 1, email: 1, username: 1, department: 1, departments: 1, additionalDesignation: 1, joined: 1, employeeId: 1, joiningDesignation: 1, ...(access.accounts ? { detailReview: 1, mealManager: 1, projectTools: 1, taskTools: 1, teamReport: 1 } : {}), emailVerifiedAt: 1, registrationStatus: 1, phone: 1, address: 1, emergencyContact: 1 } : {}) } })
      .sort({ name: 1 }).limit(200).toArray(),
    recent(ops.payroll, access.payroll ? {} : { user: id, status: { $in: ["Approved", "Paid"] } }, 100, { projection: { invoicePdf: 0, privateInvoicePdf: 0, invoiceBankSnapshot: 0 } }),
    recent(ops.messages, { participants: id }, 150, { projection: { sender: 1, senderName: 1, participants: 1 } }),
    ops.settings.findOne({ _id: "attendance" }),
    recent(ops.time_entries, access.accounts ? {} : { user: id }, 500),
    ops.timers.findOne({ _id: id }),
    access.accounts ? ops.time_entries.countDocuments({ status: "Pending" }) : 0,
    ops.leave_balances.find({ year: dhakaDate(new Date()).slice(0, 4), ...(access.people ? {} : { user: id }) }).sort({ user: 1 }).toArray(),
    ops.time_entries.aggregate(taskTimePipeline(projectIds, id)).toArray(),
    ops.timers.find({ project: { $in: projectIds }, _id: { $ne: id } },
      { projection: { _id: 0, task: 1, startedAt: 1 } }).toArray(),
    ops.settings.findOne({ _id: "office-network" }),
  ]);
  // A timer can outlive the recent-project window. Only fetch its owner's
  // saved sessions when the active task isn't covered by the normal totals.
  if (timer && !projectIds.includes(timer.project)) {
    const [personal] = await ops.time_entries.aggregate(taskTimePipeline([timer.project], id, timer.task)).toArray();
    timer.savedMs = personal?.personalMs || 0;
  }
  if (focusProjectId && projectIds.includes(focusProjectId)) {
    const selectedTasks = await recent(ops.tasks, { ...activeRecord, project: focusProjectId }, 500);
    const included = new Set(tasks.map((task) => task._id));
    tasks.push(...selectedTasks.filter((task) => !included.has(task._id)));
  }
  if (focusTask && projectIds.includes(focusTask.project) && !tasks.some((t) => t._id === focusTask._id)) tasks.unshift(focusTask);
  const bankIds = access.payroll ? [...new Set([id, ...people.map((person) => person._id), ...payroll.map((item) => item.user)])] : [id];
  const bankProfiles = await ops.bank_details.find({ _id: { $in: bankIds } }, {
    projection: { bankName: 1, lastFour: 1, updatedAt: 1 },
  }).toArray();
  const ownBankRecord = await ops.bank_details.findOne({ _id: id });
  const ownBankDetails = ownBankRecord?.privateDetails
    ? JSON.parse(unseal(ownBankRecord.privateDetails, "bank:" + id).toString("utf8")) : null;
  const currentIp = requestIp(request);
  return { me: { id, employeeId: actor.profile.workspaceAccount ? employeeId(actor.profile) : undefined, detailReview: actor.profile.detailReview, name: actor.name, username: actor.profile.username, role: actor.role, email: actor.profile.email, designation: actor.profile.designation, department: actor.profile.department, departments: actor.profile.departments, additionalDesignation: actor.profile.additionalDesignation, joined: actor.profile.joined, phone: actor.profile.phone, address: actor.profile.address, emergencyContact: actor.profile.emergencyContact }, access, today: dhakaDate(new Date()),
    attendance, requests, clients, projects, tasks, people: people.map((person) => access.people ? { ...person, employeeId: employeeId(person) } : person), payroll, messages, settings, balances, timeEntries, timer, pendingTime, taskTotals, activeSessions, bankProfiles, ownBankDetails,
    officeNetwork: { enabled: Boolean(officePolicy?.enabled), allowed: canClock(officePolicy, currentIp), ...(access.accounts
      ? { ips: officePolicy?.ips || [], currentIp } : {}) } };
}

async function mutate(request, actor) {
  check(request.headers.get("sec-fetch-site") !== "cross-site");
  check(request.headers.get("content-type")?.startsWith("application/json"), "Send JSON.", 415);
  const raw = await request.text();
  check(raw.length <= 1450000, "Request is too large.", 413);
  let input;
  try { input = JSON.parse(raw); } catch { throw new RequestError("Invalid JSON."); }
  check(input && typeof input === "object", "Invalid input.", 400);

  const { users, access, id } = actor;
  const ops = collections(actor.db);
  const now = new Date();
  const today = dhakaDate(now);
  const record = { createdAt: now, createdBy: id };
  const key = () => field(input.id);
  const activeUser = async (user, session) => {
    const found = await users.findOne({ _id: field(user), workspaceAccount: true, isActive: true },
      { session, projection: { name: 1, email: 1, emailVerifiedAt: 1, designation: 1, joined: 1, employeeId: 1 } });
    check(found, "Choose an active employee.", 400);
    return found;
  };
  const update = async (collection, filter, changes) => {
    const result = await collection.updateOne(filter, { $set: { ...changes, updatedAt: now, updatedBy: id } });
    check(result.matchedCount, "The record changed or is no longer available.", 409);
  };

  if (!["message", "staffDetails", "savePolicy"].includes(input.action)) check(raw.length <= 12000, "Request is too large.", 413);
  const planning = () => {
    const start = input.start ? date(input.start) : "";
    const deadline = date(input.deadline);
    check(!start || start <= deadline, "Start date must be on or before the due date.", 400);
    return { start, deadline };
  };
  const findProject = (project) => ops.projects.findOne({ _id: field(project), ...projectScope(actor) });
  const findTask = async (taskId) => {
    const task = await ops.tasks.findOne({ _id: field(taskId), ...activeRecord });
    check(task && await findProject(task.project));
    return task;
  };

  if (["checkIn", "checkOut"].includes(input.action)) {
    const policy = await ops.settings.findOne({ _id: "office-network" });
    check(canClock(policy, requestIp(request)), "Connect to the office network to check in or out. Turn off mobile data or VPN if needed.");
  }

  async function attendanceStatus(user, day, checkIn, session) {
    const wfh = await ops.requests.findOne({ user, type: "WFH", status: "Approved", start: { $lte: day }, end: { $gte: day } }, { session });
    const policy = await ops.settings.findOne({ _id: "attendance" }, { session });
    const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit" }).format(checkIn);
    const minutesOfDay = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
    return wfh ? "WFH" : policy && minutesOfDay(time) > minutesOfDay(policy.start) + policy.grace ? "Late" : "Present";
  }

  const administratorIds = async () => {
    const admins = await actor.client.db("decors_digital").collection("admins").find({ role: "admin", isActive: { $ne: false } }, { projection: { _id: 1 } }).toArray();
    return [...admins.map((person) => String(person._id)), ...(process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD ? ["admin"] : [])];
  };
  const hrIds = async () => [...await administratorIds(), ...(await users.find({ workspaceAccount: true, isActive: true, workspaceRole: "hr" }, { projection: { _id: 1 } }).toArray()).map((person) => person._id)];
  const pushTo = async (recipients, notificationId, kind = "workspace") => {
    try {
      const ids = [...new Set(recipients)].filter((person) => person && person !== id);
      if (!ids.length) return;
      const admins = await administratorIds();
      const active = await users.find({ workspaceAccount: true, isActive: true, _id: { $in: ids } }, { projection: { _id: 1 } }).toArray();
      const allowed = new Set([...admins, ...active.map((person) => person._id)]);
      await deliverWorkspacePush(actor.db, ids.filter((person) => allowed.has(person)), { id: notificationId, kind });
    } catch { /* A notification failure must never undo a saved message or HR action. */ }
  };
  const pushAdmins = async (notificationId, includeHR = false) => {
    try { await pushTo(await (includeHR ? hrIds() : administratorIds()), notificationId); } catch {}
  };

  const invoiceBytes = (payroll) => payroll.privateInvoicePdf
    ? unseal(payroll.privateInvoicePdf, "invoice:" + payroll._id)
    : payroll.invoicePdf ? Buffer.from(payroll.invoicePdf.value()) : payslip(payroll);

  switch (input.action) {
    case "staffPdf":
    case "staffDetails":
    case "kpiTarget":
    case "savePolicy":
      return await staffAction(actor, ops, input, today, now);
    case "subscribePush": {
      check(await subscribeWorkspacePush(actor, input.subscription), "Unsupported or invalid browser push subscription.", 400);
      break;
    }
    case "unsubscribePush": {
      await unsubscribeWorkspacePush(actor, input.endpoint);
      break;
    }
    case "testPush": {
      const result = await deliverWorkspacePush(actor.db, [id], { id: "test", kind: "test" }, { endpoint: field(input.endpoint, 4096) });
      check(result.accepted > 0, "The browser push service did not accept the test. Re-enable desktop alerts and try again.", 502);
      return Response.json(result);
    }
    case "updateUsername": {
      check(actor.profile.workspaceAccount === true);
      const username = normalizeUsername(input.username);
      check(username, usernameHelp, 400);
      check(await usernameAvailable(actor.client.db("decors_digital"), username, id), "That username is already taken. Choose another.", 409);
      const saved = await users.updateOne({ _id: id, workspaceAccount: true, isActive: true, "detailReview.username.status": "Approved", "detailReview.username.applied": { $ne: true } },
        { $set: { username, workspaceUsernameKey: username, updatedAt: now, updatedBy: id }, $unset: { "detailReview.username": "" } });
      check(saved.matchedCount, "Request administrator approval before changing your username.");
      break;
    }
    case "rateTask":
      await rateTask(actor, ops, projectScope(actor), input, today);
      break;
    case "setDesignation": {
      check(access.people && key() !== id);
      const person = await users.findOne({ _id: key(), workspaceAccount: true, isActive: true });
      check(person, "Choose an active employee.", 400);
      const record = assignments({ ...input, department: input.department || person.department,
        extraDepartments: input.extraDepartments ?? person.departments ?? [] }, person);
      check(record, "Select a valid department and employee role. A second role must be different.", 400);
      await update(users, { _id: key(), workspaceAccount: true, isActive: true,
        "detailReview.profile.status": { $ne: "Pending" } }, record);
      break;
    }
    case "setEmployeeId": {
      check(access.accounts);
      const number = field(input.employeeId, 40);
      check(/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(number), "Use letters, numbers, and hyphens for the employee ID.", 400);
      const employee = await activeUser(input.user);
      await users.createIndex({ employeeId: 1 }, { unique: true, partialFilterExpression: { employeeId: { $type: "string" } } });
      await update(users, { _id: employee._id, workspaceAccount: true, isActive: true }, { employeeId: number.toUpperCase() });
      break;
    }
    case "saveMealMenu": {
      check(access.manageMeals, "Only administrators and designated meal managers can manage meals.");
      const start = date(input.start);
      check(start === weekStart(start), "Choose a Sunday to start the week.", 400);
      check(input.days && typeof input.days === "object" && !Array.isArray(input.days), "Enter a weekly menu.", 400);
      const days = Object.fromEntries(menuDays(start).map(({ day }) => {
        const menu = input.days[day];
        check(typeof menu === "string" && menu.length <= 800, "Keep each daily menu within 800 characters.", 400);
        return [day, menu.trim()];
      }));
      await ops.meal_menus.updateOne({ _id: start }, { $set: { days, updatedAt: now, updatedBy: id } }, { upsert: true });
      break;
    }
    case "rateFeedback": {
      check(actor.profile.workspaceAccount === true && actor.profile.isActive === true);
      const category = input.category;
      check(feedbackCategories.some((entry) => entry.id === category), "Select a valid feedback category.", 400);
      const score = Number(input.score);
      check(validScore(score), "Choose a star rating from 1 to 5.", 400);
      const comment = typeof input.comment === "string" ? input.comment.trim() : "";
      check(comment.length <= 1000, "Keep feedback within 1,000 characters.", 400);
      check(category !== "meal" || isMealDay(today), "Meal feedback is available Sunday through Thursday.", 400);
      const period = feedbackPeriod(category, today);
      check(!feedbackSubmitted(actor.profile, category, today), "You already submitted feedback for this period.", 409);
      const path = "feedbackPeriods." + category;
      const session = actor.client.startSession();
      try {
        await session.withTransaction(async () => {
          const marked = await users.updateOne({ _id: id, workspaceAccount: true, isActive: true, [path]: { $ne: period },
            ...(category === "culture" ? { lastRatingMonth: { $ne: period } } : {}) }, { $set: { [path]: period } }, { session });
          check(marked.matchedCount, "You already submitted feedback for this period.", 409);
          await ops.feedback.insertOne({ _id: randomUUID(), category, period, score, comment }, { session });
        });
      } finally { await session.endSession(); }
      break;
    }
    case "publishAnnouncement": {
      check(access.accounts);
      const title = field(input.title, 140);
      const body = field(input.body, 5000);
      const audience = noticeAudience(input);
      check(audience, "Select one or more employees or choose everyone.", 400);
      const team = await users.find({ workspaceAccount: true, isActive: true,
        ...(audience.length ? { _id: { $in: audience } } : {}) }, { projection: { email: 1 } }).toArray();
      const recipients = team.filter((person) => typeof person.email === "string" && person.email.trim());
      check(!audience.length || recipients.length === audience.length, "Choose active employees with a work email address.", 400);
      const announcement = randomUUID();
      const session = actor.client.startSession();
      try {
        await session.withTransaction(async () => {
          await ops.announcements.insertOne({ _id: announcement, title, body, ...(audience.length ? { audience } : {}), ...record }, { session });
          if (recipients.length) await ops.announcement_delivery.insertMany(recipients.map(({ _id, email }) =>
            ({ _id: announcement + ":" + _id, announcement, email, status: "Pending" })), { session });
        });
      } finally {
        await session.endSession();
      }
      try {
        await pushTo(audience.length ? audience : [...team.map((person) => person._id), ...await administratorIds()], "announcement:" + announcement);
      } catch {}
      return Response.json({ announcement, remaining: recipients.length });
    }
    case "deliverAnnouncement": {
      check(access.accounts);
      check(workspaceMailConfigured(), "Announcement email is not configured.", 503);
      const item = await ops.announcements.findOne({ _id: key(), ...noticeScope(actor) });
      check(item, "Announcement unavailable.", 404);
      const mail = announcementMail(item.title, item.body);
      const batch = await ops.announcement_delivery.find({ announcement: item._id, status: "Pending" }).limit(5).toArray();
      await Promise.all(batch.map(async (recipient) => {
        const claimed = await ops.announcement_delivery.updateOne({ _id: recipient._id, status: "Pending" }, { $set: { status: "Sending" } });
        if (!claimed.modifiedCount) return;
        let status;
        try {
          const sent = await sendWorkspaceMail({ ...mail, to: recipient.email });
          status = sent.accepted?.length ? "Sent" : "Failed";
        } catch {
          status = "Unconfirmed";
        }
        await ops.announcement_delivery.updateOne({ _id: recipient._id }, { $set: { status } });
      }));
      return Response.json({ remaining: await ops.announcement_delivery.countDocuments({ announcement: item._id, status: "Pending" }) });
    }
    case "attendanceReport": {
      const user = input.user || id;
      check(user === id || access.people);
      const month = typeof input.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(input.month) ? input.month : "";
      const start = date(month ? month + "-01" : input.start);
      const end = date(month ? new Date(Date.parse(start) + 32 * 86400000).toISOString().slice(0, 7) + "-01" : input.end);
      const last = month ? new Date(Date.parse(end) - 86400000).toISOString().slice(0, 10) : end;
      check(last >= start && Date.parse(last) - Date.parse(start) <= 366 * 86400000, "Choose a date range of up to one year.", 400);
      const person = user === id ? actor.profile : await activeUser(user);
      const entries = await ops.attendance.find({ user, day: { $gte: start, $lte: last } }).sort({ day: 1 }).toArray();
      const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
      return pdfDownload("attendance-" + start + "-to-" + last + ".pdf", reportPdf("Attendance report",
        (person.name || actor.name) + " | " + start + " to " + last + " | Asia/Dhaka",
        ["Date", "Check-in", "Check-out", "Hours", "Status"], entries.map((entry) => [entry.day, time.format(new Date(entry.checkIn)),
          entry.checkOut ? time.format(new Date(entry.checkOut)) : "-", entry.checkOut ? ((+new Date(entry.checkOut) - +new Date(entry.checkIn)) / 3600000).toFixed(2) : "-", entry.status])));
    }
    case "annualPayrollReport": {
      check(access.accounts);
      const year = field(input.year, 4);
      check(/^\d{4}$/.test(year), "Enter a four-digit year.", 400);
      const employee = input.user ? await users.findOne({ _id: field(input.user), workspaceAccount: true }, { projection: { name: 1 } }) : null;
      check(!input.user || employee, "Choose a valid employee.", 400);
      const entries = await ops.payroll.find({ ...(employee ? { user: employee._id } : {}),
        period: { $gte: year + "-01", $lte: year + "-12" }, status: { $in: ["Approved", "Paid"] } },
        { projection: { employee: 1, period: 1, basic: 1, additions: 1, deductions: 1, net: 1, status: 1 } }).sort({ employee: 1, period: 1 }).toArray();
      const cash = (amount) => (Number(amount || 0) / 100).toFixed(2);
      const totals = entries.reduce((sum, item) => sum.map((value, index) => value + (item[["basic", "additions", "deductions", "net"][index]] || 0)), [0, 0, 0, 0]);
      return pdfDownload("payroll-statement-" + year + ".pdf", reportPdf("Annual payroll statement",
        year + " | " + (employee?.name || "All employees") + " | Amounts in BDT",
        ["Employee", "Period", "Basic", "Additions", "Deductions", "Net pay", "Status"],
        [...entries.map((item) => [item.employee, item.period, cash(item.basic), cash(item.additions), cash(item.deductions), cash(item.net), item.status]), ["Total", "", ...totals.map(cash), ""]]));
    }
    case "updateProfile":
    case "requestDetailsReview": {
      const section = input.action === "updateProfile" ? "profile" : input.section;
      await requestChange(actor, { ...input, section }, now);
      await pushAdmins(reviewEventId(id, section, now));
      break;
    }
    case "decideDetailsReview": {
      await decideChange(actor, input, now);
      await pushTo([input.id], reviewEventId(input.id, input.section, now));
      break;
    }
    case "saveBankDetails": {
      check(actor.profile.workspaceAccount === true && actor.profile.isActive === true);
      const account = field(input.accountNumber, 40).replace(/[ -]/g, "");
      check(/^\d{6,30}$/.test(account), "Enter a bank account number with 6 to 30 digits.", 400);
      const bankName = field(input.bankName, 100);
      const details = { account, bankName, holder: field(input.holder, 100), branch: field(input.branch, 100),
        routing: typeof input.routing === "string" && input.routing.trim() ? field(input.routing, 20) : "" };
      check(!details.routing || /^\d{9}$/.test(details.routing), "Enter a 9-digit routing number or leave it blank.", 400);
      const session = actor.client.startSession();
      try {
        await session.withTransaction(async () => {
          const approval = await users.updateOne({ _id: id, workspaceAccount: true, isActive: true, "detailReview.bank.status": "Approved" },
            { $unset: { "detailReview.bank": "" } }, { session });
          check(approval.matchedCount, "Request administrator approval before saving banking details.");
          await ops.bank_details.updateOne({ _id: id }, { $set: {
            bankName, lastFour: account.slice(-4), privateDetails: seal(JSON.stringify(details), "bank:" + id), updatedAt: now,
          } }, { upsert: true, session });
        });
      } finally {
        await session.endSession();
      }
      break;
    }
    case "officeNetwork": {
      check(access.accounts);
      check(typeof input.enabled === "boolean" && (typeof input.ips === "string" || Array.isArray(input.ips)), "Enter valid office network settings.", 400);
      const addresses = [...new Set((Array.isArray(input.ips) ? input.ips : input.ips.split(/[\s,;]+/)).filter(Boolean).map(normalizeIp))];
      check(addresses.length <= 10 && addresses.every(Boolean), "Enter up to 10 individual IPv4 or IPv6 addresses.", 400);
      check(!input.enabled || addresses.length, "Add an office public IP before enabling the restriction.", 400);
      check(!input.enabled || requestIp(request), "This deployment could not verify your connection IP. Turn off VPN or Private Relay and try again.", 400);
      await ops.settings.updateOne({ _id: "office-network" }, {
        $set: { enabled: input.enabled, ips: addresses, updatedAt: now, updatedBy: id },
      }, { upsert: true });
      break;
    }
    case "markMessagesRead": {
      if (input.target === "all") {
        const rows = await unreadRows(actor, ops);
        if (rows.length) await ops.message_reads.bulkWrite(rows.map((row) => readMark(id, row._id.channel, row._id.room, row.through)));
      } else {
        const thread = splitThread(input.target);
        check(thread, "Choose a conversation.", 400);
        const filter = await conversationFilter(actor, ops, thread.channel, thread.room);
        const latest = await ops.messages.findOne(filter, { sort: { createdAt: -1 }, projection: { createdAt: 1 } });
        if (latest?.createdAt) {
          const mark = readMark(id, thread.channel, thread.room, latest.createdAt).updateOne;
          await ops.message_reads.updateOne(mark.filter, mark.update, { upsert: true });
        }
      }
      break;
    }
    case "markInboxRead":
      await markInboxRead(actor, ops, field(input.target, 400));
      break;
    case "setOfficeOperator": // Older People panels use this action for meal delegation.
    case "setMealManager": {
      check(access.accounts, "Only an administrator can change meal management access.");
      const assignment = mealAssignment(input.enabled);
      check(assignment, "Choose whether to grant or revoke meal management access.", 400);
      await update(users, { _id: key(), ...assignment.filter }, assignment.changes);
      break;
    }
    case "setStaffAccess": {
      check(access.accounts);
      const changes = staffAccessChanges(input);
      check(changes, "Choose a valid permission.", 400);
      await update(users, { _id: key(), workspaceAccount: true, isActive: true, workspaceRole: { $in: roles.filter((role) => role !== "admin") } }, changes);
      break;
    }
    case "createAccount": {
      check(access.accounts);
      const email = field(input.email, 254).toLowerCase();
      check(/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email), "Enter a valid work email.", 400);
      const password = field(input.password, 72);
      check(password.length >= 12 && Buffer.byteLength(password) <= 72, "Use a password of 12 to 72 bytes.", 400);
      check(roles.includes(input.role) && input.role !== "admin", "Choose a workspace role.", 400);
      const assignment = assignments(input);
      check(assignment, "Select a department and employee role.", 400);
      const existing = await users.findOne({ $or: [{ username: email }, { email }] });
      const admin = await (await clientPromise).db("decors_digital").collection("admins").findOne({ $or: [{ username: email }, { email }] });
      check(!existing && !admin && email !== process.env.ADMIN_USERNAME, "That account already exists.", 409);
      await users.insertOne({
        _id: "ops:" + email, email, username: email, name: field(input.name),
        password: await bcrypt.hash(password, 12), workspaceRole: input.role, role: "user",
        ...assignment, joined: date(input.joined), joiningDesignation: assignment.designation,
        workspaceAccount: true, isActive: true, ...record,
      });
      break;
    }
    case "reviewRegistration": {
      check(access.people);
      check(["approved", "declined"].includes(input.decision), "Choose a registration decision.", 400);
      const approved = input.decision === "approved";
      check(!approved || input.verified === true, "Confirm employee identity and email ownership before approval.", 400);
      const pending = approved ? await users.findOne({ _id: key(), workspaceAccount: true, registrationStatus: "pending" },
        { projection: { designation: 1 } }) : null;
      await update(users, { _id: key(), workspaceAccount: true, workspaceRole: "employee", registrationStatus: "pending", isActive: false, ...(approved ? { emailVerifiedAt: { $type: "date" } } : {}) },
        { registrationStatus: input.decision, isActive: approved, ...(approved ? { approvedAt: now, joiningDesignation: pending?.designation || "" } : {}) });
      break;
    }
    case "setAccountActive":
      check(access.accounts);
      check(typeof input.active === "boolean", "Choose an account status.", 400);
      await update(users, { _id: key(), workspaceAccount: true, registrationStatus: { $nin: ["pending", "declined"] } }, { isActive: input.active });
      break;
    case "verifyEmail":
      check(access.accounts);
      await update(users, { _id: key(), workspaceAccount: true, isActive: true }, { emailVerifiedAt: now });
      break;
    case "attendancePolicy":
      check(access.accounts);
      check(typeof input.start === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.start), "Enter a valid start time.", 400);
      check(/^\d{1,3}$/.test(input.grace) && Number(input.grace) <= 180, "Enter a grace period between 0 and 180 minutes.", 400);
      const workingDays = (Array.isArray(input.workingDays) ? input.workingDays : [input.workingDays]).map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
      const targetHours = Number(input.targetHours || 7);
      check(targetHours >= 1 && targetHours <= 24, "Choose a workday target between 1 and 24 hours.", 400);
      await ops.settings.updateOne({ _id: "attendance" }, { $set: { start: input.start, grace: Number(input.grace), workingDays, targetHours, updatedAt: now, updatedBy: id } }, { upsert: true });
      break;
    case "addAttendance":
    case "editAttendance":
    case "deleteAttendance": {
      check(access.accounts);
      const day = date(input.day);
      check(day >= firstAttendanceCorrectionDay(today) && day <= today, "Choose a date within the last eight calendar days, including today.", 400);
      const user = input.user === id ? id : (await activeUser(input.user))._id;
      const filter = { _id: day + ":" + user, user, day };
      if (input.action !== "addAttendance") {
        const current = await ops.attendance.findOne(filter);
        check(current && String(current.updatedAt?.toISOString() || current.createdAt?.toISOString() || "") === input.version,
          "This attendance record changed. Refresh the page and try again.", 409);
        filter.updatedAt = current.updatedAt ?? { $exists: false };
        filter.checkIn = current.checkIn;
        filter.checkOut = current.checkOut ?? null;
      }
      if (input.action === "deleteAttendance") {
        const result = await ops.attendance.deleteOne(filter);
        check(result.deletedCount, "This attendance record changed. Refresh the page and try again.", 409);
        break;
      }
      const { checkIn, checkOut } = manualAttendanceTimes(day, input.checkIn, input.checkOut, now);
      const status = await attendanceStatus(user, day, checkIn);
      const changes = { checkIn, checkOut, status, source: "manual" };
      if (input.action === "addAttendance") await ops.attendance.insertOne({ _id: filter._id, user, day, ...changes, ...record });
      else await update(ops.attendance, filter, changes);
      break;
    }
    case "checkIn": {
      const status = await attendanceStatus(id, today, now);
      await ops.attendance.insertOne({ _id: today + ":" + id, user: id, day: today, checkIn: now, checkOut: null, status, ...record });
      await pushAdmins("in:" + today + ":" + id, true);
      break;
    }
    case "checkOut":
      await update(ops.attendance, { _id: today + ":" + id, checkOut: null }, { checkOut: now });
      break;
    case "leaveEntitlement": {
      check(access.people);
      const employee = await activeUser(input.user);
      const year = today.slice(0, 4);
      const units = money(input.days);
      check(units <= 36600 && units % 50 === 0, "Enter up to 366 days in half-day increments.", 400);
      await ops.leave_balances.updateOne({ _id: year + ":" + employee._id, used: { $not: { $gt: units } } },
        { $set: { user: employee._id, year, entitlement: units, updatedAt: now, updatedBy: id },
          $setOnInsert: { used: 0, ...record } }, { upsert: true });
      break;
    }
    case "request": {
      check(requestTypes.includes(input.type), "Choose a request type.", 400);
      let dates = {};
      if (input.type === "Attendance correction") {
        const start = correctionDay({}, date(input.start), today);
        const pending = await ops.requests.findOne({ user: id, type: input.type, status: "Pending", start });
        check(!pending, "A pending attendance correction already exists for this date.", 409);
        dates = { start, end: start };
      } else if (datedRequestTypes.includes(input.type)) {
        const start = date(input.start);
        const end = input.end ? date(input.end) : start;
        check(end >= start, "End date must be on or after the start date.", 400);
        if (input.type === "Leave") check(start.slice(0, 4) === end.slice(0, 4), "Submit separate leave requests for each year.", 400);
        const existing = await ops.requests.findOne({ user: id, type: input.type, status: { $in: ["Pending", "Approved"] }, start: { $lte: end }, end: { $gte: start } });
        check(!existing, "A request already covers these dates.", 409);
        dates = { start, end };
      }
      const requestId = randomUUID();
      await ops.requests.insertOne({ _id: requestId, user: id, type: input.type, ...dates, detail: field(input.detail, 2000), status: "Pending", ...record });
      await pushAdmins("req:" + requestId, true);
      break;
    }
    case "approveAttendanceCorrection": {
      check(access.accounts, "Only an administrator can manually correct attendance.");
      const requestId = key();
      let correctedUser;
      check(input.detail == null || (typeof input.detail === "string" && input.detail.length <= 1000), "Keep the review comment within 1,000 characters.", 400);
      const decision = input.detail?.trim() || "";
      const session = actor.client.startSession();
      try {
        await session.withTransaction(async () => {
          const item = await ops.requests.findOne(correctionRequestFilter(requestId, id), { session });
          check(item, "The attendance correction request is no longer available.", 409);
          await activeUser(item.user, session);
          const day = correctionDay(item, date(input.day), today);
          const times = manualAttendanceTimes(day, input.checkIn, input.checkOut, now);
          const status = await attendanceStatus(item.user, day, times.checkIn, session);
          await saveCorrection({ ops, item, reviewer: id, day, version: input.version, times, status, decision, now, session });
          correctedUser = item.user;
        });
      } finally { await session.endSession(); }
      if (correctedUser) await pushTo([correctedUser], "decision:" + requestId + ":Approved");
      break;
    }
    case "decideRequest": {
      check(access.people);
      check(["Approved", "Rejected"].includes(input.status), "Choose a decision.", 400);
      const filter = decisionFilter(key(), id);
      check(input.detail == null || (typeof input.detail === "string" && input.detail.length <= 1000),
        "Keep the review comment within 1,000 characters.", 400);
      const decision = input.detail?.trim() || "";
      const item = await ops.requests.findOne(filter);
      check(item, "The request is no longer available for review.", 409);
      if (item.type === "Attendance correction" && input.status === "Approved") {
        throw new RequestError("Approve attendance corrections by saving a manual check-in and check-out entry.", 400);
      }
      if (item.type !== "Leave" || input.status !== "Approved") {
        await update(ops.requests, filter, { status: input.status, decision });
        await pushTo([item.user], "decision:" + item._id + ":" + input.status);
        break;
      }
      const units = money(input.days);
      const maximum = ((Date.parse(item.end) - Date.parse(item.start)) / 86400000 + 1) * 100;
      check(units > 0 && units <= maximum && units % 50 === 0, "Enter chargeable leave in half-day increments within the date range.", 400);
      const session = actor.client.startSession();
      try {
        await session.withTransaction(async () => {
          const applied = await ops.requests.updateOne(filter,
            { $set: { status: "Approved", units, decision, updatedAt: now, updatedBy: id } }, { session });
          check(applied.modifiedCount, "This request was already reviewed.", 409);
          const balance = await ops.leave_balances.updateOne({
            _id: item.start.slice(0, 4) + ":" + item.user,
            $expr: { $gte: [{ $subtract: ["$entitlement", "$used"] }, units] },
          }, { $inc: { used: units } }, { session });
          check(balance.modifiedCount, "The employee has insufficient configured leave.", 409);
        });
      } finally {
        await session.endSession();
      }
      await pushTo([item.user], "decision:" + item._id + ":" + input.status);
      break;
    }
    case "client": {
      check(access.projects);
      const client = { _id: randomUUID(), name: field(input.name), owner: id, ...record };
      await ops.clients.insertOne(client);
      return Response.json({ ok: true, client: { _id: client._id, name: client.name } });
    }
    case "deleteProject":
    case "deleteTask": {
      const deletingProject = input.action === "deleteProject";
      const session = actor.client.startSession();
      try {
        await session.withTransaction(async () => {
          const task = deletingProject ? null : await ops.tasks.findOne({ _id: key(), ...activeRecord }, { session });
          check(deletingProject || task, "Task not found.", 404);
          const project = await ops.projects.findOne({ _id: deletingProject ? key() : task.project, ...manageProjectScope(actor) }, { session });
          check(project);
          // Serialize against team edits, task creation and starting a timer.
          await ops.projects.updateOne({ _id: project._id, ...activeRecord }, { $inc: { assignmentVersion: 1 } }, { session });
          const timer = await ops.timers.findOne(deletingProject ? { project: project._id } : { task: task._id }, { session });
          check(!timer, "Stop and save running task timers before deleting this " + (deletingProject ? "project." : "task."), 409);
          const deleted = { deletedAt: now, deletedBy: id, updatedAt: now, updatedBy: id };
          if (deletingProject) {
            await ops.projects.updateOne({ _id: project._id }, { $set: deleted }, { session });
            await ops.tasks.updateMany({ project: project._id, ...activeRecord }, { $set: deleted }, { session });
          } else await ops.tasks.updateOne({ _id: task._id, ...activeRecord }, { $set: deleted }, { session });
        });
      } finally { await session.endSession(); }
      break;
    }
    case "updateProject":
    case "project": {
      const editing = input.action === "updateProject";
      check(editing || access.projects);
      const memberList = Array.isArray(input.members) ? assignmentIds(input.members) : null;
      check(memberList !== null || (editing && input.members === undefined), "Select up to 50 active team members.", 400);
      const session = actor.client.startSession();
      let savedProjectId;
      try {
        await session.withTransaction(async () => {
          const old = editing ? await ops.projects.findOne({ _id: key(), ...manageProjectScope(actor) }, { session }) : null;
          check(!editing || old);
          const client = await ops.clients.findOne({ _id: old?.client || field(input.client) }, { session });
          // Editing cannot change the client. New projects may reuse an assigned
          // client without exposing that client's other projects or conversations.
          check(editing ? client : await canStartProjectFor(client, actor, (clientId) =>
            ops.projects.findOne({ ...projectScope(actor), client: clientId }, { session, projection: { _id: 1 } })),
            "Choose your own client or one from a project you belong to.");
          const members = memberList ?? old?.members ?? [];
          const manager = input.manager || old?.manager || id;
          if (!editing && access.managedTeam && actor.role !== "project-manager" && !access.accounts) {
            check(manager === id, "Create projects under your own name, then assign teammates.");
          }
          const managerProfile = manager === id ? actor.profile : manager !== old?.manager ? await activeUser(manager) : null;
          await Promise.all(members.filter((member) => !(member === id && access.accounts) && !old?.members?.includes(member)).map((member) => activeUser(member)));
          const changes = { name: field(input.name), client: client._id, manager, managerName: managerProfile?.name || old?.managerName || "Project manager", members, ...planning(),
            description: typeof input.description === "string" ? input.description.slice(0, 2000).trim() : "",
            state: ["Planned", "Active", "On hold", "Completed"].includes(input.state) ? input.state : "Active",
          };
          const projectId = old?._id || randomUUID();
          savedProjectId = projectId;
          if (old) {
            // Prevent removal of anyone still assigned to unfinished work.
            const open = await ops.tasks.find({ ...activeRecord, project: projectId, status: { $ne: "Completed" } }, { session }).toArray();
            const reassignDefault = manager !== old.manager && !teamIds(changes).includes(old.manager);
            check(open.every((task) => taskFitsTeam(reassignDefault && task.supervisor === old.manager ? { ...task, supervisor: manager } : task, changes)),
              "Reassign unfinished tasks and supervisors before removing team members.", 409);
            if (reassignDefault) await ops.tasks.updateMany({ ...activeRecord, project: projectId, status: { $ne: "Completed" }, supervisor: old.manager },
              { $set: { supervisor: manager, updatedAt: now, updatedBy: id } }, { session });
            await ops.projects.updateOne({ _id: projectId }, { $set: { ...changes, updatedAt: now, updatedBy: id } }, { session });
          } else {
            await ops.projects.insertOne({ _id: projectId, ...changes, ...record }, { session });
          }
          const recipients = teamIds(changes).filter((person) => !old || !teamIds(old).includes(person));
          if (recipients.length) await ops.project_events.insertMany(recipients.map((user) => ({
            _id: randomUUID(), user, project: projectId, title: old ? "Added to project" : "New project assigned",
            detail: changes.name, subject: "project:" + projectId, ...record,
          })), { session });
        });
      } finally { await session.endSession(); }
      return Response.json({ ok: true, project: savedProjectId });
    }
    case "updateTask":
    case "task": {
      const assignees = assignmentIds(input.assignees, input.assignee);
      check(assignees?.length, "Select at least one assignee.", 400);
      const session = actor.client.startSession();
      try {
        await session.withTransaction(async () => {
          const project = await ops.projects.findOne({ _id: field(input.project), ...projectScope(actor) }, { session });
          if (input.action === "task") {
            check(canCreateTask(project, actor), "You need task creation access and membership of this project.");
          } else {
            check(managesProject(project, actor), "Only the project manager or an administrator can edit tasks.");
          }
          check(assignees.every((person) => teamIds(project).includes(person)), "Assign tasks only to members of this project.", 400);
          await Promise.all(assignees.map(async (person) => {
            // Legacy administrator accounts are not stored in the employee collection.
            if ((person === id && access.accounts) || (person === project.manager && person === "admin")) return;
            await activeUser(person);
          }));
          check(["Low", "Normal", "High"].includes(input.priority), "Choose a task priority.", 400);
          const supervisor = input.supervisor || project.manager;
          if (supervisor !== project.manager) {
            await activeUser(supervisor);
            check(teamIds(project).includes(supervisor) && !assignees.includes(supervisor), "Choose a separate project team member as supervisor.", 400);
          }
          const estimate = input.estimate ? minutes(input.estimate) : null;
          check(!input.estimate || estimate, "Enter a positive time estimate in hours.", 400);
          const changes = { name: field(input.name), assignees, assignee: assignees[0], supervisor, estimate,
            detail: field(input.detail, 2000), priority: input.priority, ...planning() };
          // The project write serializes team changes against assignment changes.
          await ops.projects.updateOne({ _id: project._id }, { $inc: { assignmentVersion: 1 } }, { session });
          const old = input.action === "updateTask" ? await ops.tasks.findOne({ _id: key(), project: project._id, ...activeRecord }, { session }) : null;
          check(input.action !== "updateTask" || old);
          const taskId = old?._id || randomUUID();
          if (old) await ops.tasks.updateOne({ _id: taskId }, { $set: { ...changes, updatedAt: now, updatedBy: id } }, { session });
          else await ops.tasks.insertOne({ _id: taskId, project: project._id, ...changes, status: "To Do", ...record }, { session });
          const recipients = assignees.filter((person) => !old || !assigneeIds(old).includes(person));
          if (recipients.length) await ops.project_events.insertMany(recipients.map((user) => ({
            _id: randomUUID(), user, project: project._id, title: "Task assigned", detail: changes.name,
            subject: "task:" + taskId, ...record,
          })), { session });
        });
      } finally { await session.endSession(); }
      break;
    }
    case "moveTask": {
      let event;
      const session = actor.client.startSession();
      try {
        await session.withTransaction(async () => {
          const task = await ops.tasks.findOne({ _id: key(), ...activeRecord }, { session });
          check(task);
          const project = await ops.projects.findOne({ _id: task.project, ...projectScope(actor) }, { session });
          check(project);
          check(taskTransition(task.status, input.status, taskReviewer(task, project, actor), assigneeIds(task).includes(id)));
          if (input.status === "Completed") {
            // Starting a timer writes this same document, so a racing start must
            // retry and see Completed, or its new session is included below.
            await ops.projects.updateOne({ _id: project._id, ...activeRecord }, { $inc: { assignmentVersion: 1 } }, { session });
            await closeTaskTimers(ops, task, record, session);
          }
          const changes = { status: input.status, updatedAt: now, updatedBy: id, ...deliveryUpdate(task, input.status, today) };
          const revision = input.status === "Changes Requested" ? { note: field(input.reason, 2000), by: id, byName: actor.name, date: now } : null;
          const result = await ops.tasks.updateOne({ _id: task._id, status: task.status }, {
            $set: changes,
            ...(revision ? { $push: { revisions: { $each: [revision], $slice: -30 } } } : {}),
          }, { session });
          check(result.matchedCount, "The task status changed. Try again.", 409);
          event = { _id: randomUUID(), ...taskStatusEvent(task, project, input.status, actor, revision), ...record };
          await ops.project_events.insertOne(event, { session });
        });
      } finally { await session.endSession(); }
      if (event) {
        try { await pushTo([...event.recipients, ...await administratorIds()], "project-event:" + event._id); } catch {}
      }
      break;
    }
    case "startTimer": {
      const session = actor.client.startSession();
      try {
        await session.withTransaction(async () => {
          const task = await ops.tasks.findOne({ _id: field(input.task), ...activeRecord }, { session });
          check(task && await ops.projects.findOne({ _id: task.project, ...projectScope(actor) }, { session }));
          const reason = timerBlockReason(task, actor);
          check(!reason, reason, task.status === "Completed" ? 400 : 403);
          await ops.projects.updateOne({ _id: task.project, ...activeRecord }, { $inc: { assignmentVersion: 1 } }, { session });
          await ops.timers.insertOne({ _id: id, task: task._id, project: task.project, title: task.name, startedAt: now }, { session });
        });
      } finally { await session.endSession(); }
      break;
    }
    case "stopTimer": {
      const session = actor.client.startSession();
      try {
        await session.withTransaction(async () => {
          const timer = await ops.timers.findOne({ _id: id }, { session });
          check(timer && (!input.startedAt || input.startedAt === timer.startedAt.toISOString()),
            "The running timer changed. Refresh your workspace and try again.", 409);
          const duration = Math.max(1, Math.round((+now - +timer.startedAt) / 60000));
          check(duration <= 1440, "This timer exceeds 24 hours. Discard it and submit a manual entry for review.", 400);
          await ops.time_entries.insertOne({ _id: id + ":" + +timer.startedAt, user: id, task: timer.task, project: timer.project, title: timer.title,
            day: dhakaDate(timer.startedAt), duration, startedAt: timer.startedAt, stoppedAt: now, status: "Tracked", ...record }, { session });
          await ops.timers.deleteOne({ _id: id }, { session });
        });
      } finally {
        await session.endSession();
      }
      break;
    }
    case "discardTimer": {
      const result = await ops.timers.deleteOne({ _id: id, ...(input.startedAt ? { startedAt: new Date(field(input.startedAt)) } : {}) });
      check(result.deletedCount, "The running timer changed. Refresh your workspace and try again.", 409);
      break;
    }
    case "manualTime": {
      const task = await findTask(input.task);
      check(assigneeIds(task).includes(id) || access.accounts);
      const day = date(input.day);
      const duration = minutes(input.hours);
      check(day <= today && duration && duration <= 1440, "Enter a past or current date and up to 24 hours.", 400);
      const detail = field(input.detail, 1000);
      const entryId = randomUUID();
      await ops.time_entries.insertOne({ _id: entryId, user: id, task: task._id, project: task.project, title: task.name,
        day, duration, detail, status: "Pending", ...record });
      await pushAdmins("time:" + entryId);
      if (process.env.OPS_REVIEW_EMAIL) {
        try {
          await sendWorkspaceMail({ to: process.env.OPS_REVIEW_EMAIL, subject: "Manual time entry awaiting review",
            text: "An employee submitted a manual time entry. Open the Time tab to review it. " + workspaceOrigin() + "/admin/" });
        } catch {
          console.error("Manual time review email could not be sent");
        }
      }
      break;
    }
    case "reviewTime":
      check(access.accounts);
      check(["Approved", "Rejected"].includes(input.status), "Choose a review decision.", 400);
      await update(ops.time_entries, { _id: key(), status: "Pending", user: { $ne: id } },
        { status: input.status, decision: field(input.detail, 1000), reviewedAt: now });
      break;
    case "payroll": {
      check(access.payroll);
      const employee = await activeUser(input.user);
      const period = field(input.period, 7);
      check(/^\d{4}-(0[1-9]|1[0-2])$/.test(period), "Choose a valid payroll period.", 400);
      const basic = money(input.basic);
      const additions = money(input.additions);
      const deductions = money(input.deductions);
      check(basic + additions >= deductions, "Deductions exceed gross pay.", 400);
      await ops.payroll.insertOne({ _id: period + ":" + employee._id, user: employee._id, employee: employee.name,
        designation: employee.designation, period, dueDate: input.dueDate ? date(input.dueDate) : null, basic, additions, deductions, net: basic + additions - deductions,
        reason: additions || deductions ? field(input.reason, 1000) : "", status: "Draft", ...record });
      break;
    }
    case "payrollStatus": {
      check(access.payroll);
      const payroll = await ops.payroll.findOne({ _id: key() });
      check(payroll && payrollTransition(payroll.status, input.status, access));
      const changes = { status: input.status, [input.status.toLowerCase() + "At"]: now };
      if (input.status === "Paid") changes.paymentReference = field(input.reference);
      await update(ops.payroll, { _id: payroll._id, status: payroll.status }, changes);
      break;
    }
    case "generatePayslip":
    case "deletePayslip": {
      check(access.payroll);
      const payroll = await ops.payroll.findOne({ _id: key(), status: { $in: ["Approved", "Paid"] } });
      check(payroll, "Approved payroll record not found.", 404);
      check(payroll.delivery !== "Sending", "Wait until email delivery finishes before changing this PDF.", 409);
      const revision = payroll.invoiceRevision ?? null;
      const filter = {
        _id: payroll._id, status: payroll.status, invoiceRevision: revision, delivery: { $ne: "Sending" },
      };
      let changes;
      if (input.action === "deletePayslip") {
        check(input.revision === revision, "This PDF changed. Reload payroll before deleting it.", 409);
        check((payroll.generatedAt || payroll.invoiceNumber || payroll.delivery === "Sent") && !payroll.invoiceDeletedAt, "There is no saved PDF to delete.", 409);
        changes = {
          $set: { invoiceDeletedAt: now, invoiceDeletedBy: id, invoiceRevision: randomUUID() },
          $unset: { privateInvoicePdf: "", invoicePdf: "", invoiceBank: "", invoiceBankSnapshot: "" },
        };
      } else {
        const invoiceNumber = payroll.invoiceNumber || "";
        const banking = await ops.bank_details.findOne({ _id: payroll.user });
        check(banking?.privateDetails, "This employee needs to save their banking details before you can generate their invoice.", 409);
        const bank = JSON.parse(unseal(banking.privateDetails, "bank:" + payroll.user).toString("utf8"));
        const privateInvoicePdf = seal(payslip({ ...payroll, invoiceNumber, bank, generatedAt: payroll.sentAt || now }), "invoice:" + payroll._id);
        const invoiceBank = { bankName: bank.bankName, lastFour: bank.account.slice(-4) };
        changes = {
          $set: { invoiceNumber, privateInvoicePdf, invoiceBank, invoiceBankSnapshot: seal(JSON.stringify(bank), "invoice-bank:" + payroll._id), invoiceTemplate: PAYSLIP_TEMPLATE, invoiceRevision: randomUUID(), generatedAt: now, generatedBy: id },
          $unset: { invoiceDeletedAt: "", invoiceDeletedBy: "", invoicePdf: "" },
        };
      }
      const updated = await ops.payroll.updateOne(filter, changes);
      check(updated.matchedCount, "The invoice changed. Reload payroll before trying again.", 409);
      break;
    }
    case "payslip": {
      const payroll = await ops.payroll.findOne({ _id: key(), status: { $in: ["Approved", "Paid"] },
        ...(access.payroll ? {} : { user: id }) });
      check(!payroll?.invoiceDeletedAt && (payroll?.generatedAt || payroll?.invoiceNumber || payroll?.delivery === "Sent"), "Generate the payslip invoice first.", 409);
      return new Response(invoiceBytes(payroll), { headers: {
        "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
        "Content-Disposition": 'attachment; filename="salary-invoice-' + payroll.period + '.pdf"',
      } });
    }
    case "emailPayslip": {
      check(access.people);
      check(workspaceMailConfigured(), "Payroll email is not configured.", 503);
      const payroll = await ops.payroll.findOne({ _id: key(), status: "Paid" });
      check(payroll, "Confirm payment before sending a salary email.", 409);
      const hrEmail = HR_MAILBOX;
      const noReply = process.env.PAYROLL_NO_REPLY_EMAIL || HR_MAILBOX;
      check([hrEmail, noReply].every((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || "")), "Configure the payroll HR and no-reply email addresses first.", 503);
      check((payroll?.generatedAt || payroll?.invoiceNumber) && !payroll.invoiceDeletedAt, "Generate the payslip invoice first.", 409);
      const employee = await activeUser(payroll.user);
      check(employee.emailVerifiedAt, "Verify the employee work email first.", 400);
      const claimed = await ops.payroll.updateOne(
        { _id: payroll._id, status: "Paid", invoiceRevision: payroll.invoiceRevision ?? null, invoiceDeletedAt: { $exists: false }, delivery: { $nin: ["Sending", "Sent", "Unconfirmed"] } },
        { $set: { delivery: "Sending", deliveryAttemptAt: now, deliveryBy: id }, $inc: { deliveryAttempts: 1 } },
      );
      check(claimed.matchedCount, "This payslip was already submitted for delivery.", 409);
      const employeeNumber = employeeId(employee);
      const invoiceNumber = salaryInvoiceNumber(today, employeeNumber);
      let privateInvoicePdf;
      try {
        const bank = payroll.invoiceBankSnapshot
          ? JSON.parse(unseal(payroll.invoiceBankSnapshot, "invoice-bank:" + payroll._id).toString("utf8"))
          : JSON.parse(unseal((await ops.bank_details.findOne({ _id: payroll.user })).privateDetails, "bank:" + payroll.user).toString("utf8"));
        const pdf = payslip({ ...payroll, bank, employeeId: employeeNumber, invoiceNumber, generatedAt: now });
        privateInvoicePdf = seal(pdf, "invoice:" + payroll._id);
        const delivery = await sendWorkspaceMail({ to: employee.email,
          ...salaryPaidMail(employee.name, payroll.period, hrEmail, noReply),
          attachments: [{ filename: "salary-invoice-" + invoiceNumber + ".pdf", content: pdf }],
        });
        if (!delivery.accepted?.length) throw Object.assign(new Error("Recipient not accepted"), { code: "EENVELOPE" });
      } catch (error) {
        const delivery = ["EAUTH", "EENVELOPE"].includes(error.code) || !privateInvoicePdf ? "Failed" : "Unconfirmed";
        await ops.payroll.updateOne({ _id: payroll._id, delivery: "Sending" }, { $set: { delivery } });
        throw new RequestError("Email delivery could not be confirmed. Review the delivery status before retrying.", 502);
      }
      await ops.payroll.updateOne({ _id: payroll._id, delivery: "Sending" },
        { $set: { delivery: "Sent", sentAt: now, invoiceNumber, privateInvoicePdf, invoiceTemplate: PAYSLIP_TEMPLATE, invoiceRevision: randomUUID() }, $unset: { invoicePdf: "" } });
      await pushTo([payroll.user], "salary-email:" + payroll._id);
      break;
    }
    case "downloadAttachment": {
      const message = await ops.messages.findOne({ _id: key() });
      check(message?.attachment, "Attachment unavailable.", 404);
      if (message.channel) await conversationFilter(actor, ops, message.channel, message.room);
      else check(message.participants?.includes(id));
      const bytes = Buffer.from(message.attachment.data, "base64");
      const type = input.preview === true ? attachmentPreviewType(message.attachment.name, bytes) : "application/octet-stream";
      check(type, "This attachment cannot be previewed safely. You can still download it.", 415);
      return new Response(bytes, { headers: {
        "Content-Type": type, "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "attachment; filename=" + encodeURIComponent(message.attachment.name),
        "Cache-Control": "private, no-store",
      } });
    }
    case "setMessageImportance": {
      const filter = await conversationFilter(actor, ops, field(input.channel), input.room);
      check(typeof input.important === "boolean", "Choose a valid importance setting.", 400);
      check(await setMessageImportance(ops.messages, filter, id, key(), input.important), "Only your own messages in this conversation can be changed.", 404);
      break;
    }
    case "reactMessage": {
      const filter = await conversationFilter(actor, ops, field(input.channel), input.room);
      const change = reactionUpdate(id, input.reaction);
      check(change, "Choose a valid reaction.", 400);
      // Keep room authorization in the write, including both DM participants.
      const result = await ops.messages.updateOne({ _id: key(), ...filter }, change);
      check(result.matchedCount, "Message unavailable.", 404);
      break;
    }
    case "message": {
      check(input.channel !== "direct", "Choose a direct-message recipient.", 400);
      const room = input.channel ? await conversationFilter(actor, ops, input.channel, input.room) : null;
      let attachment;
      if (input.attachment) {
        const name = field(input.attachment.name, 120);
        const encoded = field(input.attachment.data, 1398104);
        check(/^[A-Za-z0-9 ._()-]+\.(pdf|png|jpe?g|webp|txt|csv)$/i.test(name) &&
          /^[A-Za-z0-9+/]+={0,2}$/.test(encoded) && Buffer.from(encoded, "base64").length <= 1048576,
          "Attach a PDF, image, TXT, or CSV file up to 1 MB.", 400);
        attachment = { name, data: encoded };
      }
      check(input.important === undefined || typeof input.important === "boolean", "Choose a valid importance setting.", 400);
      const message = { _id: randomUUID(), sender: id, senderName: actor.name,
        ...(input.important === true ? { important: true } : {}),
        body: attachment && !input.body?.trim() ? "" : field(input.body, 4000), ...(attachment ? { attachment } : {}), ...record };
      if (room) {
        const mentions = message.body.includes("@") ? mentionRecipients(message.body, input.mentionIds, await mentionCandidates(actor, ops, input.channel, input.room), input.channel) : { all: false, recipients: [] };
        await ops.messages.insertOne({ ...message, ...room, mentions });
        try {
          const recipients = (await mentionCandidates(actor, ops, input.channel, input.room)).map((person) => person._id);
          await pushTo([...recipients, ...await administratorIds()], "message:" + message._id, "message");
        } catch {}
        break;
      }
      const recipientId = field(input.recipient);
      const prior = await ops.messages.findOne({ participants: { $all: [id, recipientId] }, sender: recipientId });
      const recipient = prior && !recipientId.startsWith("ops:")
        ? { _id: recipientId, name: prior.senderName }
        : await activeUser(recipientId);
      check(recipient._id !== id, "Choose another team member.", 400);
      const mentions = mentionRecipients(message.body, input.mentionIds, [recipient], "direct");
      await ops.messages.insertOne({ ...message, participants: [id, recipient._id], recipientName: recipient.name, mentions });
      await pushTo([recipient._id], "dm:" + message._id, "direct");
      break;
    }
    default:
      throw new RequestError("Unknown action.");
  }
}

async function handle(request, write) {
  try {
    const actor = await context(request);
    if (write) {
      if (new URL(request.url).searchParams.has("submitWork")) {
        throw new KpiError("Rate the assigned task directly instead of uploading work.", 410);
      }
      const response = await mutate(request, actor);
      if (response) return response;
      return Response.json({ ok: true });
    }
    const query = new URL(request.url).searchParams;
    const ops = collections(actor.db);
    let result;
    if (query.has("kpiFile")) return await getWorkFile(actor, ops, projectScope(actor), query, request.headers.get("range"));
    if (["policies", "staffRecord", "leaders", "teamStatus"].some((name) => query.has(name))) {
      result = await staffRead(actor, ops, query, dhakaDate(new Date()));
    } else if (query.has("requisitions")) {
      const status = query.get("requisitions"), page = Number(query.get("page") || 0);
      check(!status || requisitionStatuses.includes(status), "Choose a valid requisition status.", 400);
      check(Number.isInteger(page) && page >= 0 && page <= 100000, "Choose a valid page.", 400);
      result = await listRequisitions(actor, ops.requests, status, page);
    } else if (query.has("taskRatings")) result = await taskRatings(actor, ops, projectScope(actor), query.get("taskRatings"), dhakaDate(new Date()));
    else if (query.has("kpis")) result = await kpiView(actor, ops, projectScope(actor), query, dhakaDate(new Date()));
    else if (query.has("pushKey")) result = { publicKey: (await pushKeys(actor.db)).publicKey };
    else if (query.has("messagesUnread")) result = await messageUnread(actor, ops);
    else if (query.has("searchTasks")) {
      const pattern = taskSearchPattern(query.get("searchTasks"));
      const allowed = await ops.projects.find(projectScope(actor), { projection: { _id: 1, name: 1 } }).toArray();
      const names = new Map(allowed.map((project) => [project._id, project.name]));
      const rows = pattern ? await ops.tasks.find({ ...activeRecord, project: { $in: [...names.keys()] },
        $or: [{ name: { $regex: pattern, $options: "i" } }, { detail: { $regex: pattern, $options: "i" } }] },
        { projection: { name: 1, project: 1, status: 1, deadline: 1 } }).sort({ updatedAt: -1, createdAt: -1 }).limit(50).toArray() : [];
      result = rows.map((task) => ({ ...task, projectName: names.get(task.project) }));
    }
    else if (query.has("announcements")) {
      const notices = await ops.announcements.find(noticeScope(actor), { projection: { title: 1, body: 1, createdAt: 1, ...(actor.access.accounts ? { audience: 1 } : {}) } }).sort({ createdAt: -1 }).limit(50).toArray();
      const counts = actor.access.accounts ? await ops.announcement_delivery.aggregate([
        { $match: { announcement: { $in: notices.map((notice) => notice._id) } } },
        { $group: { _id: { notice: "$announcement", status: "$status" }, count: { $sum: 1 } } },
      ]).toArray() : [];
      result = notices.map((notice) => ({ ...notice, delivery: counts.filter((row) => row._id.notice === notice._id)
        .map((row) => ({ status: row._id.status, count: row.count })) }));
    } else if (query.has("ratings")) result = await feedbackView(actor, ops);
    else if (query.has("meals")) result = await mealView(actor, ops, query.get("meals") ? date(query.get("meals")) : dhakaDate(new Date()));
    else if (query.has("mentionCandidates")) result = await mentionCandidates(actor, ops, query.get("channel"), query.get("room") || "");
    else if (query.has("attendanceCorrection")) {
      check(actor.access.accounts, "Only an administrator can manually correct attendance.");
      const item = await ops.requests.findOne(correctionRequestFilter(field(query.get("attendanceCorrection")), actor.id));
      check(item, "The attendance correction request is no longer available.", 409);
      const day = correctionDay(item, date(query.get("day")), dhakaDate(new Date()));
      const entry = await ops.attendance.findOne({ _id: day + ":" + item.user, user: item.user, day }, { projection: { checkIn: 1, checkOut: 1, status: 1, createdAt: 1, updatedAt: 1 } });
      result = { day, entry, version: attendanceRevision(entry) };
    }
    else if (query.has("attendanceUser")) result = await attendanceHistory(actor, query.get("attendanceUser"));
    else if (query.has("inbox")) result = await workspaceInbox(actor, ops);
    else if (query.has("channel")) result = await conversationHistory(actor, ops, query);
    else result = await snapshot(actor, request);
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (duplicateUsername(error)) return Response.json({ message: "That username is already taken. Choose another." }, { status: 409 });
    if (error.code === 11000) return Response.json({ message: "This record already exists." }, { status: 409 });
    if (error instanceof StaffError || error instanceof ProfileError || error instanceof KpiError || error instanceof RequestError || error instanceof AttendanceCorrectionError) return Response.json({ message: error.message }, { status: error.status });
    console.error("Workspace operation failed", error.name);
    return Response.json({ message: "The workspace is temporarily unavailable." }, { status: 503 });
  }
}

export function GET(request) { return handle(request, false); }
export function POST(request) { return handle(request, true); }

import nodemailer from "nodemailer";
import { payslip } from "../../../operations/payslip";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { getToken } from "next-auth/jwt";
import clientPromise from "../../../utils/mongodb";
import { dhakaDate, payrollTransition, permissions, requestTypes, roles, statuses, taskTransition } from "../../../operations/rules.mjs";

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
  return { id, role, name: profile.name, access: permissions(role), users, db, client, profile };
}

function collections(db) {
  return Object.fromEntries(["attendance", "requests", "clients", "projects", "tasks", "payroll", "messages", "settings", "leave_balances"]
    .map((name) => [name, db.collection("ops_" + name)]));
}

function projectScope(actor) {
  return actor.access.accounts ? {} : { $or: [{ manager: actor.id }, { members: actor.id }] };
}

async function snapshot(actor) {
  const { id, users, access } = actor;
  const ops = collections(actor.db);
  const projects = await ops.projects.find(projectScope(actor)).sort({ createdAt: -1 }).limit(100).toArray();
  const recent = (collection, query, limit = 100, options) => collection.find(query, options).sort({ createdAt: -1, _id: -1 }).limit(limit).toArray();
  const [attendance, requests, clients, tasks, people, payroll, messages, settings, balances] = await Promise.all([
    recent(ops.attendance, access.people ? {} : { user: id }, 400),
    recent(ops.requests, access.people ? {} : { user: id }),
    recent(ops.clients, access.projects ? { $or: [...(access.accounts ? [{}] : [{ owner: id }]), { _id: { $in: projects.map((p) => p.client) } }] } : { _id: { $in: projects.map((p) => p.client) } }),
    recent(ops.tasks, { project: { $in: projects.map((p) => p._id) } }, 500),
    users.find({ workspaceAccount: true, ...(!access.people ? { isActive: true } : !access.accounts ? { $or: [{ isActive: true }, { registrationStatus: "pending" }] } : {}) },
      { projection: { name: 1, designation: 1, isActive: 1, ...(access.people ? { workspaceRole: 1, email: 1, department: 1, joined: 1, emailVerifiedAt: 1, registrationStatus: 1, phone: 1, address: 1, emergencyContact: 1 } : {}) } })
      .sort({ name: 1 }).limit(200).toArray(),
    recent(ops.payroll, access.payroll ? {} : { user: id, status: { $in: ["Approved", "Paid"] } }),
    recent(ops.messages, { participants: id }, 150),
    ops.settings.findOne({ _id: "attendance" }),
    ops.leave_balances.find({ year: dhakaDate(new Date()).slice(0, 4), ...(access.people ? {} : { user: id }) }).limit(200).toArray(),
  ]);
  return { me: { id, name: actor.name, role: actor.role, email: actor.profile.email, designation: actor.profile.designation, department: actor.profile.department, joined: actor.profile.joined, phone: actor.profile.phone, address: actor.profile.address, emergencyContact: actor.profile.emergencyContact }, access, today: dhakaDate(new Date()),
    attendance, requests, clients, projects, tasks, people, payroll, messages, settings, balances };
}

async function mutate(request, actor) {
  check(request.headers.get("sec-fetch-site") !== "cross-site");
  check(request.headers.get("content-type")?.startsWith("application/json"), "Send JSON.", 415);
  const raw = await request.text();
  check(raw.length <= 12000, "Request is too large.", 413);
  let input;
  try { input = JSON.parse(raw); } catch { throw new RequestError("Invalid JSON."); }
  check(input && typeof input === "object", "Invalid input.", 400);

  const { users, access, id } = actor;
  const ops = collections(actor.db);
  const now = new Date();
  const today = dhakaDate(now);
  const record = { createdAt: now, createdBy: id };
  const key = () => field(input.id);
  const activeUser = async (user) => {
    const found = await users.findOne({ _id: field(user), workspaceAccount: true, isActive: true },
      { projection: { name: 1, email: 1, emailVerifiedAt: 1, designation: 1 } });
    check(found, "Choose an active employee.", 400);
    return found;
  };
  const update = async (collection, filter, changes) => {
    const result = await collection.updateOne(filter, { $set: { ...changes, updatedAt: now, updatedBy: id } });
    check(result.matchedCount, "The record changed or is no longer available.", 409);
  };

  switch (input.action) {
    case "createAccount": {
      check(access.accounts);
      const email = field(input.email, 254).toLowerCase();
      check(/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email), "Enter a valid work email.", 400);
      const password = field(input.password, 72);
      check(password.length >= 12 && Buffer.byteLength(password) <= 72, "Use a password of 12 to 72 bytes.", 400);
      check(roles.includes(input.role) && input.role !== "admin", "Choose a workspace role.", 400);
      const existing = await users.findOne({ $or: [{ username: email }, { email }] });
      const admin = await (await clientPromise).db("decors_digital").collection("admins").findOne({ $or: [{ username: email }, { email }] });
      check(!existing && !admin && email !== process.env.ADMIN_USERNAME, "That account already exists.", 409);
      await users.insertOne({
        _id: "ops:" + email, email, username: email, name: field(input.name),
        password: await bcrypt.hash(password, 12), workspaceRole: input.role, role: "user",
        designation: field(input.designation), department: field(input.department), joined: date(input.joined),
        workspaceAccount: true, isActive: true, ...record,
      });
      break;
    }
    case "reviewRegistration": {
      check(access.people);
      check(["approved", "declined"].includes(input.decision), "Choose a registration decision.", 400);
      const approved = input.decision === "approved";
      check(!approved || input.verified === true, "Confirm employee identity and email ownership before approval.", 400);
      await update(users, { _id: key(), workspaceAccount: true, workspaceRole: "employee", registrationStatus: "pending", isActive: false },
        { registrationStatus: input.decision, isActive: approved, ...(approved ? { emailVerifiedAt: now } : {}) });
      break;
    }
    case "updateProfile":
      check(typeof input.phone === "string" && input.phone.trim() && input.phone.length <= 40, "Enter a valid phone number.", 400);
      check(["address", "emergencyContact"].every((key) => typeof input[key] === "string" && input[key].length <= 300),
        "Keep optional profile fields within 300 characters.", 400);
      await update(users, { _id: id, workspaceAccount: true, isActive: true }, {
        phone: input.phone.trim(), address: input.address.trim(), emergencyContact: input.emergencyContact.trim(),
      });
      break;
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
      await ops.settings.updateOne({ _id: "attendance" }, { $set: { start: input.start, grace: Number(input.grace), updatedAt: now, updatedBy: id } }, { upsert: true });
      break;
    case "checkIn": {
      const wfh = await ops.requests.findOne({ user: id, type: "WFH", status: "Approved", start: { $lte: today }, end: { $gte: today } });
      const policy = await ops.settings.findOne({ _id: "attendance" });
      const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit" }).format(now);
      const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
      const status = wfh ? "WFH" : policy && minutes(time) > minutes(policy.start) + policy.grace ? "Late" : "Present";
      await ops.attendance.insertOne({ _id: today + ":" + id, user: id, day: today, checkIn: now, checkOut: null, status, ...record });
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
      const start = date(input.start);
      const end = date(input.end);
      check(end >= start, "End date must be on or after the start date.", 400);
      if (input.type === "Leave") check(start.slice(0, 4) === end.slice(0, 4), "Submit separate leave requests for each year.", 400);
      const existing = await ops.requests.findOne({ user: id, type: input.type, status: { $in: ["Pending", "Approved"] }, start: { $lte: end }, end: { $gte: start } });
      check(!existing, "A request already covers these dates.", 409);
      await ops.requests.insertOne({ _id: randomUUID(), user: id, type: input.type, start, end, detail: field(input.detail, 2000), status: "Pending", ...record });
      break;
    }
    case "decideRequest": {
      check(access.people);
      check(["Approved", "Rejected"].includes(input.status), "Choose a decision.", 400);
      const filter = { _id: key(), status: "Pending", user: { $ne: id } };
      const decision = field(input.detail, 1000);
      const item = await ops.requests.findOne(filter);
      check(item, "The request is no longer available for review.", 409);
      if (item.type !== "Leave" || input.status !== "Approved") {
        await update(ops.requests, filter, { status: input.status, decision });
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
      break;
    }
    case "client":
      check(access.projects);
      await ops.clients.insertOne({ _id: randomUUID(), name: field(input.name), owner: id, ...record });
      break;
    case "project": {
      check(access.projects);
      const client = await ops.clients.findOne({ _id: field(input.client), ...(access.accounts ? {} : { owner: id }) });
      check(client);
      const members = Array.isArray(input.members) ? [...new Set(input.members)] : [];
      check(members.length <= 50, "Select up to 50 team members.", 400);
      await Promise.all(members.map(activeUser));
      await ops.projects.insertOne({ _id: randomUUID(), name: field(input.name), client: client._id, manager: id, members, deadline: date(input.deadline), ...record });
      break;
    }
    case "task": {
      check(access.projects);
      const project = await ops.projects.findOne({ _id: field(input.project), ...(access.accounts ? {} : { manager: id }) });
      check(project);
      await activeUser(input.assignee);
      check(project.members.includes(input.assignee), "Choose a member of this project.", 400);
      check(["Low", "Normal", "High"].includes(input.priority), "Choose a task priority.", 400);
      await ops.tasks.insertOne({ _id: randomUUID(), project: project._id, name: field(input.name), assignee: input.assignee,
        detail: field(input.detail, 2000), deadline: date(input.deadline), priority: input.priority, status: "To Do", ...record });
      break;
    }
    case "moveTask": {
      const task = await ops.tasks.findOne({ _id: key() });
      check(task);
      const project = await ops.projects.findOne({ _id: task.project, ...projectScope(actor) });
      check(project);
      check(taskTransition(task.status, input.status, access.accounts || project.manager === id, task.assignee === id));
      await update(ops.tasks, { _id: task._id, status: task.status }, { status: input.status });
      break;
    }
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
        designation: employee.designation, period, basic, additions, deductions, net: basic + additions - deductions,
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
    case "payslip": {
      const payroll = await ops.payroll.findOne({ _id: key(), status: { $in: ["Approved", "Paid"] },
        ...(access.payroll ? {} : { user: id }) });
      check(payroll);
      return new Response(payslip(payroll), { headers: {
        "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
        "Content-Disposition": 'attachment; filename="payslip-' + payroll.period + '.pdf"',
      } });
    }
    case "emailPayslip": {
      check(access.people);
      check(process.env.EMAIL_USER && process.env.EMAIL_PASS, "Payroll email is not configured.", 503);
      const payroll = await ops.payroll.findOne({ _id: key(), status: { $in: ["Approved", "Paid"] } });
      check(payroll);
      const employee = await activeUser(payroll.user);
      check(employee.emailVerifiedAt, "Verify the employee work email first.", 400);
      const claimed = await ops.payroll.updateOne(
        { _id: payroll._id, delivery: { $nin: ["Sending", "Sent"] } },
        { $set: { delivery: "Sending", deliveryAttemptAt: now, deliveryBy: id }, $inc: { deliveryAttempts: 1 } },
      );
      check(claimed.matchedCount, "This payslip was already submitted for delivery.", 409);
      const transport = nodemailer.createTransport({ service: "gmail", auth: {
        user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS,
      } });
      try {
        await transport.sendMail({ from: process.env.EMAIL_FROM || process.env.EMAIL_USER, to: employee.email,
          subject: "Decors Digital payslip, " + payroll.period, text: "Your approved payslip is attached.",
          attachments: [{ filename: "payslip-" + payroll.period + ".pdf", content: payslip(payroll) }],
        });
      } catch (error) {
        if (["EAUTH", "EENVELOPE"].includes(error.code)) {
          await ops.payroll.updateOne({ _id: payroll._id }, { $set: { delivery: "Failed" } });
        }
        throw new RequestError("Email delivery could not be confirmed. Review the delivery status before retrying.", 502);
      }
      await ops.payroll.updateOne({ _id: payroll._id }, { $set: { delivery: "Sent", sentAt: new Date() } });
      break;
    }
    case "message": {
      const recipientId = field(input.recipient);
      const prior = await ops.messages.findOne({ participants: { $all: [id, recipientId] }, sender: recipientId });
      const recipient = prior && !recipientId.startsWith("ops:")
        ? { _id: recipientId, name: prior.senderName }
        : await activeUser(recipientId);
      check(recipient._id !== id, "Choose another team member.", 400);
      await ops.messages.insertOne({ _id: randomUUID(), participants: [id, recipient._id], sender: id, senderName: actor.name,
        recipientName: recipient.name, body: field(input.body, 4000), ...record });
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
      const response = await mutate(request, actor);
      if (response) return response;
      return Response.json({ ok: true });
    }
    return Response.json(await snapshot(actor), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error.code === 11000) return Response.json({ message: "This record already exists." }, { status: 409 });
    if (error instanceof RequestError) return Response.json({ message: error.message }, { status: error.status });
    console.error("Workspace operation failed", error.name);
    return Response.json({ message: "The workspace is temporarily unavailable." }, { status: 503 });
  }
}

export function GET(request) { return handle(request, false); }
export function POST(request) { return handle(request, true); }

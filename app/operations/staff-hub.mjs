import { randomUUID } from "node:crypto";
import { assigneeIds } from "./projects.mjs";
import { seal, unseal } from "./payroll-private.mjs";
import { qualitySummary, workResult } from "./kpis.mjs";

export class StaffError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
function requireStaff(condition, message, status) {
  if (!condition) throw new StaffError(message, status);
}
function value(raw, limit) {
  requireStaff(typeof raw === "string" && raw.trim() && raw.length <= limit, "Check the required fields and their length.");
  return raw.trim();
}
function optionalDay(input, latest) {
  if (!input) return "";
  requireStaff(typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input) &&
    Number.isFinite(Date.parse(input)) && new Date(input).toISOString().slice(0, 10) === input && input <= latest, "Enter a valid date, not in the future.");
  return input;
}
export function employmentFields(input, today) {
  const birthDate = optionalDay(input.birthDate, today);
  const joined = optionalDay(input.joined, today);
  const promotionDate = optionalDay(input.promotionDate, today);
  requireStaff(!birthDate || !joined || birthDate < joined, "Date of birth must precede the joining date.");
  requireStaff(!promotionDate || !joined || promotionDate >= joined, "Promotion cannot precede joining.");
  return { birthDate, joined, joiningDesignation: input.joiningDesignation ? value(input.joiningDesignation, 120) : "", promotionDate };
}

export function monthlyTarget(input, today) {
  const month = value(input.month, 7);
  requireStaff(/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month >= today.slice(0, 7), "Set targets for this month or a future month.");
  const count = Number(input.count), quality = Number(input.quality), onTime = Number(input.onTime);
  requireStaff(Number.isInteger(count) && count > 0 && count <= 10000 &&
    Number.isFinite(quality) && quality >= 1 && quality <= 5 && String(input.onTime ?? "").trim() &&
    Number.isInteger(onTime) && onTime >= 0 && onTime <= 100, "Enter a task target, a 1 to 5 quality target and an on-time percentage.");
  return { month, count, quality, onTime, objective: value(input.objective, 500) };
}

export function groupLeaders(samples, eligible) {
  const staff = new Map(eligible.map((person) => [person._id, person.name]));
  const byAuthor = new Map();
  for (const item of samples) {
    if (!staff.has(item.author) || !item.task) continue;
    if (!byAuthor.has(item.author)) byAuthor.set(item.author, new Map());
    byAuthor.get(item.author).set(item.task, workResult({ ...item, files: [] }, null));
  }
  // Equal weight per rated task. Never expose reviewers, notes or personal HR data.
  return [...byAuthor].map(([id, tasks]) => ({ name: staff.get(id), ...qualitySummary([...tasks.values()]) }))
    .filter((row) => row.rated).sort((a,b) => b.score - a.score || b.rated - a.rated || a.name.localeCompare(b.name))
    .slice(0, 3).map(({ name, rated, score }) => ({ name, rated, score }));
}

export const policyCategories = ["Annual leave", "Office hours", "Leave applications", "Resignation", "Company rules", "Code of conduct", "Other"];
const active = { workspaceAccount: true, isActive: true };
const current = { deletedAt: { $exists: false } };
export async function staffRead(actor, ops, query, today) {
  const { access, id, users } = actor;
  if (query.has("leaders")) {
    const month = today.slice(0, 7);
    const rows = await actor.db.collection("ops_work_samples").find({ month }, { projection: { author: 1, task: 1, reviews: 1 } }).toArray();
    const staff = rows.length ? await users.find({ ...active, _id: { $in: [...new Set(rows.map((sample) => sample.author))] } },
      { projection: { name: 1 } }).toArray() : [];
    return { month, leaders: groupLeaders(rows, staff) };
  }
  if (query.has("policies")) {
    const items = await ops.policies.find(access.people ? {} : { published: true }, { projection: {
      title: 1, category: 1, body: 1, updatedAt: 1, published: 1, revision: 1, fileName: 1,
    } }).sort({ updatedAt: -1 }).toArray();
    return { items, categories: policyCategories };
  }
  if (query.has("teamStatus")) {
    requireStaff(access.teamReport || access.people || access.managedTeam, "Team report access required.", 403);
    const all = access.teamReport || access.people;
    const projects = await ops.projects.find({ ...current, ...(!all ? { manager: id } : {}) },
      { projection: { members: 1, manager: 1 } }).toArray();
    const ids = [...new Set(projects.flatMap((project) => [project.manager, ...(project.members || [])]))];
    const filter = all ? {} : { _id: { $in: ids } };
    const [people, attendance, leaves, tasks] = await Promise.all([
      users.find({ ...active, ...filter }, { projection: { name: 1, designation: 1, department: 1 } }).sort({ name: 1 }).toArray(),
      ops.attendance.find({ day: today, ...(!all ? { user: { $in: ids } } : {}) }, { projection: { user: 1, checkIn: 1, checkOut: 1 } }).toArray(),
      ops.requests.find({ type: "Leave", status: "Approved", start: { $lte: today }, end: { $gte: today },
        ...(!all ? { user: { $in: ids } } : {}) }, { projection: { user: 1 } }).toArray(),
      ops.tasks.find({ ...current, status: { $ne: "Completed" }, project: { $in: projects.map((project) => project._id) } },
        { projection: { assignees: 1, assignee: 1, status: 1, deadline: 1 } }).toArray(),
    ]);
    return teamSummary(people, attendance, leaves, tasks, today);
  }
  requireStaff(access.people, "Only HR or an administrator can open employment records.", 403);
  const person = await users.findOne({ _id: value(query.get("staffRecord"), 160), workspaceAccount: true },
    { projection: { birthDate: 1, designation: 1, additionalDesignation: 1, joined: 1, joiningDesignation: 1, promotionDate: 1, joiningLetterName: 1 } });
  requireStaff(person, "Employee not found.", 404);
  return person;
}

export function teamSummary(people, attendance, leaves, tasks, today) {
  const shifts = new Map(attendance.map((a) => [a.user, a]));
  const absent = new Set(leaves.map((a) => a.user));
  const summary = new Map(people.map((person) => {
    const entry = shifts.get(person._id);
    const state = entry?.checkOut ? "Checked out" : entry?.checkIn ? "Checked in" : absent.has(person._id) ? "On leave" : "No check-in";
    return [person._id, { _id: person._id, name: person.name, designation: person.designation, department: person.department,
      state, open: 0, review: 0, overdue: 0 }];
  }));
  for (const task of tasks) {
    if (task.status === "Completed" || task.deletedAt) continue;
    for (const id of assigneeIds(task)) {
      const entry = summary.get(id);
      if (!entry) continue;
      entry.open++;
      if (task.status === "In Review") entry.review++;
      if (task.deadline && task.deadline < today) entry.overdue++;
    }
  }
  return [...summary.values()];
}

function pdfData(encoded) {
  requireStaff(typeof encoded === "string" && encoded.length <= 1398104 && /^[a-zA-Z0-9+/]+={0,2}$/.test(encoded), "Upload a PDF up to 1 MB.");
  const data = Buffer.from(encoded, "base64");
  requireStaff(data.length <= 1048576 && data.subarray(0, 5).toString() === "%PDF-" &&
    data.subarray(-1024).includes(Buffer.from("%%EOF")), "Choose a valid PDF up to 1 MB.");
  return data;
}

export async function staffAction(actor, ops, input, today, now) {
  const { users, id, access } = actor;
  const stamp = { updatedBy: id, updatedAt: now };
  if (input.action === "staffPdf") {
    const policy = input.type === "policy";
    requireStaff(policy || (input.type === "joining" && access.people), "Employment record access required.", 403);
    const key = value(input.id, 160);
    const doc = policy ? await ops.policies.findOne({ _id: key, ...(!access.people ? { published: true } : {}) }) :
      await users.findOne({ _id: key, workspaceAccount: true }, { projection: { privateJoiningLetter: 1 } });
    const file = policy ? doc?.privatePdf : doc?.privateJoiningLetter;
    requireStaff(file, "Document unavailable.", 404);
    return new Response(unseal(file, input.type + ":" + key), { headers: {
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": 'attachment; filename="' + input.type + '.pdf"',
    } });
  }
  requireStaff(access.people, "Only HR or an administrator can make this change.", 403);
  if (input.action === "staffDetails") {
    const key = value(input.id, 160);
    const changes = employmentFields(input, today);
    if (input.pdf) {
      changes.privateJoiningLetter = seal(pdfData(input.pdf), "joining:" + key);
      changes.joiningLetterName = "Joining letter.pdf";
    }
    const result = await users.updateOne({ _id: key, workspaceAccount: true, isActive: true },
      { $set: { ...changes, ...stamp } });
    requireStaff(result.matchedCount, "Employee unavailable.", 404);
  } else if (input.action === "kpiTarget") {
    const user = value(input.user, 160);
    const goal = monthlyTarget(input, today);
    requireStaff(await users.findOne({ _id: user, ...active }, { projection: { _id: 1 } }), "Choose an active employee.");
    await ops.kpi_targets.updateOne({ _id: goal.month + ":" + user }, { $set: { ...goal, user, ...stamp } }, { upsert: true });
  } else {
    requireStaff(input.action === "savePolicy", "Unknown action.");
    const key = input.id ? value(input.id, 160) : randomUUID();
    requireStaff(policyCategories.includes(input.category) && typeof input.published === "boolean", "Select a policy category and visibility.");
    const changes = { title: value(input.title, 160), category: input.category, body: value(input.body, 12000),
      published: input.published, revision: randomUUID(), ...stamp };
    if (input.pdf) Object.assign(changes, { fileName: "Policy.pdf", privatePdf: seal(pdfData(input.pdf), "policy:" + key) });
    if (input.id) {
      const updated = await ops.policies.updateOne({ _id: key, revision: value(input.revision, 80) }, { $set: changes });
      requireStaff(updated.matchedCount, "This policy changed. Reload and try again.", 409);
    } else await ops.policies.insertOne({ _id: key, ...changes, createdBy: id, createdAt: now });
  }
  return Response.json({ ok: true });
}

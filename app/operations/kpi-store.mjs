import { GridFSBucket } from "mongodb";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { assigneeIds } from "./projects.mjs";
import { dhakaDate } from "./rules.mjs";
import { validScore } from "./feedback.mjs";
import { creativeRole, deliverySummary, qualitySummary, reviewHistory, workResult } from "./kpis.mjs";

const active = { deletedAt: { $exists: false } };
const submissions = (actor) => actor.db.collection("ops_work_samples");
const bucket = (actor) => new GridFSBucket(actor.db, { bucketName: "ops_work_files" });
const key = (task, author) => JSON.stringify([task, author]);
const noCache = { "Cache-Control": "private, no-store" };

export class KpiError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
function requireKpi(ok, message, status) {
  if (!ok) throw new KpiError(message, status);
}

async function monthlyTasks(ops, person, month) {
  const start = month + "-01";
  const end = new Date(Date.parse(start) + 32 * 86400000).toISOString().slice(0, 7) + "-01";
  const deadline = { $gte: start, $lt: end };
  const rows = await ops.tasks.find({ ...active, $or: [
    { "delivery.deadline": deadline, "delivery.assignees": person },
    { delivery: { $exists: false }, deadline, $or: [{ assignees: person }, { assignee: person }] },
  ] }, { projection: { name: 1, project: 1, status: 1, deadline: 1, assignees: 1, assignee: 1, delivery: 1, reviewDay: 1 } }).toArray();
  const legacy = rows.filter((row) => !row.delivery?.submitted && !row.reviewDay && ["In Review", "Completed"].includes(row.status));
  const events = legacy.length ? await ops.project_events.find({
    kind: "task-status", title: "Task moved to In Review", subject: { $in: legacy.map((row) => "task:" + row._id) },
  }, { projection: { subject: 1, title: 1, createdAt: 1 } }).toArray() : [];
  return { rows, history: reviewHistory(events) };
}

// Task details, the monthly queue and the write path use the same assignment
// rules. Project membership alone, including administrator access, is not enough.
function canRate(task, project, viewer) {
  const supervisor = task.supervisor || project.manager;
  return assigneeIds(task).includes(viewer) || supervisor === viewer;
}

const reviewable = ["In Review", "Completed"];
const taskFields = { name: 1, project: 1, assignee: 1, assignees: 1, status: 1, supervisor: 1,
  delivery: 1, reviewDay: 1, updatedAt: 1, createdAt: 1 };
const taskDay = (task) => task.delivery?.completed || task.reviewDay ||
  (task.updatedAt || task.createdAt ? dhakaDate(task.updatedAt || task.createdAt) : null);
const employeeFields = { name: 1, designation: 1, additionalDesignation: 1 };

async function ratingRows(actor, projects, tasks, month, current) {
  const projectMap = new Map(projects.map((project) => [project._id, project]));
  const pairs = [];
  for (const task of tasks) {
    const project = projectMap.get(task.project);
    if (!project || !reviewable.includes(task.status) || !canRate(task, project, actor.id)) continue;
    for (const author of assigneeIds(task)) {
      if (task.delivery && !task.delivery.assignees.includes(author)) continue;
      pairs.push({ task, project, author, _id: key(task._id, author) });
    }
  }
  if (!pairs.length) return [];
  const [people, samples] = await Promise.all([
    actor.users.find({ _id: { $in: [...new Set(pairs.map((pair) => pair.author))] }, workspaceAccount: true, isActive: true },
      { projection: employeeFields }).toArray(),
    submissions(actor).find({ _id: { $in: pairs.map((pair) => pair._id) } }).toArray(),
  ]);
  const creatives = new Map(people.filter((p) => creativeRole(p.designation, p.additionalDesignation)).map((p) => [p._id, p]));
  const existing = new Map(samples.map((row) => [row._id, row]));
  const rows = [];
  for (const { task, project, author, _id } of pairs) {
    const person = creatives.get(author);
    if (!person) continue;
    // Preserve the original month and previously uploaded files. Never issue
    // another KPI for a second review, a status change or an old submission.
    const sample = existing.get(_id);
    const day = sample?.day || taskDay(task);
    if (sample && (sample.project !== project._id || sample.author !== author || sample.task !== task._id)) continue;
    const period = sample?.month || day?.slice(0, 7);
    if (!period || (month && period !== month)) continue;
    const record = sample || { id: _id, author, authorName: person.name, day, files: [] };
    const result = workResult({ ...record, name: task.name, projectName: project.name }, actor.id);
    const own = author === actor.id;
    rows.push({ ...result, task: task._id, projectId: task.project, employee: author, month: period, own, editable: !own && current === period });
  }
  return rows;
}

export async function taskRatings(actor, ops, scope, taskId, today) {
  requireKpi(typeof taskId === "string" && taskId.length > 0 && taskId.length <= 160, "Choose a task.");
  const task = await ops.tasks.findOne({ _id: taskId, ...active }, { projection: taskFields });
  const project = task && await ops.projects.findOne({ ...scope, _id: task.project }, { projection: { name: 1, manager: 1 } });
  requireKpi(project && canRate(task, project, actor.id), "You are not assigned to this task.", 403);
  return ratingRows(actor, [project], [task], null, today.slice(0, 7));
}

export async function rateTask(actor, ops, scope, input, today) {
  requireKpi(validScore(input.score), "Select 1 to 5 stars.");
  const comment = input.comment ?? "";
  requireKpi(typeof comment === "string" && comment.length <= 500, "Keep feedback within 500 characters.");
  const rows = await taskRatings(actor, ops, scope, input.task, today);
  const row = rows.find((row) => row.employee === input.employee);
  requireKpi(row?.editable, "Choose another assigned designer or editor on a task open for rating.", 403);
  const _id = key(input.task, row.employee);
  const path = "reviews." + Buffer.from(actor.id).toString("base64url");
  const vote = { by: actor.id, score: input.score, comment: comment.trim(), updatedAt: new Date() };
  // The existing unique task/author key and a single dotted update also handle
  // concurrent first votes and edits without replacing another reviewer's vote.
  const filter = { _id, month: row.month, author: row.employee, task: input.task };
  const change = { $set: { [path]: vote } };
  try {
    await submissions(actor).updateOne(filter, { ...change, $setOnInsert: {
      id: randomUUID(), name: row.name, project: row.projectId, projectName: row.project,
      day: row.day, authorName: row.author, files: [], createdAt: vote.updatedAt,
    } }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const result = await submissions(actor).updateOne(filter, change);
    requireKpi(result.matchedCount, "This task changed. Please refresh.", 409);
  }
}

async function targetComparison(ops, works, subject, month, current, today, mayPlan) {
  const prior = new Date(Date.parse(month + "-01") - 86400000).toISOString().slice(0, 7);
  const fields = { _id: 0, month: 1, objective: 1, count: 1, quality: 1, onTime: 1 };
  const finished = (period) => ops.tasks.countDocuments({
    ...active, status: "Completed", "delivery.assignees": subject,
    "delivery.completed": { $gte: period + "-01", $lt: period + "-32" },
  });
  const [goals, completed, lastCount, lastWork, lastTasks] = await Promise.all([
    ops.kpi_targets.find({ user: subject, ...(mayPlan
      ? { $or: [{ month }, { month: { $gte: current } }] } : { month }) }, { projection: fields }).sort({ month: 1 }).toArray(),
    finished(month), finished(prior),
    works.find({ author: subject, month: prior }, { projection: { reviews: 1 } }).toArray(),
    monthlyTasks(ops, subject, prior),
  ]);
  const previous = {
    month: prior, completed: lastCount,
    quality: qualitySummary(lastWork.map((work) => workResult({ ...work, files: [] }, subject))).score,
    onTime: deliverySummary(lastTasks.rows, subject, prior, today, lastTasks.history).percent,
  };
  return { goal: goals.find((row) => row.month === month) || null, completed, previous,
    plans: goals.filter((row) => row.month >= current) };
}

export async function kpiView(actor, ops, scope, query, today) {
  const current = today.slice(0, 7);
  const month = query.get("kpis") || current;
  requireKpi(/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= current && month >= "2000-01", "Choose a valid month.");
  const subject = query.get("employee") || actor.id;
  const mine = subject === actor.id;
  requireKpi(mine || actor.access.people, "You can only view your own report.", 403);
  const eligible = mine && creativeRole(actor.profile.designation, actor.profile.additionalDesignation);
  const directory = actor.access.people ? await actor.users.find({ workspaceAccount: true, registrationStatus: { $nin: ["pending", "declined"] } },
    { projection: { name: 1, designation: 1 } }).sort({ name: 1 }).toArray() : [];
  requireKpi(mine || directory.some((p) => p._id === subject), "Employee unavailable.", 404);

  const works = submissions(actor);
  const [projects, submitted, deadlines, comparison] = await Promise.all([

    ops.projects.find(scope, { projection: { name: 1, manager: 1 } }).toArray(),
    works.find({ author: subject, month }).sort({ createdAt: -1 }).toArray(),
    monthlyTasks(ops, subject, month),
    query.has("compare") ? targetComparison(ops, works, subject, month, current, today, actor.access.people) : null,
  ]);
  const names = new Map(projects.map((row) => [row._id, row.name]));
  const monthStart = month + "-01";
  const monthStartTime = new Date(monthStart + "T00:00:00+06:00");
  const currentTasks = mine && month === current && projects.length ? await ops.tasks.find({
    ...active, project: { $in: [...names.keys()] }, status: { $in: reviewable },
    // Avoid reading every completed task in the project's lifetime.
    $and: [{ $or: [
      { "delivery.completed": { $gte: monthStart } }, { reviewDay: { $gte: monthStart } },
      { createdAt: { $gte: monthStartTime } },
      { updatedAt: { $gte: monthStartTime } },
    ] }],
    $or: [{ assignees: actor.id }, { assignee: actor.id }, { supervisor: actor.id },
      { supervisor: null, project: { $in: projects.filter((p) => p.manager === actor.id).map((p) => p._id) } }],
  }, { projection: taskFields }).sort({ updatedAt: -1 }).toArray() : [];
  // Only current assignments can enter the queue. Legacy records stay in reports.
  const rows = await ratingRows(actor, projects, currentTasks, month, current);
  const history = deadlines.history;
  // The owner's score survives removal from a project. File access does not.
  const own = submitted.map((work) => {
    const row = workResult(work, actor.id);
    if (!names.has(work.project)) row.files = [];
    return row;
  });
  const saved = new Set(submitted.map((sample) => sample.task));
  own.push(...rows.filter((row) => row.own && !saved.has(row.task)));
  return {
    ...comparison, month, mine, eligible, directory, quality: qualitySummary(own), work: own,
    delivery: deliverySummary(deadlines.rows, subject, month, today, history),
    queue: rows.filter((row) => !row.own),
  };
}

async function scopedWork(actor, ops, scope, id) {
  requireKpi(typeof id === "string" && id.length <= 64, "Invalid submission.");
  const work = await submissions(actor).findOne({ id });
  requireKpi(work && await ops.projects.findOne({ _id: work.project, ...scope }, { projection: { _id: 1 } }),
    "This work is not available to your account.", 403);
  return work;
}

// The previous uploads remain available for preview, but are read-only.
export async function getWorkFile(actor, ops, scope, query, range) {
  const work = await scopedWork(actor, ops, scope, query.get("kpiFile"));
  const index = Number(query.get("index"));
  const file = Number.isInteger(index) && index >= 0 && work.files[index];
  requireKpi(file, "File unavailable.", 404);
  const headers = { ...noCache, "Content-Type": file.type, "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox", "Accept-Ranges": "bytes",
    "Content-Disposition": (query.has("download") ? "attachment" : "inline") + "; filename*=UTF-8''" +
      encodeURIComponent(file.name).replace(/['()*]/g, (char) => "%" + char.charCodeAt(0).toString(16)) };
  let start = 0, end = file.size;
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    start = Number(match?.[1]);
    if (match?.[2]) end = Math.min(end, Number(match[2]) + 1);
    if (!match || !(start < end)) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + file.size } });
    headers["Content-Range"] = "bytes " + start + "-" + (end - 1) + "/" + file.size;
  }
  headers["Content-Length"] = String(end - start);
  const stream = bucket(actor).openDownloadStream(file.fileId, { start, end });
  return new Response(Readable.toWeb(stream), { status: range ? 206 : 200, headers });
}

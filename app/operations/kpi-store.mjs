import { GridFSBucket } from "mongodb";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { assigneeIds } from "./projects.mjs";
import { dhakaDate } from "./rules.mjs";
import { validScore } from "./feedback.mjs";
import { canReviewWork, canSubmitWork, deliverySummary, fileLimit, qualitySummary,
  reviewHistory, uploadLimit, workFileType, workResult } from "./kpis.mjs";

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

export async function kpiView(actor, ops, scope, query, today) {
  const current = today.slice(0, 7);
  const month = query.get("kpis") || current;
  requireKpi(/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= current && month >= "2000-01", "Choose a valid month.");
  const subject = query.get("employee") || actor.id;
  const mine = subject === actor.id;
  requireKpi(mine || actor.access.people, "You can only view your own report.", 403);
  const eligible = mine && canSubmitWork(actor.profile.designation, actor.profile.additionalDesignation);
  const directory = actor.access.people ? await actor.users.find({ workspaceAccount: true, registrationStatus: { $nin: ["pending", "declined"] } },
    { projection: { name: 1, designation: 1 } }).sort({ name: 1 }).toArray() : [];
  requireKpi(mine || directory.some((p) => p._id === subject), "Employee unavailable.", 404);

  const works = submissions(actor);
  const [projects, submitted, deadlines] = await Promise.all([
    ops.projects.find(scope, { projection: { name: 1 } }).toArray(),
    works.find({ author: subject, month }).sort({ createdAt: -1 }).toArray(),
    monthlyTasks(ops, subject, month),
  ]);
  const names = new Map(projects.map((row) => [row._id, row.name]));
  const projectsFilter = { project: { $in: [...names.keys()] }, ...active };
  const choices = eligible && current === month;
  const [queue, tasks, used] = await Promise.all([
    mine ? works.find({ month, author: { $ne: actor.id }, project: projectsFilter.project }).sort({ createdAt: -1 }).toArray() : [],
    choices ? ops.tasks.find({ ...projectsFilter, $or: [{ assignees: actor.id }, { assignee: actor.id }] },
      { projection: { project: 1, name: 1, status: 1, assignees: 1, assignee: 1, delivery: 1 } }).sort({ createdAt: -1 }).toArray() : [],
    choices ? works.distinct("task", { author: actor.id }) : [],
  ]);

  const history = deadlines.history;
  // The owner's score survives removal from a project. File access does not.
  const own = submitted.map((work) => {
    const row = workResult(work, actor.id);
    if (!names.has(work.project)) row.files = [];
    return row;
  });
  const taken = new Set(used);
  const possible = tasks.filter((task) => !taken.has(task._id) && assignedForWork(task, actor.id, month));
  const legacy = possible.filter((task) => task.status === "Completed" && !task.delivery);
  const completed = legacy.length ? reviewHistory(await ops.project_events.find({ kind: "task-status", title: "Task moved to Completed",
    subject: { $in: legacy.map((task) => "task:" + task._id) } }, { projection: { subject: 1, title: 1, createdAt: 1 } }).toArray()) : new Map();
  return {
    month, mine, eligible, directory, quality: qualitySummary(own), work: own,
    delivery: deliverySummary(deadlines.rows, subject, month, today, history),
    options: possible.filter((task) => task.status !== "Completed" || task.delivery || completed.get(task._id)?.completed?.startsWith(month + "-"))
      .map((task) => ({ id: task._id, name: task.name, project: names.get(task.project) })),
    queue: queue.map((work) => ({ ...workResult(work, actor.id), editable: canReviewWork(actor, work, current) })),
  };
}

function assignedForWork(task, id, month) {
  return assigneeIds(task).includes(id) && (!task.delivery ||
    (task.delivery.assignees.includes(id) && task.delivery.completed.startsWith(month + "-")));
}

async function scopedWork(actor, ops, scope, id) {
  requireKpi(typeof id === "string" && id.length <= 64, "Invalid submission.");
  const work = await submissions(actor).findOne({ id });
  requireKpi(work && await ops.projects.findOne({ _id: work.project, ...scope }, { projection: { _id: 1 } }),
    "This work is not available to your account.", 403);
  return work;
}

export async function rateWork(actor, ops, scope, input, today) {
  const work = await scopedWork(actor, ops, scope, input.id);
  requireKpi(canReviewWork(actor, work, today.slice(0, 7)), "Only other people can rate work during its submission month.", 403);
  requireKpi(validScore(input.score), "Select 1 to 5 stars.");
  const comment = input.comment ?? "";
  requireKpi(typeof comment === "string" && comment.length <= 500, "Keep feedback within 500 characters.");
  // Encode email-based IDs as a safe Mongo field. Atomic replacement precludes
  // duplicate votes and keeps simultaneous reviews by different peers intact.
  const path = "reviews." + Buffer.from(actor.id).toString("base64url");
  const result = await submissions(actor).updateOne({ _id: work._id, author: { $ne: actor.id }, month: today.slice(0, 7) },
    { $set: { [path]: { by: actor.id, score: input.score, comment: comment.trim(), updatedAt: new Date() } } });
  requireKpi(result.matchedCount, "The submission has changed. Refresh the page.", 409);
}

export async function submitWork(request, actor, ops, scope) {
  requireKpi(canSubmitWork(actor.profile.designation, actor.profile.additionalDesignation), "Only designers and video editors can submit work.", 403);
  requireKpi(request.headers.get("sec-fetch-site") !== "cross-site", "Invalid request.", 403);
  requireKpi(request.headers.get("content-type")?.startsWith("multipart/form-data;") && request.headers.get("x-work-upload") === "1",
    "Choose a file to submit.", 415);
  const max = uploadLimit + 65536;
  requireKpi(Number(request.headers.get("content-length")) <= max, "Files must total 40 MB or less.", 413);
  // Bound the actual body too, including when the proxy strips Content-Length.
  let received = 0;
  const body = request.body?.pipeThrough(new TransformStream({ transform(chunk, controller) {
    received += chunk.length;
    requireKpi(received <= max, "Files must total 40 MB or less.", 413);
    controller.enqueue(chunk);
  } }));
  let form;
  try { form = await new Response(body, { headers: request.headers }).formData(); }
  catch { throw new KpiError(received > max ? "Files must total 40 MB or less." : "Invalid upload.", received > max ? 413 : 400); }
  const taskId = form.get("task");
  const files = form.getAll("files");
  requireKpi(typeof taskId === "string" && taskId.length <= 160 && files.length && files.length <= fileLimit &&
    files.every((file) => typeof file !== "string" && file.size > 0) && files.reduce((n, file) => n + file.size, 0) <= uploadLimit,
    "Choose 1 to 3 non-empty files, up to 40 MB combined.");
  const now = new Date(), day = dhakaDate(now), month = day.slice(0, 7);
  const task = await ops.tasks.findOne({ _id: taskId, ...active });
  const project = task && await ops.projects.findOne({ _id: task.project, ...scope });
  requireKpi(project && assignedForWork(task, actor.id, month), "Choose your own active task or a task completed this month.", 403);
  if (task.status === "Completed" && !task.delivery) {
    const event = await ops.project_events.findOne({ subject: "task:" + taskId, kind: "task-status", title: "Task moved to Completed" });
    requireKpi(event && dhakaDate(event.createdAt).startsWith(month + "-"), "This task was not completed this month.");
  }
  const works = submissions(actor);
  const _id = key(taskId, actor.id);
  requireKpi(!await works.findOne({ _id }, { projection: { _id: 1 } }), "You have already submitted this task.", 409);
  const metadata = [];
  for (const file of files) {
    const name = file.name.replace(/[\x00-\x1f\x7f/\\]/g, "_").trim();
    const type = workFileType(name, Buffer.from(await file.slice(0, 32).arrayBuffer()));
    requireKpi(name.length <= 150 && type, "Use a JPG, PNG, WebP, PDF, MP4 or WebM file with a matching extension.", 415);
    metadata.push({ name, type, size: file.size });
  }

  const storage = bucket(actor);
  const uploaded = [];
  try {
    for (const [index, file] of files.entries()) {
      const stream = storage.openUploadStream(randomUUID());
      uploaded.push(stream.id);
      await pipeline(Readable.fromWeb(file.stream()), stream);
      metadata[index].fileId = stream.id;
    }
    await works.insertOne({ _id, id: randomUUID(), author: actor.id, authorName: actor.name,
      task: taskId, name: task.name, project: task.project, projectName: project.name,
      day, month, createdAt: now, files: metadata, reviews: {} });
  } catch (error) {
    await Promise.allSettled(uploaded.map((id) => storage.delete(id)));
    if (error.code === 11000) throw new KpiError("You have already submitted this task.", 409);
    throw error;
  }
  return Response.json({ ok: true, month });
}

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

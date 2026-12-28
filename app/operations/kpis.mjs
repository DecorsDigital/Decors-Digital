import { assigneeIds } from "./projects.mjs";
import { dhakaDate } from "./rules.mjs";
import { validScore } from "./feedback.mjs";
import { attachmentPreviewType } from "./attachment-preview.mjs";

export const uploadLimit = 40 * 1024 * 1024;
export const fileLimit = 3;
export const canSubmitWork = (designation, secondTitle) =>
  isCreativeTitle(designation) || isCreativeTitle(secondTitle);
const isCreativeTitle = (designation) =>
  /^(?:graphics? designer|designer|video editor)$/i.test(String(designation || "").trim());

export function workFileType(name, bytes) {
  if (/\.(jpg|jpeg|png|webp|pdf)$/i.test(name)) return attachmentPreviewType(name, bytes);
  if (/\.mp4$/i.test(name) && bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp") return "video/mp4";
  if (/\.webm$/i.test(name) && bytes.length >= 8 && bytes.readUInt32BE(0) === 0x1a45dfa3) return "video/webm";
  return null;
}

export function canReviewWork(actor, work, month) {
  // Project access is checked by the caller on every read and write.
  return work.author !== actor.id && work.month === month;
}

// One score per reviewer, one vote per submission in the monthly result.
// Never include employee IDs or the raw rating map in a client response.
export function workResult(work, viewer) {
  const votes = Object.values(work.reviews || {}).filter((review) => validScore(review.score));
  const own = votes.find((review) => review.by === viewer);
  return {
    id: work.id, name: work.name, project: work.projectName, day: work.day,
    files: work.files.map(({ name, type, size }) => ({ name, type, size })),
    average: votes.length ? votes.reduce((n, row) => n + row.score, 0) / votes.length : null,
    count: votes.length,
    ...(viewer === work.author
      ? { feedback: votes.map((row) => row.comment).filter(Boolean) }
      : { author: work.authorName, myScore: own?.score || 0, myComment: own?.comment || "" }),
  };
}

export function qualitySummary(items) {
  const rated = items.filter((item) => item.average !== null);
  return {
    score: rated.length ? rated.reduce((sum, item) => sum + item.average, 0) / rated.length : null,
    rated: rated.length, total: items.length, reviews: rated.reduce((sum, item) => sum + item.count, 0),
  };
}

// Snapshot the deadline and assignees on acceptance. Later edits to a completed
// task must not silently move credit to another month or employee.
export function deliveryUpdate(task, status, today) {
  if (status === "In Review") return { reviewDay: today };
  if (status === "Completed") return { delivery: {
    deadline: task.deadline, assignees: assigneeIds(task), completed: today, submitted: task.reviewDay || null,
  } };
  return {};
}

export function reviewHistory(events) {
  const history = new Map();
  for (const event of events) {
    const id = event.subject.slice(5);
    const row = history.get(id) || {};
    const key = event.title === "Task moved to Completed" ? "completed" : "submitted";
    const day = dhakaDate(event.createdAt);
    if (!row[key] || day > row[key]) row[key] = day;
    history.set(id, row);
  }
  return history;
}

export function deliverySummary(tasks, person, month, today, history = new Map()) {
  const entries = [];
  for (const task of tasks) {
    const deadline = task.delivery?.deadline || task.deadline;
    const assigned = task.delivery?.assignees || assigneeIds(task);
    if (!deadline?.startsWith(month + "-") || !assigned.includes(person) || task.deletedAt) continue;
    const submitted = task.delivery?.submitted || task.reviewDay || history.get(task._id)?.submitted;
    let state;
    if (task.status === "Completed") state = !submitted ? "Untracked" : submitted <= deadline ? "On time" : "Late";
    else if (task.status === "In Review") state = "Awaiting review";
    else state = deadline < today ? "Overdue" : "Upcoming";
    entries.push({ id: task._id, name: task.name, deadline, state,
      submitted: ["Completed", "In Review"].includes(task.status) ? submitted || null : null });
  }
  entries.sort((a, b) => a.deadline.localeCompare(b.deadline) || a.name.localeCompare(b.name));
  const count = (state) => entries.filter((item) => item.state === state).length;
  const onTime = count("On time"), late = count("Late"), overdue = count("Overdue");
  const scored = onTime + late + overdue;
  return { entries, onTime, late, overdue, scored, percent: scored ? Math.round(onTime * 100 / scored) : null };
}

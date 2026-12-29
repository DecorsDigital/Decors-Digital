import { assigneeIds } from "./projects.mjs";

// Check after project access is established. The timer owner can always stop
// their current session even if the task was completed or reassigned meanwhile.
export function timerBlockReason(task, actor, timer = null) {
  if (task.status === "Completed") return "Task completed";
  if (!actor.access.accounts && !assigneeIds(task).includes(actor.id)) return "Not assigned to you";
  if (timer && timer.task !== task._id) return "Another timer is running";
  return "";
}

// A time entry is one session, never the cumulative value on the clock.
// Use the recorded dates, not each session's individually rounded billing minutes.
export function taskTimePipeline(projectIds, user, task = null) {
  const tracked = { $eq: ["$status", "Tracked"] };
  const elapsed = { $cond: [
    { $and: [tracked, { $eq: [{ $type: "$startedAt" }, "date"] }, { $eq: [{ $type: "$stoppedAt" }, "date"] }] },
    { $max: [0, { $subtract: ["$stoppedAt", "$startedAt"] }] },
    { $multiply: [{ $ifNull: ["$duration", 0] }, 60000] },
  ] };
  return [
    { $match: { project: { $in: projectIds }, status: { $in: ["Tracked", "Approved"] }, ...(task ? { task, user } : {}) } },
    { $group: {
      _id: "$task",
      totalMs: { $sum: elapsed },
      // Manual approvals and other assignees count towards the project, not my stopwatch.
      personalMs: { $sum: { $cond: [{ $and: [tracked, { $eq: ["$user", { $literal: user }] }] }, elapsed, 0] } },
    } },
  ];
}

export function elapsedMs(start, savedMs, now) {
  // Team clocks add every open session, but include the saved total only once.
  if (Array.isArray(start)) return start.reduce((sum, session) => sum + elapsedMs(session, 0, now), savedMs || 0);
  const began = Date.parse(start);
  const live = Number.isFinite(began) ? Math.max(0, now - began) : 0;
  return (savedMs || 0) + live;
}

export function clockLabel(ms) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, "0")).join(":");
}

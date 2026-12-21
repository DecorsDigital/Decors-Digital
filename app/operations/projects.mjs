// Legacy records have one assignee; new records keep the canonical list.
export function assigneeIds(task) {
  return [...new Set((Array.isArray(task?.assignees) ? task.assignees : [task?.assignee]).filter((id) => typeof id === "string" && id))];
}

export function teamIds(project) {
  return [...new Set([...(project?.members || []), project?.manager].filter(Boolean))];
}

export function assignmentIds(value, fallback, max = 50) {
  const ids = Array.isArray(value) ? value : fallback ? [fallback] : [];
  if (ids.length > max || ids.some((id) => typeof id !== "string" || !id.trim() || id.length > 160)) return null;
  return [...new Set(ids)];
}

export function taskFitsTeam(task, project) {
  const team = teamIds(project);
  // An omitted supervisor means the project manager.
  return assigneeIds(task).every((id) => team.includes(id)) &&
    (!task.supervisor || team.includes(task.supervisor));
}

export function taskReviewer(task, project, actor) {
  return actor.access.accounts || project.manager === actor.id ||
    (task.supervisor === actor.id && !assigneeIds(task).includes(actor.id));
}

export function matchesAssignees(task, selected) {
  return !selected.length || assigneeIds(task).some((id) => selected.includes(id));
}

export function taskSearchPattern(term) {
  return String(term || "").trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

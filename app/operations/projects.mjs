// Legacy records have one assignee; new records keep the canonical list.
export function assigneeIds(task) {
  return [...new Set((Array.isArray(task?.assignees) ? task.assignees : [task?.assignee]).filter((id) => typeof id === "string" && id))];
}

export function teamIds(project) {
  return [...new Set([...(project?.members || []), project?.manager].filter(Boolean))];
}

// A delegation permits creation, not editing, deletion, or review.
export function managesProject(project, actor) {
  return Boolean(project && !project.deletedAt && actor.id && (actor.access.accounts || project.manager === actor.id));
}

export function canCreateTask(project, actor) {
  if (!actor.id || !project || project.deletedAt) return false;
  return managesProject(project, actor) || (actor.access.createTasks === true &&
    Array.isArray(project.members) && project.members.includes(actor.id));
}

// Use only an active, in-scope project as evidence of an existing client relationship.
export async function canStartProjectFor(client, actor, hasClientProject) {
  if (!client || !actor.id || !actor.access.projects) return false;
  if (actor.access.accounts || client.owner === actor.id) return true;
  return Boolean(await hasClientProject(client._id));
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

// One event per successful transition. Project scope is checked again by the
// inbox, so a former team member cannot read activity after losing access.
export function taskStatusEvent(task, project, status, actor, revision) {
  const team = new Set(teamIds(project));
  const recipients = [...new Set([...assigneeIds(task), task.supervisor, project.manager])]
    .filter((person) => person && person !== actor.id && team.has(person));
  const transition = task.status + " → " + status;
  return {
    kind: "task-status",
    project: project._id,
    recipients,
    title: revision ? "Changes requested" : "Task moved to " + status,
    detail: task.name + " · " + transition + (revision ? ": " + revision.note.slice(0, 140) : ""),
    subject: "task:" + task._id,
  };
}

export function projectEventFilter(actor, projectIds) {
  return {
    project: { $in: projectIds },
    $or: [
      { user: actor.id },
      { kind: "task-status", createdBy: { $ne: actor.id }, ...(!actor.access.accounts ? { recipients: actor.id } : {}) },
    ],
  };
}

export function sortWorkspaceTasks(tasks) {
  return [...tasks].sort((a, b) => Number(a.status === "Completed") - Number(b.status === "Completed") ||
    (a.deadline || "9999-99-99").localeCompare(b.deadline || "9999-99-99") ||
    String(a.name || "").localeCompare(String(b.name || "")));
}

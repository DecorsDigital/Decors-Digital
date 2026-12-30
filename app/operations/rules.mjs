export const roles = ["admin", "hr", "finance", "project-manager", "social-media-manager", "office-operator", "employee"];
export const statuses = ["Backlog", "To Do", "In Progress", "In Review", "Changes Requested", "In Revision", "Completed"];
export const requestTypes = ["Leave", "WFH", "Overtime", "Attendance correction", "Equipment", "Advance", "Reimbursement", "Document", "Requisition"];
export const datedRequestTypes = ["Leave", "WFH", "Overtime"];
export const ratingFields = [["culture", "Work culture"], ["meal", "Meal quality"], ["balance", "Work-life balance"]];

// A meal assignment is independent of the workspace role. Existing Office
// Operators keep access by default, but an explicit revocation overrides it.
export function hasMealAccess(role, mealManager) {
  return role === "admin" || (roles.includes(role) &&
    (mealManager === true || (role === "office-operator" && mealManager !== false)));
}

export function permissions(role, mealManager) {
  return {
    accounts: role === "admin",
    manageMeals: hasMealAccess(role, mealManager),
    people: role === "admin" || role === "hr",
    payroll: ["admin", "hr", "finance"].includes(role),
    pay: ["admin", "finance"].includes(role),
    projects: ["admin", "project-manager", "social-media-manager"].includes(role),
    finance: role === "admin",
  };
}

// Only trusted account fields can confer additional access, never job titles.
export function workspacePermissions(role, profile) {
  const base = permissions(role, profile.mealManager);
  const projects = base.projects || profile.projectTools === true;
  return { ...base, projects, createTasks: projects || profile.taskTools === true,
    teamReport: base.people || profile.teamReport === true, managedTeam: ["project-manager", "social-media-manager"].includes(role) || profile.projectTools === true };
}

// Task-only and project creation are mutually exclusive grant levels. Do not
// overwrite a person's role, meal access or reporting rights when switching.
export function staffAccessChanges(input) {
  if (input.permission === "projectAccess") {
    if (!["assigned", "tasks", "projects"].includes(input.level)) return null;
    return { projectTools: input.level === "projects", taskTools: input.level === "tasks" };
  }
  if (typeof input.enabled !== "boolean") return null;
  // Support People panels left open before the access selector shipped.
  if (input.permission === "projectTools") return { projectTools: input.enabled, taskTools: false };
  if (input.permission === "teamReport") return { teamReport: input.enabled };
  return null;
}

// Keep the update allowlisted, even if the request includes other account fields.
export function mealAssignment(enabled) {
  if (typeof enabled !== "boolean") return null;
  return {
    filter: {
      workspaceAccount: true, workspaceRole: { $in: roles.filter((role) => role !== "admin") },
      registrationStatus: { $nin: ["pending", "declined"] },
      ...(enabled ? { isActive: true } : {}),
    },
    changes: { mealManager: enabled },
  };
}

export function dhakaDate(now) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Dhaka" }).format(now);
}

export function firstAttendanceCorrectionDay(today) {
  return new Date(Date.parse(today) - 7 * 86400000).toISOString().slice(0, 10);
}

export function taskTransition(from, to, manages, assigned) {
  if (!statuses.includes(to) || from === to || from === "Completed") return false;
  if (!statuses.includes(from) || !(manages || assigned)) return false;
  if (to === "Changes Requested") return manages && from === "In Review";
  if (to === "In Revision" || from === "Changes Requested") return from === "Changes Requested" && to === "In Revision";
  // A reviewer approves from review. Assignees can finish their own cards directly.
  if (to === "Completed") return assigned || (manages && from === "In Review");
  return true;
}

export function payrollTransition(from, to, access) {
  return (from === "Draft" && to === "Review" && access.payroll) ||
    (from === "Review" && to === "Approved" && access.people) ||
    (from === "Approved" && to === "Paid" && access.pay);
}

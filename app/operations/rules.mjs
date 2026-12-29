export const roles = ["admin", "hr", "finance", "project-manager", "office-operator", "employee"];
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
    projects: ["admin", "project-manager"].includes(role),
    finance: role === "admin",
  };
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
  if (to === "Changes Requested" || to === "Completed") return manages && from === "In Review";
  if (to === "In Revision") return (manages || assigned) && from === "Changes Requested";
  if (manages) return from !== "Changes Requested" || to === "In Revision";
  return assigned && (
    (["Backlog", "To Do"].includes(from) && to === "In Progress") ||
    (["In Progress", "In Revision"].includes(from) && to === "In Review")
  );
}

export function payrollTransition(from, to, access) {
  return (from === "Draft" && to === "Review" && access.payroll) ||
    (from === "Review" && to === "Approved" && access.people) ||
    (from === "Approved" && to === "Paid" && access.pay);
}

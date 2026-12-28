import { assignments, staffDepartments, reviewSections } from "./employee.mjs";
import { normalizeUsername, usernameAvailable, usernameHelp } from "./username.mjs";
import { employeeId } from "./employee-id.mjs";


const active = { workspaceAccount: true, isActive: true };
const profileFields = ["name", "designation", "additionalDesignation", "department", "departments", "joined", "phone", "address", "emergencyContact"];

export class ProfileError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
function verify(condition, message, status) {
  if (!condition) throw new ProfileError(message, status);
}

function changeSet(profile, input) {
  const changes = {};
  const assignment = assignments(input, profile);
  verify(assignment, "Select a valid department and employee role. A second role must be different.");
  const fields = { ...assignment };
  for (const [key, max] of Object.entries({ name: 120, phone: 40, address: 300, emergencyContact: 300 })) {
    const value = input[key] ?? "";
    verify(typeof value === "string" && value.length <= max, "Invalid or oversized contact field.");
    fields[key] = value.trim();
  }
  verify(fields.name && fields.phone, "Enter your name and phone number.");
  verify(typeof input.joined === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.joined) &&
    Number.isFinite(Date.parse(input.joined)) && new Date(input.joined).toISOString().slice(0, 10) === input.joined, "Choose a valid joining date.");
  fields.joined = input.joined;
  for (const key of profileFields) {
    const old = key === "departments" ? staffDepartments(profile) : profile[key] || "";
    if (JSON.stringify(fields[key]) !== JSON.stringify(old)) changes[key] = fields[key];
  }
  verify(Object.keys(changes).length, "Change at least one field before requesting approval.");
  return changes;
}

export async function requestChange(actor, input, now) {
  const { id, profile, users } = actor;
  const section = input.section;
  verify(profile.workspaceAccount && profile.isActive, "An active employee account is required.", 403);
  verify(reviewSections.includes(section), "Choose a section.");
  verify(typeof input.reason === "string" && input.reason.trim() && input.reason.length <= 300, "Give a reason within 300 characters.");
  const review = { status: "Pending", requestedAt: now, reason: input.reason.trim() };
  if (section === "profile") review.proposed = changeSet(profile, input);
  if (section === "username") {
    const username = normalizeUsername(input.username);
    verify(username, usernameHelp);
    verify(username !== profile.username?.toLowerCase(), "Enter a different username.");
    verify(await usernameAvailable(actor.client.db("decors_digital"), username, id), "This username is already taken.", 409);
    review.proposed = { username };
  }
  const path = "detailReview." + section;
  const blocked = section === "bank" ? ["Pending", "Approved"] : ["Pending"];
  const saved = await users.updateOne({ _id: id, ...active, [path + ".status"]: { $nin: blocked } },
    { $set: { [path]: review, updatedAt: now, updatedBy: id } });
  verify(saved.matchedCount, "A request is already open. Refresh your profile.", 409);
}

export async function decideChange(actor, input, now) {
  const { section, decision, id } = input;
  verify(actor.access.accounts && typeof id === "string" && id !== actor.id, "Only another administrator can review changes.", 403);
  verify(reviewSections.includes(section) && ["Approved", "Declined"].includes(decision), "Choose a valid review decision.");
  const path = "detailReview." + section;
  verify(typeof input.requestedAt === "string" && Number.isFinite(Date.parse(input.requestedAt)), "Refresh this request before reviewing.", 409);
  const filter = { _id: id, ...active, [path + ".status"]: "Pending", [path + ".requestedAt"]: new Date(input.requestedAt) };
  const person = await actor.users.findOne(filter, { projection: { employeeId: 1, joined: 1, [path]: 1 } });
  verify(person, "This request is no longer pending.", 409);
  const proposed = person.detailReview[section].proposed;
  const changes = { [path + ".status"]: decision, [path + ".reviewedAt"]: now, [path + ".reviewedBy"]: actor.id,
    updatedAt: now, updatedBy: actor.id };
  // Never apply fields from the reviewer's POST. Use only the requested values
  // stored on the active account, and match the exact request in the same write.
  if (decision === "Approved" && section === "profile") {
    verify(proposed && Object.keys(proposed).length && Object.keys(proposed).every((name) => profileFields.includes(name)), "Request a new profile review.", 409);
    changes.employeeId = employeeId(person);
    for (const key of profileFields) if (Object.hasOwn(proposed, key)) changes[key] = proposed[key];
    changes[path + ".applied"] = true;
  }
  if (decision === "Approved" && section === "username" && proposed) {
    const username = normalizeUsername(proposed.username);
    verify(username && await usernameAvailable(actor.client.db("decors_digital"), username, id), "That username is no longer available. Decline this request and ask for another.", 409);
    changes.username = username;
    changes.workspaceUsernameKey = username;
    changes[path + ".applied"] = true;
  }
  const saved = await actor.users.updateOne(filter, { $set: changes, $unset: { [path + ".proposed"]: "" } });
  verify(saved.matchedCount, "The request has already been reviewed.", 409);
}

import { noticeScope } from "./announcements.mjs";
import { createHash } from "node:crypto";
import { projectEventFilter } from "./projects.mjs";
import { messageWasRead } from "./messaging.mjs";

// Workspace IDs contain email addresses. Push event IDs must be opaque and URL-safe.
export function reviewEventId(id, section, date) {
  const token = createHash("sha256").update(String(id)).digest("hex").slice(0, 24);
  return "details:" + token + ":" + section + ":" + +date;
}

// Match the same private conversation scope as the message history endpoint.
export async function messageScope(actor, ops) {
  const projects = await ops.projects.find({ deletedAt: { $exists: false }, ...(actor.access.accounts ? {} :
    { $or: [{ manager: actor.id }, { members: actor.id }] }) }, { projection: { _id: 1, client: 1 } }).toArray();
  const rooms = projects.map((project) => project._id);
  const tasks = await ops.tasks.distinct("_id", { deletedAt: { $exists: false }, project: { $in: rooms } });
  return [{ participants: actor.id }, { channel: "team" },
    { channel: "project", room: { $in: rooms } },
    { channel: "client", room: { $in: projects.map((project) => project.client) } },
    { channel: "task", room: { $in: tasks } }];
}

export async function workspaceInbox(actor, ops) {
  const since = new Date(Date.now() - 30 * 86400000);
  const recent = (collection, filter, key = "createdAt", options) => collection.find({
    ...filter, [key]: { $gte: since },
  }, options).sort({ [key]: -1, _id: -1 }).limit(25).toArray();
  const team = { user: { $ne: actor.id } };
  const scope = await messageScope(actor, ops);
  const [registrations, attendance, requests, time, messages, decisions, seen, messageMarks] = await Promise.all([
    actor.access.people ? recent(actor.users, { workspaceAccount: true, registrationStatus: "pending" }) : [],
    actor.access.people ? recent(ops.attendance, team, "checkIn") : [],
    actor.access.people ? recent(ops.requests, { ...team, status: "Pending" }) : [],
    actor.access.accounts ? recent(ops.time_entries, { ...team, status: "Pending" }) : [],
    recent(ops.messages, { $or: scope, sender: { $ne: actor.id } }, "createdAt", { projection: { sender: 1, senderName: 1, participants: 1, channel: 1, room: 1, body: 1, important: 1, mentions: 1, "attachment.name": 1, createdAt: 1 } }),
    recent(ops.requests, { user: actor.id, status: { $in: ["Approved", "Rejected"] } }, "updatedAt"),
    ops.inbox.findOne({ _id: actor.id }),
    ops.message_reads.find({ user: actor.id }).toArray(),
  ]);
  const detailFilter = actor.access.accounts
    ? { $or: ["username", "profile", "bank"].map((section) => ({ ["detailReview." + section + ".status"]: "Pending" })) }
    : { _id: actor.id };
  const [detailAccounts, salaryEmails, announcements, projectEvents] = await Promise.all([
    actor.users.find({ workspaceAccount: true, isActive: true, ...detailFilter },
      { projection: { name: 1, detailReview: 1 } }).limit(100).toArray(),
    recent(ops.payroll, { user: actor.id, delivery: "Sent" }, "sentAt"),
    recent(ops.announcements, noticeScope(actor)),
    recent(ops.project_events, projectEventFilter(actor, scope.find((clause) => clause.channel === "project").room.$in)),
  ]);
  const detailEvents = detailAccounts.flatMap((person) => ["username", "profile", "bank"].flatMap((section) => {
    const review = person.detailReview?.[section];
    const date = actor.access.accounts ? review?.requestedAt : review?.reviewedAt;
    if (!date || date < since || (actor.access.accounts && review.status !== "Pending")) return [];
    const label = section === "profile" ? "Profile" : section === "bank" ? "Banking details" : "Username";
    return [{ id: reviewEventId(person._id, section, date), date,
      title: actor.access.accounts ? person.name + " requested a change" : label + " change " + review.status.toLowerCase(),
      detail: label, tab: actor.access.accounts ? "People" : "Profile", important: true }];
  }));
  const names = new Map((await actor.users.find({ _id: { $in: [...new Set([...attendance, ...requests, ...time].map((entry) => entry.user))] } },
    { projection: { name: 1 } }).toArray()).map((person) => [person._id, person.name]));
  const name = (id) => names.get(id) || "Team member";
  return [
    ...detailEvents,
    ...projectEvents.filter((event) => !event.subject?.startsWith("task:") || scope.find((clause) => clause.channel === "task").room.$in.includes(event.subject.slice(5))).map((event) => ({ id: "project-event:" + event._id, date: event.createdAt, title: event.title,
      detail: event.detail, tab: "Projects", subject: event.subject, important: true })),
    ...announcements.map((item) => ({ id: "announcement:" + item._id, date: item.createdAt, title: item.title, detail: "Office announcement", tab: "Announcements", important: true })),
    ...salaryEmails.map((item) => ({ id: "salary-email:" + item._id, date: item.sentAt, title: "Salary invoice emailed",
      detail: item.period, tab: "Payroll", important: true })),
    ...registrations.map((i) => ({ id: "reg:" + i._id + (i.emailVerifiedAt ? ":verified" : ""), date: i.emailVerifiedAt || i.createdAt, title: i.name + " registered",
      detail: i.emailVerifiedAt ? "Email verified · ready for review" : "Awaiting email confirmation", tab: "People", important: true })),
    ...attendance.map((i) => ({ id: "in:" + i._id, date: i.checkIn, title: name(i.user) + " checked in",
      detail: i.status, tab: "Attendance", subject: i.user, important: i.status === "Late" })),
    ...requests.map((i) => ({ id: "req:" + i._id, date: i.createdAt, title: i.type + " request",
      detail: name(i.user) + " · " + (i.start || i.type), tab: i.type === "Requisition" ? "Requisition" : "Requests", important: true })),
    ...time.map((i) => ({ id: "time:" + i._id, date: i.createdAt, title: "Manual time entry",
      detail: name(i.user) + " · " + i.title, tab: "Time", important: true })),
    ...messages.map((i) => ({
      id: (i.participants ? "dm:" : "message:") + i._id, date: i.createdAt,
      title: (i.important === true ? "Important · " : "") + (i.mentions?.recipients?.some((person) => person.id === actor.id) ? i.senderName + (i.mentions.all ? " mentioned everyone" : " mentioned you") : "Message from " + i.senderName),
      detail: i.body?.slice(0, 140) || (i.attachment?.name ? "Attachment: " + i.attachment.name : "New message"),
      tab: "Messages", subject: i.participants ? "direct:" + i.sender : i.channel === "team" ? "team" : i.channel + ":" + i.room,
      important: i.important === true || Boolean(i.mentions?.recipients?.some((person) => person.id === actor.id)),
      highlighted: i.important === true, read: messageWasRead(i, messageMarks),
    })),
    ...decisions.map((i) => ({ id: "decision:" + i._id + ":" + i.status, date: i.updatedAt,
      title: i.type + " request " + i.status.toLowerCase(), detail: i.start || i.type, tab: i.type === "Requisition" ? "Requisition" : "Requests", important: true })),
  ].sort((a, b) => +b.date - +a.date).slice(0, 100)
    .map((item) => ({ ...item, read: Boolean(item.read) || +item.date <= +(seen?.readThrough || 0) || (seen?.events || []).includes(item.id) }));
}

export async function markInboxRead(actor, ops, target) {
  const entries = await workspaceInbox(actor, ops);
  const events = entries.filter((item) => !item.read && (target === "all" || item.id === target)).map((item) => item.id);
  if (!events.length) return;
  await ops.inbox.updateOne({ _id: actor.id }, [
    { $set: { events: { $slice: [{ $concatArrays: [
      { $setDifference: [{ $ifNull: ["$events", []] }, { $literal: events }] },
      { $literal: events },
    ] }, -250] } } },
  ], { upsert: true });
}

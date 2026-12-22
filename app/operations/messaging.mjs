// These keys are also used by the conversation rail. Preserve colons inside IDs.
export function threadKey(channel, room) {
  return channel === "team" ? "team" : channel + ":" + room;
}
export function splitThread(key) {
  if (key === "team") return { channel: "team", room: "" };
  const index = typeof key === "string" ? key.indexOf(":") : -1;
  if (index < 1) return null;
  const channel = key.slice(0, index), room = key.slice(index + 1);
  return ["direct", "project", "client", "task"].includes(channel) && room ? { channel, room } : null;
}
export function messageThread(message) {
  return message.participants ? threadKey("direct", message.sender) : threadKey(message.channel, message.room);
}
export function messageReadClauses(actorId, marks) {
  return marks.map((mark) => ({
    ...(mark.channel === "direct" ? { participants: actorId, sender: mark.room } :
      mark.channel === "team" ? { channel: "team" } : { channel: mark.channel, room: mark.room }),
    createdAt: { $lte: mark.through },
  }));
}
export function messageWasRead(message, marks) {
  const key = messageThread(message);
  return marks.some((mark) => threadKey(mark.channel, mark.room) === key && +new Date(message.createdAt) <= +new Date(mark.through));
}
export function readMark(actorId, channel, room, through) {
  return { updateOne: {
    filter: { _id: JSON.stringify([actorId, channel, room]) },
    update: { $max: { through }, $setOnInsert: { user: actorId, channel, room } },
    upsert: true,
  } };
}
export async function unreadConversations(actorId, ops, scope, marks) {
  const read = messageReadClauses(actorId, marks);
  // Group only incoming messages in authorized rooms. No per-room polling or
  // arbitrary limit on unread totals; counts disappear using persisted marks.
  const grouped = await ops.messages.aggregate([
    { $match: { sender: { $ne: actorId }, $or: scope, ...(read.length ? { $nor: read } : {}) } },
    { $group: {
      _id: { channel: { $ifNull: ["$channel", "direct"] }, room: { $cond: [
        { $eq: [{ $ifNull: ["$channel", "direct"] }, "direct"] }, "$sender",
        { $cond: [{ $eq: ["$channel", "team"] }, "", "$room"] }
      ] } },
      count: { $sum: 1 }, through: { $max: "$createdAt" }, senderName: { $first: "$senderName" }
    } },
  ]).toArray();
  return grouped.filter((row) => row._id.channel === "team" || typeof row._id.room === "string");
}

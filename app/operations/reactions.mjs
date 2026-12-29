// The picker and the server accept the same stable keys. No reactor IDs
// or storage paths belong in the conversation payload.
export const reactions = [
  ["like", "Like", 0x1f44d],
  ["love", "Love", 0x2764, 0xfe0f],
  ["laugh", "Laugh", 0x1f602],
  ["celebrate", "Celebrate", 0x1f389],
  ["thanks", "Thanks", 0x1f64f],
  ["seen", "Acknowledged", 0x2705],
];

const allowed = new Set(reactions.map(([key]) => key));

export function reactionUpdate(user, value) {
  if (value !== null && !allowed.has(value)) return null;
  const path = "reactions." + Buffer.from(user).toString("base64url");
  return value === null ? { $unset: { [path]: "" } } : { $set: { [path]: value } };
}

export function messageView({ reactions: votes, ...message }, user) {
  const viewer = Buffer.from(user).toString("base64url");
  const counts = {};
  let mine = null;
  for (const [key, value] of Object.entries(votes || {})) {
    if (!allowed.has(value)) continue;
    counts[value] = (counts[value] || 0) + 1;
    if (key === viewer) mine = value;
  }
  return { ...message, reactions: { counts, mine } };
}

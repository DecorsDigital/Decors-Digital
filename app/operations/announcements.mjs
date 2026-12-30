// No target field means a legacy or explicit company-wide notice. An empty
// selection must never turn a private message into a broadcast.
export function noticeScope(actor) {
  return { $or: [{ audience: { $exists: false } }, { audience: actor.id },
    ...(actor.access.accounts ? [{ createdBy: actor.id }] : [])] };
}

export function noticeAudience(input) {
  if ((input.audience === "everyone" && !input.recipients?.length) || (input.audience === undefined && input.recipients === undefined)) return [];
  if (input.audience !== "selected" || !Array.isArray(input.recipients) || !input.recipients.length ||
      input.recipients.length > 200 || input.recipients.some((value) => typeof value !== "string" || !value.trim() || value.length > 160)) return null;
  return [...new Set(input.recipients)];
}

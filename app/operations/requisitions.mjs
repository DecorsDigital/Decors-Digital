export const requisitionStatuses = ["Pending", "Approved", "Rejected"];
export const pageSize = 25;

export function requisitionScope(actor) {
  return { type: "Requisition", ...(!actor.access.people ? { user: actor.id } : {}) };
}
export function decisionFilter(id, reviewer) {
  return { _id: id, status: "Pending", user: { $ne: reviewer } };
}

// Scope before paging. Unrelated time-off and attendance requests must never
// push a pending requisition out of the review queue.
export async function listRequisitions(actor, requests, status, page) {
  const filter = requisitionScope(actor);
  const [counts, items] = await Promise.all([
    requests.aggregate([{ $match: filter }, { $group: { _id: "$status", total: { $sum: 1 } } }]).toArray(),
    requests.find({ ...filter, ...(status ? { status } : {}) }).sort({ createdAt: -1, _id: -1 })
      .skip(page * pageSize).limit(pageSize).toArray(),
  ]);
  const totals = Object.fromEntries(requisitionStatuses.map((s) => [s, counts.find((row) => row._id === s)?.total || 0]));
  return { items, totals, count: status ? totals[status] : counts.reduce((n, row) => n + row.total, 0) };
}

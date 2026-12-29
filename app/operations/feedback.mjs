export const feedbackCategories = [
  { id: "culture", label: "Work culture", icon: "People", prompt: "Respect, inclusion and support in the workplace." },
  { id: "collaboration", label: "Team collaboration", icon: "Collaboration", prompt: "Communication, coordination and support across the team." },
  { id: "meal", label: "Meal quality", icon: "Meals", prompt: "Taste, freshness, portion size and variety." },
];
export const mealDays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
export function shiftDay(day, offset) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export function weekStart(day) {
  return shiftDay(day, -new Date(day + "T00:00:00Z").getUTCDay());
}
export function menuDays(day) {
  const start = weekStart(day);
  return mealDays.map((label, index) => ({ label, day: shiftDay(start, index) }));
}
export function isMealDay(day) { return new Date(day + "T00:00:00Z").getUTCDay() < 5; }
export function validScore(score) { return Number.isInteger(score) && score >= 1 && score <= 5; }
export function feedbackPeriod(category, today) { return category === "meal" ? today : today.slice(0, 7); }
export function feedbackSubmitted(profile, category, today) {
  const period = feedbackPeriod(category, today);
  return profile.feedbackPeriods?.[category] === period || (category === "culture" && profile.lastRatingMonth === period);
}
export function mentionAll(body) { return /(^|\s)@all(?=$|\s|[.,!?;:])/i.test(body || ""); }
export function mentionedName(body, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(^|\\s)@" + escaped + "(?=$|\\s|[.,!?;:])", "i").test(body || "");
}
export function mentionRecipients(body, ids, candidates, channel) {
  const selected = new Set(Array.isArray(ids) ? ids : []);
  const all = channel !== "direct" && mentionAll(body);
  return { all, recipients: candidates.filter((person) => all || (selected.has(person._id) && mentionedName(body, person.name))).map(({ _id, name }) => ({ id: _id, name })) };
}

// Show participation immediately. Do not send scores or suggestions from a
// small group to the browser, even when the viewer is an administrator.
export const mealPrivacyMinimum = 3;
export async function mealManagementFeedback(access, ops) {
  if (!access.manageMeals) return null;
  const groups = await ops.feedback.aggregate([
    { $match: { category: "meal" } },
    { $group: { _id: "$period", count: { $sum: 1 }, average: { $avg: "$score" } } },
    { $sort: { _id: -1 } },
    { $limit: 30 },
  ]).toArray();
  const rows = groups.map(({ _id, count, average }) => ({
    period: _id, count, average: count >= mealPrivacyMinimum ? average : null,
  }));
  const periods = rows.filter((row) => row.count >= mealPrivacyMinimum).map((row) => row.period);
  const comments = periods.length ? await ops.feedback.find({
    category: "meal", period: { $in: periods }, comment: { $ne: "" },
  }, { projection: { _id: 0, period: 1, comment: 1 } }).limit(300).toArray() : [];
  return { rows, comments };
}

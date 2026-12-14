export const countryCodes = [
  ["+880", "Bangladesh"], ["+91", "India"], ["+92", "Pakistan"], ["+44", "United Kingdom"],
  ["+1", "United States / Canada"], ["+971", "United Arab Emirates"], ["+966", "Saudi Arabia"],
  ["+65", "Singapore"], ["+60", "Malaysia"], ["+61", "Australia"], ["+49", "Germany"],
];

export function strongPassword(value) {
  return typeof value === "string" && value.length >= 8 && new TextEncoder().encode(value).length <= 72 &&
    /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value) && /[^A-Za-z0-9\s]/.test(value);
}

export function attendanceDay({ day, today, entry, leave, joined, workingDays, targetHours = 7 }) {
  if (leave) return "Leave";
  if (entry?.status === "Late") return "Late";
  if (entry) {
    const hours = entry.checkOut ? (Date.parse(entry.checkOut) - Date.parse(entry.checkIn)) / 3600000 : 0;
    return hours >= targetHours ? "Fulfilled" : "Short or open";
  }
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  return day < today && joined && day >= joined && workingDays?.includes(weekday) ? "Absent" : "No record";
}

export function minutes(value) {
  if (typeof value !== "string" || !/^\d{1,4}(\.\d{1,2})?$/.test(value)) return null;
  const result = Math.round(Number(value) * 60);
  return result > 0 && result <= 60000 ? result : null;
}

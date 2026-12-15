import { createHash } from "node:crypto";

export function employeeId(profile) {
  const joined = /^\d{4}-\d{2}-\d{2}$/.test(profile.joined) ? profile.joined.replaceAll("-", "") : "00000000";
  const suffix = createHash("sha256").update(String(profile._id)).digest("hex").slice(0, 12).toUpperCase();
  return profile.employeeId || "DW-" + joined + "-" + suffix;
}

export function salaryInvoiceNumber(day, number) {
  return "PS-" + day.split("-").reverse().join("-") + "-" + number;
}

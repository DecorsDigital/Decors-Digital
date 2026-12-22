import { dhakaDate, firstAttendanceCorrectionDay } from "./rules.mjs";

export class AttendanceCorrectionError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function eligibleAttendanceDay(day, today) {
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day &&
    day >= firstAttendanceCorrectionDay(today) && day <= today;
}

export function correctionDay(item, day, today) {
  if (!eligibleAttendanceDay(day, today)) throw new AttendanceCorrectionError("Choose a date within the last eight calendar days, including today.");
  if (item.start && item.start !== day) throw new AttendanceCorrectionError("Use the date requested by the employee.");
  return day;
}

export function manualAttendanceTimes(day, checkInValue, checkOutValue, now) {
  const parseTime = (value) => {
    if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) throw new AttendanceCorrectionError("Enter a valid Dhaka time.");
    return new Date(day + "T" + value + "+06:00");
  };
  if (!eligibleAttendanceDay(day, dhakaDate(now))) throw new AttendanceCorrectionError("Choose a date within the last eight calendar days, including today.");
  const checkIn = parseTime(checkInValue);
  const checkOut = checkOutValue ? parseTime(checkOutValue) : null;
  if (checkOut && checkOut < checkIn) throw new AttendanceCorrectionError("Check-out must be at or after check-in.");
  if (checkIn > now || (checkOut && checkOut > now)) throw new AttendanceCorrectionError("Attendance times cannot be in the future.");
  return { checkIn, checkOut };
}

export function attendanceRevision(entry) {
  if (!entry) return "";
  const iso = (value) => value == null ? null : new Date(value).toISOString();
  return JSON.stringify([iso(entry.updatedAt || entry.createdAt), iso(entry.checkIn), iso(entry.checkOut)]);
}

export function correctionRequestFilter(requestId, reviewer) {
  return { _id: requestId, type: "Attendance correction", status: "Pending", user: { $ne: reviewer } };
}

// Called inside a MongoDB transaction. The request itself is the authority for
// the employee and (for new requests) the attendance date.
export async function saveCorrection({ ops, item, reviewer, day, version, times, status, decision, now, session }) {
  const identity = { _id: day + ":" + item.user, user: item.user, day };
  const current = await ops.attendance.findOne(identity, { session });
  if (typeof version !== "string" || attendanceRevision(current) !== version) {
    throw new AttendanceCorrectionError("Attendance changed since you opened this request. Reload the attendance record and try again.", 409);
  }
  if (current?.checkOut && !times.checkOut) {
    throw new AttendanceCorrectionError("An existing check-out cannot be removed through this request. Keep or correct its time.");
  }
  const change = { ...times, status, source: "manual", correctionRequestId: item._id, updatedAt: now, updatedBy: reviewer };
  if (current) {
    const saved = await ops.attendance.updateOne(identity, { $set: change }, { session });
    if (!saved.matchedCount) throw new AttendanceCorrectionError("Attendance changed while saving. Reload and try again.", 409);
  } else {
    await ops.attendance.insertOne({ ...identity, ...change, createdAt: now, createdBy: reviewer }, { session });
  }
  const result = await ops.requests.updateOne(correctionRequestFilter(item._id, reviewer), {
    $set: {
      status: "Approved", decision, start: day, end: day, updatedAt: now, updatedBy: reviewer,
      manualAttendance: {
        day, ...times, status, source: "manual", reviewer,
        previous: current ? { checkIn: current.checkIn, checkOut: current.checkOut ?? null, status: current.status } : null,
      },
    },
  }, { session });
  if (!result.modifiedCount) throw new AttendanceCorrectionError("The request was already reviewed.", 409);
}

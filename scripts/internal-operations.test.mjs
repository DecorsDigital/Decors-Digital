import test from "node:test";
import assert from "node:assert/strict";
import { canClock, requestIp } from "../app/operations/office-network.mjs";
import { dhakaDate, firstAttendanceCorrectionDay, payrollTransition, permissions, taskTransition } from "../app/operations/rules.mjs";

test("attendance day rolls over at Dhaka midnight", () => {
  assert.equal(dhakaDate(new Date("2026-12-09T17:59:59Z")), "2026-12-09");
  assert.equal(dhakaDate(new Date("2026-12-09T18:00:00Z")), "2026-12-10");
});

test("attendance corrections include today and the previous seven Dhaka calendar dates", () => {
  assert.equal(firstAttendanceCorrectionDay("2027-01-03"), "2026-12-27");
  assert.equal(firstAttendanceCorrectionDay(dhakaDate(new Date("2026-12-09T18:00:00Z"))), "2026-12-03");
});

test("employees may submit their own task but may not verify it", () => {
  assert.equal(taskTransition("To Do", "In Progress", false, true), true);
  assert.equal(taskTransition("In Progress", "In Review", false, true), true);
  assert.equal(taskTransition("In Progress", "In Review", false, false), false);
  assert.equal(taskTransition("In Review", "Completed", false, true), false);
  assert.equal(taskTransition("In Review", "Completed", true, false), true);
  assert.equal(taskTransition("To Do", "Completed", true, false), false);
});

test("payroll transitions require the applicable role and preserve ordering", () => {
  assert.equal(payrollTransition("Draft", "Review", permissions("finance")), true);
  assert.equal(payrollTransition("Review", "Approved", permissions("finance")), false);
  assert.equal(payrollTransition("Review", "Approved", permissions("hr")), true);
  assert.equal(payrollTransition("Approved", "Paid", permissions("hr")), false);
  assert.equal(payrollTransition("Approved", "Paid", permissions("finance")), true);
  assert.equal(payrollTransition("Paid", "Draft", permissions("admin")), false);
});

test("project managers and employees have no payroll administration", () => {
  for (const role of ["project-manager", "employee"]) {
    assert.equal(permissions(role).payroll, false);
    assert.equal(permissions(role).people, false);
  }
});

import { attendanceDay, minutes, strongPassword } from "../app/operations/activity.mjs";

test("attendance colors distinguish fulfillment, late arrival, leave, and scheduled absence", () => {
  const options = {
    day: "2026-12-07", today: "2026-12-09", joined: "2026-11-01", workingDays: [1],
    entry: { status: "Present", checkIn: "2026-12-07T03:00:00Z", checkOut: "2026-12-07T10:00:00Z" },
  };
  assert.equal(attendanceDay(options), "Fulfilled");
  assert.equal(attendanceDay({ ...options, entry: { ...options.entry, status: "Late" } }), "Late");
  assert.equal(attendanceDay({ ...options, leave: true }), "Leave");
  assert.equal(attendanceDay({ ...options, entry: null }), "Absent");
  assert.equal(attendanceDay({ ...options, entry: null, workingDays: [] }), "No record");
});

test("minimum-length registration passwords need all character categories", () => {
  assert.equal(strongPassword("Demo#123"), true);
  assert.equal(strongPassword("Demo1234"), false);
  assert.equal(strongPassword("De#1234"), false);
  assert.equal(strongPassword("a".repeat(72) + "A1!"), false);
});

test("decimal hours are stored as minutes", () => {
  assert.equal(minutes("1.25"), 75);
  assert.equal(minutes("0"), null);
  assert.equal(minutes("-7"), null);
});

test("Hostinger attendance requires matching proxy IPs and the configured office IP", () => {
  const hostname = "cultured-magenta-boar-43.hostingersite.com";
  const office = "182.48.93.72";
  const outside = "192.0.2.12";
  const policy = { enabled: true, ips: [office] };
  const request = (realIp, forwarded, host = hostname) => new Request(`https://${host}/api/admin/operations/`, {
    headers: { "x-real-ip": realIp, "x-forwarded-for": forwarded },
  });

  assert.equal(canClock(policy, requestIp(request(office, `${outside}, ${office}`), false)), true);
  assert.equal(canClock(policy, requestIp(request(outside, `${office}, ${outside}`), false)), false);
  assert.equal(requestIp(request(office, outside), false), null);
  assert.equal(requestIp(request(office, office, "decorsdigital.com"), false), office);
  assert.equal(requestIp(request(office, office, "unconfigured.example"), false), null);
  assert.equal(requestIp(request(outside, office), true), office);
});

test("employee IDs are stable for existing signup records and preserve assigned IDs", async () => {
  const { employeeId } = await import("../app/operations/employee-id.mjs");
  const profile = { _id: "ops:employee@example.test", joined: "2026-12-14" };
  const identifier = employeeId(profile);
  assert.match(identifier, /^DW-20261214-[0-9A-F]{12}$/);
  assert.notEqual(identifier, employeeId({ ...profile, _id: "ops:other@example.test" }));
  assert.equal(identifier, employeeId({ ...profile, joined: "2027-01-01", employeeId: identifier }));
});

import { duplicateUsername, normalizeUsername, usernameAvailable, usernameHelp } from "../../../operations/username.mjs";
import { assignments } from "../../../operations/employee.mjs";
import { employeeId } from "../../../operations/employee-id.mjs";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import clientPromise from "../../../utils/mongodb";

import { countryCodes, strongPassword } from "../../../operations/activity.mjs";
import { employeeConfirmationMail, sendWorkspaceMail } from "../../../operations/mail";

const reply = (message, status) => Response.json({ message }, { status });
const submitted = "Check your inbox and Spam for a confirmation link. If you already have a workspace account, sign in with your existing credentials. If you previously registered, you can request another link to recover your pending signup.";
const limits = { name: 120, email: 160, phone: 40, designation: 120, department: 120, joined: 10 };

export async function POST(request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return reply("Open the registration form directly.", 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply("Send JSON.", 415);
  let data;
  try {
    const body = await request.text();
    if (body.length > 5000) return reply("The form is too large.", 413);
    data = JSON.parse(body);
  } catch {
    return reply("Check the form and try again.", 400);
  }

  const profile = {};
  for (const [key, limit] of Object.entries(limits)) {
    const value = typeof data?.[key] === "string" ? data[key].trim() : "";
    if (!value || value.length > limit) return reply("Complete all required fields.", 400);
    profile[key] = value;
  }
  const assignment = assignments({ ...data, department: profile.department, designation: profile.designation });
  if (!assignment) return reply("Select a department and employee role.", 400);
  Object.assign(profile, assignment);
  const email = profile.email.toLowerCase();
  const username = normalizeUsername(data.username);
  if (!username) return reply(usernameHelp, 400);
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) return reply("Enter a valid work email.", 400);
  const date = new Date(profile.joined + "T00:00:00.000Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(profile.joined) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== profile.joined) {
    return reply("Enter a valid joining date.", 400);
  }
  if (!strongPassword(data.password)) {
    return reply("Use 8 or more characters with uppercase, lowercase, a number, and a special character.", 400);
  }
  if (!countryCodes.some(([code]) => code === data.countryCode) || !/^[0-9 ()-]+$/.test(profile.phone)) {
    return reply("Choose a country code and enter a valid phone number.", 400);
  }
  profile.phone = data.countryCode + profile.phone.replace(/[^0-9]/g, "").replace(/^0+/, "");
  if (!/^\+[1-9][0-9]{7,14}$/.test(profile.phone)) return reply("Enter a valid phone number.", 400);
  for (const key of ["address", "emergencyContact"]) {
    if (typeof data[key] === "string") profile[key] = data[key].trim().slice(0, 300);
  }

  try {
    const db = (await clientPromise).db("decors_digital");
    const now = new Date();
    const hour = Math.floor(+now / 3600000);
    const source = request.headers.get("x-vercel-forwarded-for") || email;
    const digest = createHash("sha256").update(source).digest("hex");
    const rate = await db.collection("ops_login_attempts").findOneAndUpdate(
      { _id: "registration:" + hour + ":" + digest },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((hour + 2) * 3600000) } },
      { upsert: true, returnDocument: "after" },
    );
    if (rate.value.count > 10) return reply("Too many registration attempts. Try again later.", 429);

    const users = db.collection("users");
    const filter = { $or: [{ email }, { username: email }] };
    const matching = { collation: { locale: "en", strength: 2 } };
    if (email === process.env.ADMIN_USERNAME?.trim().toLowerCase() ||
        await db.collection("admins").findOne(filter, { ...matching, projection: { _id: 1 } })) return reply(submitted, 202);

    const existing = await users.findOne(filter, matching);
    const token = randomBytes(32).toString("hex");
    const verification = {
      confirmationHash: createHash("sha256").update(token).digest("hex"),
      confirmationExpiresAt: new Date(+now + 86400000),
    };
    let recovery = false;
    if (existing) {
      if (!existing.workspaceAccount || typeof existing.password !== "string") return reply(submitted, 202);
      const matches = await bcrypt.compare(data.password, existing.password);
      if (existing.registrationStatus === "pending" && existing.emailVerifiedAt && matches) {
        return reply("Your email is already confirmed. HR still needs to approve your account.", 202);
      }
      if (existing.isActive === true && matches) return reply("Your account is already active. Sign in with your existing credentials.", 202);
      if (existing.registrationStatus !== "pending" || existing.emailVerifiedAt || existing.isActive !== false) return reply(submitted, 202);
      recovery = !matches || existing.confirmationRequiresPassword === true;
      const updated = await users.updateOne({
        _id: existing._id, registrationStatus: "pending", isActive: false, emailVerifiedAt: { $exists: false },
        $or: [{ confirmationRequestedAt: { $exists: false } }, { confirmationRequestedAt: { $lt: new Date(+now - 60000) } }],
      }, { $set: { ...verification, confirmationRequiresPassword: recovery, confirmationRequestedAt: now } });
      if (!updated.matchedCount) return reply(submitted, 202);
    } else {
      if (!await usernameAvailable(db, username)) return reply("That username is already taken. Choose another.", 409);
      await users.insertOne({
        ...profile, _id: "ops:" + email, employeeId: employeeId({ ...profile, _id: "ops:" + email }), username, workspaceUsernameKey: username, email,
        password: await bcrypt.hash(data.password, 12),
        workspaceAccount: true, role: "user", workspaceRole: "employee",
        isActive: false, registrationStatus: "pending", createdAt: now, confirmationRequestedAt: now, ...verification,
      });
    }
    try {
      const delivery = await sendWorkspaceMail({ to: email, ...employeeConfirmationMail(token, recovery) });
      if (!delivery.accepted?.length) throw Object.assign(new Error("Email not accepted"), { code: "NOT_ACCEPTED" });
      console.info("Employee confirmation accepted by mail provider");
    } catch (error) {
      console.warn("Employee confirmation mail failed", error.code || error.name, error.responseCode);
      return reply("The confirmation email could not be sent. Submit the form again using the same email and password.", 503);
    }
    return reply(submitted, 202);
  } catch (error) {
    if (duplicateUsername(error)) return reply("That username is already taken. Choose another.", 409);
    if (error.code === 11000) return reply(submitted, 202);
    console.error("Employee registration failed", error.name);
    return reply("Registration is temporarily unavailable.", 503);
  }
}

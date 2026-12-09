import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import clientPromise from "../../../utils/mongodb";

const reply = (message, status) => Response.json({ message }, { status });
const submitted = "If the address is eligible, HR will review your registration. You can sign in once your account is approved.";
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
  const email = profile.email.toLowerCase();
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) return reply("Enter a valid work email.", 400);
  const date = new Date(profile.joined + "T00:00:00.000Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(profile.joined) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== profile.joined) {
    return reply("Enter a valid joining date.", 400);
  }
  if (typeof data.password !== "string" || data.password.length < 12 || Buffer.byteLength(data.password) > 72) {
    return reply("Use a password of at least 12 characters and no more than 72 bytes.", 400);
  }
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
    if (email === process.env.ADMIN_USERNAME?.toLowerCase() ||
        await users.findOne(filter, { projection: { _id: 1 } }) ||
        await db.collection("admins").findOne(filter, { projection: { _id: 1 } })) return reply(submitted, 202);

    await users.insertOne({
      ...profile, _id: "ops:" + email, username: email, email,
      password: await bcrypt.hash(data.password, 12),
      workspaceAccount: true, role: "user", workspaceRole: "employee",
      isActive: false, registrationStatus: "pending", createdAt: now,
    });
    return reply(submitted, 202);
  } catch (error) {
    if (error.code === 11000) return reply(submitted, 202);
    console.error("Employee registration failed", error.name);
    return reply("Registration is temporarily unavailable.", 503);
  }
}

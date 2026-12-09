import { createHash, randomBytes } from "node:crypto";
import clientPromise from "../../../utils/mongodb";
import { sendWorkspaceMail, workspaceOrigin } from "../../../operations/mail";

const reply = (message, status) => Response.json({ message }, { status });
const accepted = "If an unconfirmed employee registration exists for this address, check your inbox for a recovery link. If you already have an active account, sign in.";

export async function POST(request) {
  if (request.headers.get("sec-fetch-site") === "cross-site" ||
      !request.headers.get("content-type")?.startsWith("application/json")) return reply("Open the resend form directly.", 403);

  let email;
  try {
    const raw = await request.text();
    if (raw.length > 1000) return reply("Enter a valid work email.", 400);
    const input = JSON.parse(raw)?.email;
    email = typeof input === "string" ? input.trim().toLowerCase() : "";
  } catch {
    return reply("Enter a valid work email.", 400);
  }
  if (email.length > 160 || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) return reply("Enter a valid work email.", 400);

  try {
    const db = (await clientPromise).db("decors_digital");
    const now = new Date();
    const hour = Math.floor(+now / 3600000);
    const sender = request.headers.get("x-vercel-forwarded-for") || "unknown";
    const source = createHash("sha256").update(sender).digest("hex");
    const rate = await db.collection("ops_login_attempts").findOneAndUpdate(
      { _id: "employee-resend:" + hour + ":" + source },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((hour + 2) * 3600000) } },
      { upsert: true, returnDocument: "after" },
    );
    if (rate.value.count > 10) return reply("Too many requests. Try again later.", 429);

    const token = randomBytes(32).toString("hex");
    const confirmationHash = createHash("sha256").update(token).digest("hex");
    const users = db.collection("users");
    const pending = await users.updateOne({
      _id: "ops:" + email, workspaceAccount: true, workspaceRole: "employee", registrationStatus: "pending",
      isActive: false, emailVerifiedAt: { $exists: false },
      $or: [{ confirmationRequestedAt: { $exists: false } }, { confirmationRequestedAt: { $lt: new Date(+now - 300000) } }],
    }, { $set: {
      confirmationHash, confirmationRequiresPassword: true,
      confirmationRequestedAt: now, confirmationExpiresAt: new Date(+now + 86400000),
    } });
    if (!pending.matchedCount) {
      const account = await users.findOne({ _id: "ops:" + email }, {
        projection: { workspaceAccount: 1, workspaceRole: 1, registrationStatus: 1, isActive: 1, emailVerifiedAt: 1, confirmationRequestedAt: 1 },
      });
      const match = { $or: [{ email }, { username: email }] };
      const lookup = { collation: { locale: "en", strength: 2 }, projection: { _id: 1 } };
      let reason = "no-registration";
      if (account?.isActive) reason = "active-account";
      else if (account?.emailVerifiedAt) reason = "already-confirmed";
      else if (account?.confirmationRequestedAt >= new Date(+now - 300000)) reason = "cooldown";
      else if (account) reason = "registration-ineligible";
      else if (await db.collection("admins").findOne(match, lookup) ||
          email === process.env.ADMIN_USERNAME?.trim().toLowerCase()) reason = "administrator-account";
      else if (await users.findOne(match, lookup)) reason = "existing-user";
      console.info("Employee confirmation resend skipped:", reason);
      return reply(accepted, 202);
    }

    try {
      const delivery = await sendWorkspaceMail({
        to: email, subject: "Confirm your Decors Digital work email",
        text: "Set a new password and confirm your work email using the link below. The link expires in 24 hours. If you did not request this email, you can ignore it.\n\n" +
          workspaceOrigin() + "/admin/auth/employee-confirm/#recover/" + token,
      });
      if (!delivery.accepted?.length) throw Object.assign(new Error("Recipient was not accepted"), { code: "NOT_ACCEPTED" });
      console.info("Employee confirmation resend accepted by mail provider");
    } catch (error) {
      await users.updateOne({ _id: "ops:" + email, confirmationHash }, { $unset: { confirmationRequestedAt: "" } });
      console.warn("Employee confirmation resend mail failed", error.code || error.name, error.responseCode);
      return reply("The mail provider could not send the link. Try again later.", 503);
    }
    return reply(accepted, 202);
  } catch (error) {
    console.warn("Employee confirmation resend failed", error.name);
    return reply("Confirmation requests are temporarily unavailable.", 503);
  }
}

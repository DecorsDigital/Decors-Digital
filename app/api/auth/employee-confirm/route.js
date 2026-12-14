import bcrypt from "bcryptjs";
import { strongPassword } from "../../../operations/activity.mjs";
import { createHash } from "node:crypto";
import clientPromise from "../../../utils/mongodb";

export async function POST(request) {
  let token, password;
  try {
    if (!request.headers.get("content-type")?.startsWith("application/json") ||
        request.headers.get("sec-fetch-site") === "cross-site") return Response.json({ message: "Invalid confirmation request." }, { status: 403 });
    const raw = await request.text();
    if (raw.length > 1000) return Response.json({ message: "Invalid confirmation link." }, { status: 400 });
    ({ token, password } = JSON.parse(raw) || {});
  } catch {
    return Response.json({ message: "Invalid confirmation link." }, { status: 400 });
  }
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return Response.json({ message: "Invalid confirmation link." }, { status: 400 });
  }
  try {
    const now = new Date();
    const users = (await clientPromise).db("decors_digital").collection("users");
    const query = {
      workspaceAccount: true, registrationStatus: "pending", isActive: false,
      confirmationHash: createHash("sha256").update(token).digest("hex"),
      confirmationExpiresAt: { $gt: now },
    };
    const pending = await users.findOne(query, { projection: { confirmationRequiresPassword: 1 } });
    if (pending?.confirmationRequiresPassword && !strongPassword(password)) {
      return Response.json({ message: "Set a new password with at least 8 characters, uppercase and lowercase letters, a number, and a symbol." }, { status: 400 });
    }
    const changes = { emailVerifiedAt: now };
    if (pending?.confirmationRequiresPassword) changes.password = await bcrypt.hash(password, 12);
    const result = pending && await users.updateOne({ ...query, confirmationRequiresPassword: pending.confirmationRequiresPassword === true ? true : { $ne: true } },
      { $set: changes, $unset: { confirmationHash: "", confirmationExpiresAt: "", confirmationRequiresPassword: "", confirmationRequestedAt: "" } });

    return result?.modifiedCount
      ? Response.json({ message: "Work email confirmed. HR can now review your registration." })
      : Response.json({ message: "This link expired or was already used. Submit registration again to request a new link." }, { status: 400 });
  } catch {
    return Response.json({ message: "Email confirmation is temporarily unavailable." }, { status: 503 });
  }
}

import { createHash } from "node:crypto";
import clientPromise from "../../../utils/mongodb";

export async function POST(request) {
  let token;
  try {
    if (!request.headers.get("content-type")?.startsWith("application/json") ||
        request.headers.get("sec-fetch-site") === "cross-site") return Response.json({ message: "Invalid confirmation request." }, { status: 403 });
    const raw = await request.text();
    if (raw.length > 1000) return Response.json({ message: "Invalid confirmation link." }, { status: 400 });
    token = JSON.parse(raw)?.token;
  } catch {
    return Response.json({ message: "Invalid confirmation link." }, { status: 400 });
  }
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return Response.json({ message: "Invalid confirmation link." }, { status: 400 });
  }
  try {
    const now = new Date();
    const users = (await clientPromise).db("decors_digital").collection("users");
    const result = await users.updateOne({
      workspaceAccount: true, registrationStatus: "pending", isActive: false,
      confirmationHash: createHash("sha256").update(token).digest("hex"),
      confirmationExpiresAt: { $gt: now },
    }, { $set: { emailVerifiedAt: now }, $unset: { confirmationHash: "", confirmationExpiresAt: "" } });
    return result.modifiedCount
      ? Response.json({ message: "Work email confirmed. HR can now review your registration." })
      : Response.json({ message: "This link expired or was already used. Submit registration again to request a new link." }, { status: 400 });
  } catch {
    return Response.json({ message: "Email confirmation is temporarily unavailable." }, { status: 503 });
  }
}

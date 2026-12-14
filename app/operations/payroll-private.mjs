import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

function key() {
  if (!process.env.NEXTAUTH_SECRET) throw new Error("Payroll encryption is unavailable.");
  return createHmac("sha256", process.env.NEXTAUTH_SECRET).update("decors-payroll-private-v1").digest();
}

export function seal(value, scope) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(scope));
  const bytes = Buffer.concat([cipher.update(value), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), bytes: bytes.toString("base64") };
}

export function unseal(value, scope) {
  const cipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(value.iv, "base64"));
  cipher.setAAD(Buffer.from(scope));
  cipher.setAuthTag(Buffer.from(value.tag, "base64"));
  return Buffer.concat([cipher.update(Buffer.from(value.bytes, "base64")), cipher.final()]);
}

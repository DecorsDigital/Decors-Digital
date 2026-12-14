import nodemailer from "nodemailer";

export function sendWorkspaceMail(message) {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) throw new Error("Workspace mail is not configured.");
  const transport = nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    connectionTimeout: 6000,
    greetingTimeout: 6000,
    socketTimeout: 10000,
  });
  return transport.sendMail({ ...message, from: process.env.EMAIL_FROM || process.env.EMAIL_USER });
}

export function workspaceOrigin() {
  const origin = process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL
    ? "https://" + process.env.VERCEL_URL : process.env.NEXTAUTH_URL;
  return new URL(origin).origin;
}

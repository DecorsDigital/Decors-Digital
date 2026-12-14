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

export function employeeConfirmationMail(token, recovery = false) {
  const link = workspaceOrigin() + "/admin/auth/employee-confirm/#" + (recovery ? "recover/" : "") + token;
  const action = recovery ? "Set a password and confirm your email" : "Confirm your work email";
  const instruction = recovery ? "Choose a new password to complete confirmation." : "Open the link and select Confirm email.";
  return {
    subject: "Decors Ways | Confirm your work email",
    text: "Welcome to Decors Ways.\n\n" + action + "\n" + link + "\n\n" + instruction +
      "\nYour link expires in 24 hours. After confirmation, your registration goes to the administrator for approval.\n\nIf you did not request this email, you can ignore it.",
  };
}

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
  // Always provide a properly linked HTML alternative; retain a text version
  // for clients that do not render HTML.
  const html = message.html || (message.text ? '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">' + linkifyMail(message.text) + '</div>' : undefined);
  return transport.sendMail({ ...message, ...(html ? { html } : {}), from: process.env.EMAIL_FROM || process.env.EMAIL_USER });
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
  const text = "Welcome to Decor's OS.\n\n" + action + "\n" + link + "\n\n" + instruction +
      "\nYour link expires in 24 hours. After confirmation, your registration goes to the administrator for approval.\n\nIf you did not request this email, you can ignore it.";
  return { subject: "Decor's OS | Confirm your work email", text,
    html: '<div style="font-family:Arial,sans-serif;line-height:1.6"><h2>' + escapeMail(action) +
      '</h2><p><a style="display:inline-block;background:#5035a0;color:white;padding:12px 18px;border-radius:8px;text-decoration:none" href="' +
      escapeMail(link) + '">' + escapeMail(action) + '</a></p><p>' + linkifyMail(text) + '</p></div>' };

}

export const escapeMail = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

// Escape all content, and turn only http(s) URLs into real HTML anchors.
// Preserve URL fragments (used by confirmation links) and surrounding punctuation.
export function linkifyMail(value) {
  const input = String(value);
  const matcher = /https?:\/\/[^\s<>"']+/gi;
  let result = "", offset = 0;
  for (const match of input.matchAll(matcher)) {
    result += escapeMail(input.slice(offset, match.index));
    let url = match[0];
    let suffix = "";
    while (/[.,;:!?]$/.test(url) || (url.endsWith(")") && (url.match(/\)/g) || []).length > (url.match(/\(/g) || []).length)) {
      suffix = url.slice(-1) + suffix;
      url = url.slice(0, -1);
    }
    try {
      const parsed = new URL(url);
      if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) throw new Error("Invalid URL");
      result += '<a href="' + escapeMail(url) + '" style="color:#5035a0;word-break:break-all">' + escapeMail(url) + '</a>' + escapeMail(suffix);
    } catch { result += escapeMail(match[0]); }
    offset = match.index + match[0].length;
  }
  return (result + escapeMail(input.slice(offset))).replace(/\r?\n/g, "<br>");
}

export function announcementMail(title, body) {
  const heading = escapeMail(title);
  const content = linkifyMail(body);
  const url = escapeMail(workspaceOrigin() + "/admin/");
  return {
    subject: "Decor’s Digital | " + title.replace(/[\r\n]+/g, " "),
    text: title + "\n\n" + body + "\n\nRead office announcements in Decor’s OS: " + workspaceOrigin() + "/admin/",
    html: `<div style="background:#f3f1f8;padding:32px 16px;font-family:Arial,sans-serif;color:#201b36"><table role="presentation" style="width:100%;max-width:600px;margin:auto;background:white;border-radius:16px;overflow:hidden;border-spacing:0"><tr><td style="padding:26px 32px;background:#33236d;color:white;font-size:18px;font-weight:bold">Decor’s Digital</td></tr><tr><td style="padding:30px 32px"><p style="color:#6349a5;font-weight:bold">OFFICE ANNOUNCEMENT</p><h1 style="font-size:24px;margin:12px 0 20px">${heading}</h1><p style="line-height:1.65">${content}</p><p style="margin:30px 0 8px"><a href="${url}" style="display:inline-block;background:#5035a0;color:white;padding:12px 18px;border-radius:8px;text-decoration:none">Open Decor’s OS</a></p></td></tr></table></div>`,
  };
}

export function salaryPaidMail(employee, period, hrEmail, noReply) {
  const month = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(period + "-01T00:00:00Z"));
  return {
    subject: "Your Salary Has Been Paid | " + month + " | Decor’s Digital",
    text: "Dear " + employee + ",\n\nYour salary for " + month + " has been paid. Please find the salary invoice attached for your records.\n\nFor any questions about your salary or the attached invoice, please contact the HR team at " + hrEmail + ".\n\nBest regards,\nDecor’s Digital\nDone Differently.",
    replyTo: noReply,
    headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" },
  };
}

export const HR_MAILBOX = "hr@decorsdigital.com";

// Preserve existing mail delivery until the mailbox password is configured on the
// server. Never pretend that the old Gmail account has authenticated as HR.
export function mailConfiguration(env = process.env) {
  if (env.HR_SMTP_PASS) {
    const host = env.HR_SMTP_HOST || "smtp.hostinger.com";
    const port = Number(env.HR_SMTP_PORT || 465);
    if (![465, 587].includes(port)) throw new Error("HR SMTP requires port 465 or 587.");
    return { transport: { host, port, secure: port === 465, requireTLS: port === 587,
      auth: { user: HR_MAILBOX, pass: env.HR_SMTP_PASS } }, from: HR_MAILBOX };
  }
  if (!env.EMAIL_USER || !env.EMAIL_PASS) return null;
  return { transport: { service: "gmail", auth: { user: env.EMAIL_USER, pass: env.EMAIL_PASS } },
    from: env.EMAIL_FROM || env.EMAIL_USER };
}
export function workspaceMailConfigured(env = process.env) {
  return Boolean(mailConfiguration(env));
}

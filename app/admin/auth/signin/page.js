"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";
import { AuthFrame, WorkspaceLoader } from "../../workspace-ui";
import styles from "../../workspace.module.css";

const messages = {
  WorkspaceRateLimit: "Too many attempts. Wait up to 15 minutes and try again.",
  WorkspacePendingApproval: "Your email is confirmed. HR still needs to approve your account before you can sign in.",
  WorkspaceConfirmEmail: "Confirm your work email using the link in your inbox, then wait for HR approval.",
  WorkspaceInactive: "This account is inactive. Contact your workspace administrator.",
  WorkspaceUnavailable: "The sign-in service is temporarily unavailable. Try again shortly.",
  Configuration: "The sign-in service is temporarily unavailable. Try again shortly.",
};

export default function SignInPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setNeedsConfirmation(false);
    try {
      await fetch("/api/admin/logout/", { method: "POST", cache: "no-store" });
      const result = await signIn("credentials", {
        username: form.get("username"),
        password: form.get("password"),
        remember: form.has("remember") ? "yes" : "no",
        redirect: false,
      });
      if (!result?.ok || result.error) {
        setNeedsConfirmation(result?.error === "WorkspaceConfirmEmail");
        setError(messages[result?.error] || "Sign-in failed. Check your credentials and try again.");
        return;
      }
      const session = await fetch("/api/auth/session/", { cache: "no-store", credentials: "same-origin" }).then((response) => response.json());
      if (!session.user?.id) {
        setError("Sign-in did not establish a session. Try again from this page.");
        return;
      }
      let destination = "/admin/";
      if (session.user.role === "admin") {
        await fetch("/api/auth/set-legacy-token/", { method: "POST" });
        const callback = new URLSearchParams(window.location.search).get("callbackUrl");
        if (callback?.startsWith("/admin/")) {
          const url = new URL(callback, window.location.origin);
          if (url.origin === window.location.origin && url.pathname.startsWith("/admin/")) {
            destination = url.href;
          }
        }
      }
      window.location.replace(destination);
    } catch {
      setError("Sign-in is temporarily unavailable. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthFrame title="Sign in to your workspace" description="Use your Decor's OS account to continue.">
    {busy && <WorkspaceLoader overlay label="Signing in" />}
    <form onSubmit={submit} className={styles.signinForm}>
      <label>Username or work email<input name="username" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <div className={styles.signinOptions}>
        <label><input name="remember" type="checkbox" />Remember me</label>
        <a href="/admin/auth/forgot-password/">Forgot password?</a>
      </div>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {needsConfirmation && <a href="/admin/auth/employee-resend/">Resend confirmation email</a>}
      <button className={styles.primary} disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      <p>New employee? <a href="/admin/auth/employee-signup/">Create an employee account</a></p>
    </form>
  </AuthFrame>;
}

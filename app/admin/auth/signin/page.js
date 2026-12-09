"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";
import styles from "../../workspace.module.css";

export default function SignInPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await fetch("/api/admin/logout/", { method: "POST" });
      const result = await signIn("credentials", {
        username: form.get("username"),
        password: form.get("password"),
        redirect: false,
      });
      if (!result?.ok) {
        setError("Sign-in failed. Check your credentials and try again.");
        return;
      }
      const session = await fetch("/api/auth/session/").then((response) => response.json());
      if (session.user?.role === "admin") await fetch("/api/auth/set-legacy-token/", { method: "POST" });
      window.location.assign("/admin/");
    } catch {
      setError("Sign-in is temporarily unavailable. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.signin}>
      <form onSubmit={submit} className={styles.panel}>
        <div className={styles.brand}>Decors Digital</div>
        <h1>Sign in to your workspace</h1>
        <label>Username or email<input name="username" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert">{error}</p>}
        <button className={styles.primary} disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <a href="/admin/auth/forgot-password/">Forgot password?</a>
      </form>
    </main>
  );
}

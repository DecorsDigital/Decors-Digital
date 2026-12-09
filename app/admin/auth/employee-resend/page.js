"use client";

import { useState } from "react";
import { AuthFrame } from "../../workspace-ui";
import styles from "../../workspace.module.css";

export default function ResendEmployeeConfirmation() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/auth/employee-resend/", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }),
      });
      setError(!response.ok);
      setStatus((await response.json()).message);
    } catch {
      setError(true);
      setStatus("Could not request a confirmation link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthFrame title="Request a confirmation link" description="Use the work email you registered with.">
    <form className={styles.signinForm} onSubmit={submit}>
      <label>Work email<input name="email" type="email" autoComplete="email" maxLength={160} required /></label>
      {status && <p role={error ? "alert" : "status"}>{status}</p>}
      <button className={styles.primary} disabled={busy}>{busy ? "Requesting…" : "Send confirmation link"}</button>
      <a href="/admin/auth/signin/">Back to sign in</a>
    </form>
  </AuthFrame>;
}

"use client";

import { useEffect, useState } from "react";
import { AuthFrame } from "../../workspace-ui";
import styles from "../../workspace.module.css";

export default function EmployeeConfirmation() {
  const [status, setStatus] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState(false);
  useEffect(() => setRecovery(window.location.hash.startsWith("#recover/")), []);
  async function confirm(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const password = values.get("password");
    if (recovery && password !== values.get("repeat")) {
      setStatus("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/employee-confirm/", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: window.location.hash.slice(1).replace(/^recover\//, ""), password }),
      });
      setStatus((await response.json()).message);
      setConfirmed(response.ok);
      if (response.ok) window.history.replaceState(null, "", window.location.pathname);
    } catch {
      setStatus("Could not confirm your email. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <AuthFrame title="Confirm your work email" description="Confirm your address so HR can review your registration.">
    <div className={styles.signinForm}>
      {status && <p role="status">{status}</p>}
      {!confirmed && <form className={styles.signinForm} onSubmit={confirm}>
        {recovery && <>
          <label>New password<input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={72} required /></label>
          <small>Use at least 8 characters, including uppercase and lowercase letters, a number, and a symbol.</small>
          <label>Confirm new password<input type="password" name="repeat" autoComplete="new-password" required /></label>
        </>}
        <button className={styles.primary} disabled={busy}>{recovery ? "Set password and confirm email" : "Confirm email"}</button>
      </form>}
      <a href="/admin/auth/signin/">Back to sign in</a>
    </div>
  </AuthFrame>;
}

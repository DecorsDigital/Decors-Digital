"use client";

import { useState } from "react";
import { AuthFrame } from "../../workspace-ui";
import styles from "../../workspace.module.css";

export default function EmployeeConfirmation() {
  const [status, setStatus] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    try {
      const response = await fetch("/api/auth/employee-confirm/", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: window.location.hash.slice(1) }),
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
      {!confirmed && <button className={styles.primary} disabled={busy} onClick={confirm}>Confirm email</button>}
      <a href="/admin/auth/signin/">Back to sign in</a>
    </div>
  </AuthFrame>;
}

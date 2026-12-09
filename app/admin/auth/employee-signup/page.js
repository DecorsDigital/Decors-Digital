"use client";

import { useState } from "react";
import { AuthFrame } from "../../workspace-ui";
import { countryCodes, strongPassword } from "../../../operations/activity.mjs";
import styles from "../../workspace.module.css";

const fields = [
  ["name", "Full name", "text", "name", 120],
  ["email", "Work email", "email", "email", 160],
  ["phone", "Phone number", "tel", "tel", 40],
  ["joined", "Joining date", "date", "off", 10],
  ["designation", "Job title", "text", "organization-title", 120],
  ["department", "Department", "text", "off", 120],
  ["address", "Address (optional)", "text", "street-address", 300],
  ["emergencyContact", "Emergency contact (optional)", "text", "off", 300],
];

export default function EmployeeSignup() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  async function submit(event) {
    event.preventDefault();
    const { confirm, ...values } = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    if (confirm !== values.password) {
      setError("The passwords do not match.");
      return;
    }
    if (!strongPassword(values.password)) {
      setError("Use 8 or more characters with uppercase, lowercase, a number, and a special character.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/employee-signup/", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      setDone(result.message);
    } catch (failure) {
      setError(failure.message || "Registration is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthFrame title={done ? "Registration submitted" : "Create your employee account"}
    description={done || "Enter your details using your work email. HR will review your registration before you can sign in."}>
    {done ? <a className={styles.primary} href="/admin/auth/signin/">Back to sign in</a> :
      <form onSubmit={submit} className={styles.authForm}>
        <label>Country code<select name="countryCode" defaultValue="+880" required>
          {countryCodes.map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>)}
        </select></label>
        {fields.map(([name, label, type, autoComplete, maxLength]) => <label key={name}>{label}
          <input {...{ name, type, autoComplete, maxLength }} required={!["address", "emergencyContact"].includes(name)} />
        </label>)}
        <label>Password<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></label>
        <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></label>
        <p className={styles.authWide}>Use at least 8 characters, with uppercase, lowercase, a number, and a special character.</p>
        {error && <p className={styles.alert + " " + styles.authWide} role="alert">{error}</p>}
        <button className={styles.primary + " " + styles.authWide} disabled={busy}>{busy ? "Submitting…" : "Submit registration"}</button>
        <p className={styles.authWide}>Already registered? <a href="/admin/auth/signin/">Sign in</a></p>
      </form>}
  </AuthFrame>;
}

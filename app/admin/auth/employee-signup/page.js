"use client";

import { usernameHelp, usernamePattern } from "../../../operations/username.mjs";
import { departments, designations } from "../../../operations/employee.mjs";
import { useEffect, useRef, useState } from "react";
import { Brand, useAuthTheme } from "../../workspace-ui";
import { countryCodes, strongPassword } from "../../../operations/activity.mjs";
import styles from "./signup.module.css";

const steps = [
  ["Contact", "How we’ll reach you", "Use the email address you want HR to associate with your account."],
  ["Employment", "Your role at Decor's OS", "Enter your job details as they appear in your offer or joining letter."],
  ["Security", "Set your sign-in password", "Your email confirmation link will be sent after you submit."],
];

const initial = {
  name: "", username: "", email: "", phone: "", countryCode: "+880", designation: "", department: "",
  joined: "", address: "", emergencyContact: "", password: "", confirm: "",
};

export default function EmployeeSignup() {
  const theme = useAuthTheme();
  const [step, setStep] = useState(0);
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [visible, setVisible] = useState(false);
  const heading = useRef(null);
  const moved = useRef(false);
  const bytes = new TextEncoder().encode(values.password).length;
  const requirements = [
    ["At least 8 characters", values.password.length >= 8],
    ["Uppercase and lowercase letters", /[A-Z]/.test(values.password) && /[a-z]/.test(values.password)],
    ["At least one number", /[0-9]/.test(values.password)],
    ["At least one symbol, such as ! @ # $ %", /[^A-Za-z0-9\s]/.test(values.password)],
  ];

  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step, done]);

  function go(next) {
    moved.current = true;
    setError("");
    setVisible(false);
    setStep(next);
  }

  function bind(name) {
    return { name, id: name, value: values[name], onChange: (event) => {
      const value = event.target.value;
      setValues((current) => ({ ...current, [name]: value }));
      if (error) setError("");
    } };
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (step === 0) {
      const phone = values.countryCode + values.phone.replace(/[^0-9]/g, "").replace(/^0+/, "");
      if (!/^[0-9 ()-]+$/.test(values.phone) || !/^\+[1-9][0-9]{7,14}$/.test(phone)) {
        setError("Enter a valid phone number without the country code.");
        event.currentTarget.elements.phone.focus();
        return;
      }
    }
    if (step < steps.length - 1) {
      go(step + 1);
      return;
    }
    if (!strongPassword(values.password)) {
      setError(bytes > 72 ? "This password exceeds 72 bytes. Try fewer characters or simpler symbols." : "Complete each password requirement before continuing.");
      event.currentTarget.elements.password.focus();
      return;
    }
    if (values.confirm !== values.password) {
      setError("The passwords do not match.");
      event.currentTarget.elements.confirm.focus();
      return;
    }
    setBusy(true);
    const payload = { ...values };
    delete payload.confirm;
    try {
      const response = await fetch("/api/auth/employee-signup/", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (response.status === 409) {
        go(0);
        setError(result.message);
        return;
      }
      if (!response.ok) throw new Error(result.message);
      moved.current = true;
      setDone(result.message);
      setValues((current) => ({ ...current, password: "", confirm: "" }));
    } catch (failure) {
      setError(failure.message || "Registration is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
  }

  function field(name, label, props = {}) {
    return <label>{label}<input {...bind(name)} {...props} /></label>;
  }

  return <main className={styles.shell} data-theme={theme}>
    <aside className={styles.rail}>
      <Brand />
      <div className={styles.railBody}>
        <h2>Create your<br />employee account</h2>
        <ol aria-label="Registration steps">
          {steps.map(([label], index) => <li key={label} aria-current={!done && step === index ? "step" : undefined} data-complete={done || step > index ? "true" : undefined}>
            <span aria-hidden="true">{done || step > index ? "✓" : index + 1}</span>{label}
          </li>)}
        </ol>
      </div>
      <p>Confirm your email after submitting. HR will review your registration before you can sign in.</p>
    </aside>
    <section className={styles.main}>
      <div className={styles.top}><span>Employee registration</span><a href="/admin/auth/signin/">Sign in</a></div>
      <div className={styles.content}>
        {done ? <div className={styles.card}>
          <h1 ref={heading} tabIndex={-1}>Registration status</h1>
          <p>{done}</p>
          <p>Address entered: <strong>{values.email}</strong></p>
          <div className={styles.actions}>
            <a href="/admin/auth/employee-resend/">Request another link</a>
            <a className={styles.next} href="/admin/auth/signin/">Back to sign in</a>
          </div>
        </div> : <>
          <div className={styles.progress} aria-label={"Step " + (step + 1) + " of " + steps.length}>
            {steps.map(([label], index) => <span key={label} data-current={index <= step} />)}
          </div>
          <p className={styles.step}>{steps[step][0]} <span>· Step {step + 1} of {steps.length}</span></p>
          <h1 ref={heading} tabIndex={-1}>{steps[step][1]}</h1>
          <p className={styles.intro}>{steps[step][2]}</p>
          <form key={step} onSubmit={submit} className={styles.card}>
            {step === 0 && <>
              {field("username", "Username", { autoComplete: "username", autoCapitalize: "none", spellCheck: false, maxLength: 30, pattern: usernamePattern, required: true, "aria-describedby": "username-help" })}
              <small id="username-help">{usernameHelp}</small>
              {field("name", "Full name", { autoComplete: "name", maxLength: 120, required: true })}
              {field("email", "Work email", { type: "email", autoComplete: "email", maxLength: 160, required: true, "aria-describedby": "email-help" })}
              <small id="email-help">Choose an inbox you can access to confirm your account.</small>
              <div className={styles.phoneField}>
                <label htmlFor="phone">Contact number</label>
                <div className={styles.phone}>
                  <div className={styles.code}>
                    <span aria-hidden="true">{values.countryCode} <i /></span>
                    <select {...bind("countryCode")} aria-label="Country calling code" autoComplete="tel-country-code">
                      {countryCodes.map(([code, country]) => <option key={code} value={code}>{country} ({code})</option>)}
                    </select>
                  </div>
                  <input {...bind("phone")} type="tel" autoComplete="tel-national" maxLength={40} required aria-describedby="phone-help" />
                </div>
                <small id="phone-help">{values.countryCode === "+880" ? "Example: 1712345678. +880 is added automatically." : "Enter your local number. The selected code is added automatically."}</small>
              </div>
            </>}
            {step === 1 && <>
              <div className={styles.pair}>
                <label>Employee role<select {...bind("designation")} required><option value="">Select a role</option>{designations.map((role) => <option key={role}>{role}</option>)}</select></label>
                <label>Department<select {...bind("department")} required><option value="">Select a department</option>{departments.map((department) => <option key={department}>{department}</option>)}</select></label>
              </div>
              {field("joined", "Joining date", { type: "date", required: true })}
              <details className={styles.optional} open={values.address || values.emergencyContact ? true : undefined}>
                <summary>Additional contact details <span>Optional</span></summary>
                {field("address", "Address", { autoComplete: "street-address", maxLength: 300 })}
                {field("emergencyContact", "Emergency contact", { maxLength: 300, placeholder: "Name and phone number" })}
              </details>
            </>}
            {step === 2 && <>
              <div className={styles.passwordField}>
                <label htmlFor="password">Password</label>
                <div className={styles.password}>
                  <input {...bind("password")} type={visible ? "text" : "password"} autoComplete="new-password" maxLength={72} required aria-describedby="password-rules password-limit" />
                  <button type="button" onClick={() => setVisible(!visible)} aria-pressed={visible}>{visible ? "Hide" : "Show"}</button>
                </div>
                <ul id="password-rules" className={styles.rules}>
                  {requirements.map(([label, met]) => <li key={label} data-met={met}><span aria-hidden="true">{met ? "✓" : "○"}</span><span className={styles.sr}>{met ? "Met: " : "Required: "}</span>{label}</li>)}
                </ul>
                <small id="password-limit">Maximum 72 bytes. Standard letters, numbers, and symbols use one byte each. Some other characters use more.</small>
              </div>
              {field("confirm", "Confirm password", { type: visible ? "text" : "password", autoComplete: "new-password", maxLength: 72, required: true, "aria-describedby": values.confirm ? "match-help" : undefined })}
              {values.confirm && <small id="match-help" data-match={values.confirm === values.password}>{values.confirm === values.password ? "Passwords match." : "Passwords do not match yet."}</small>}
              <div className={styles.destination}><span>Confirmation email</span><strong>{values.email}</strong><button type="button" onClick={() => go(0)} disabled={busy}>Edit email</button></div>
            </>}
            {error && <p className={styles.error} role="alert">{error}</p>}
            <div className={styles.actions}>
              {step > 0 && <button type="button" onClick={() => go(step - 1)} disabled={busy}>Back</button>}
              <button className={styles.next} disabled={busy}>{busy ? "Submitting…" : step === 2 ? "Submit registration" : "Continue to " + steps[step + 1][0].toLowerCase()}</button>
            </div>
          </form>
        </>}
      </div>
    </section>
  </main>;
}

"use client";

import { Icon } from "./workspace-ui";
import styles from "./workspace.module.css";

export function Field({ name, label, options, multiple, type = "text", required = true, ...props }) {
  return <label>{label}{options ? <select name={name} aria-label={label} required={required} multiple={multiple} defaultValue={props.defaultValue ?? (multiple ? [] : "")}>
    {!multiple && !options.some((option) => Array.isArray(option) && option[0] === "") && <option value="">Select {label.toLowerCase()}</option>}
    {options.map((option) => {
      const [value, text] = Array.isArray(option) ? option : [option, option];
      return <option key={value} value={value}>{text}</option>;
    })}
  </select> : <input name={name} aria-label={label} type={type} required={required} {...props} />}</label>;
}

export function Panel({ title, children }) {
  return <section className={styles.panel}><header className={styles.panelHeading}><h2>{title}</h2></header><div className={styles.panelBody}>{children}</div></section>;
}

export function Expandable({ title, children }) {
  return <details className={styles.expandable}><summary>{title}</summary><div>{children}</div></details>;
}

export function Form({ action, submit, children, label, keepValues = false, preview = false, className = styles.form }) {
  return <form className={className} onSubmit={async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const values = Object.fromEntries(data);
    if (data.has("department")) values.extraDepartments = data.getAll("extraDepartments");
    if (preview && event.nativeEvent.submitter?.value === "preview") values.preview = true;
    if (["project", "updateProject"].includes(action)) values.members = data.getAll("members");
    if (["task", "updateTask"].includes(action)) values.assignees = data.getAll("assignees");
    if (action === "attendancePolicy") values.workingDays = data.getAll("workingDays");
    if (await submit({ ...values, action }, form) && !keepValues) form.reset();
  }}>{children}{preview && <button type="submit" value="preview"><Icon name="Preview" /> Preview PDF</button>}<button type="submit" className={styles.primary}>{label}</button></form>;
}

export function Rows({ items, empty, render }) {
  return items.length ? <ul className={styles.rows}>{items.map((item) => <li key={item._id}>{render(item)}</li>)}</ul> : <p className={styles.muted}>{empty}</p>;
}

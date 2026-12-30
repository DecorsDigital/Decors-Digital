"use client";

import { EmploymentRecord } from "./staff-hub";
import { useState } from "react";
import { Icon } from "./workspace-ui";
import { Panel, Expandable, Rows, Field, Form } from "./workspace-forms";
import { hasMealAccess, permissions } from "../operations/rules.mjs";
import { staffDepartments, staffTitles } from "../operations/employee.mjs";
import { reviewSections, sectionLabels } from "../operations/employee.mjs";
import DepartmentFields from "./department-fields";
import styles from "./workspace.module.css";
import s from "./staff.module.css";

const roleNames = { admin: "Super admin", hr: "HR manager", finance: "Finance manager", "project-manager": "Project manager", "social-media-manager": "Social media manager", "office-operator": "Office Operator", employee: "Employee" };
const labels = { username: "Username", name: "Full name", phone: "Phone", department: "Primary department", departments: "Departments", designation: "Role", additionalDesignation: "Second role", joined: "Joining date", address: "Address", emergencyContact: "Emergency contact" };
const show = (value) => Array.isArray(value) ? value.join(", ") : value || "Not set";
const accountState = (person) => person.registrationStatus === "declined" ? "Declined" : person.isActive ? "Active" : "Inactive";
export function ProposedChanges({ review, person }) {
  if (!review?.proposed) return null;
  return <dl className={s.diff}>{Object.entries(labels).filter(([name]) => Object.hasOwn(review.proposed, name)).map(([name, label]) =>
    <div key={name}><dt>{label}</dt><dd><span>{show(name === "departments" ? staffDepartments(person) : person[name])}</span>
      <span aria-label="to">→</span><strong>{show(review.proposed[name])}</strong></dd></div>)}</dl>;
}

const projectLevels = {
  assigned: ["Assigned work only", "can work on assigned tasks. They keep manager controls on projects they lead."],
  tasks: ["Create tasks", "can add tasks to projects they belong to, but cannot create clients or projects."],
  projects: ["Create projects and tasks", "can create clients and projects, use clients from existing projects and add tasks to projects they belong to."],
};

function ProjectAccess({ person, submit, confirmAction, busy }) {
  const current = person.projectTools ? "projects" : person.taskTools ? "tasks" : "assigned";
  const [level, setLevel] = useState(current);
  if (permissions(person.workspaceRole).projects) {
    return <p>Project and task creation are included in the {roleNames[person.workspaceRole]} role.</p>;
  }
  const review = () => confirmAction("Change project access?", person.name + " " + projectLevels[level][1] +
    " Their workspace role will not change.", "Save access",
    () => submit({ action: "setStaffAccess", id: person._id, permission: "projectAccess", level }));
  return <div>
    <div className={styles.form}>
      <label>Project access<select value={level} onChange={(e) => setLevel(e.target.value)} disabled={busy}>
        {Object.entries(projectLevels).map(([value, [title]]) => <option key={value} value={value}>{title}</option>)}
      </select></label>
      <button type="button" className={styles.primary} disabled={busy || level === current} onClick={review}>Save project access</button>
    </div>
    <p className={styles.muted}>{level !== current ? "After saving, " : ""}{person.name} {projectLevels[level][1]}</p>
  </div>;
}

export default function PeoplePanel({ view, setView, people, access, me, submit, confirmAction, busy }) {
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [status, setStatus] = useState("");
  const directory = people.filter((person) => person.registrationStatus !== "pending");
  const newAccounts = people.filter((person) => person.registrationStatus === "pending");
  const reviews = access.accounts ? directory.filter((person) => person.isActive).flatMap((person) =>
    reviewSections.filter((section) => person.detailReview?.[section]?.status === "Pending").map((section) =>
      ({ _id: person._id + ":" + section, person, section, review: person.detailReview[section] }))) : [];
  const results = directory.filter((person) =>
    (!department || staffDepartments(person).includes(department)) && (!status || accountState(person) === status) &&
    [person.name, person.username, person.email, person.employeeId, staffTitles(person), roleNames[person.workspaceRole], access.accounts && hasMealAccess(person.workspaceRole, person.mealManager) ? "Meal manager" : "", ...staffDepartments(person)]
      .join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <>
    <div className={s.navigation}>
      <div className={s.choices} role="group" aria-label="People sections">
        {[["directory", "Directory", directory.length], ["registrations", "Registrations", newAccounts.length],
          ...(access.accounts ? [["reviews", "Change requests", reviews.length]] : [])].map(([id, label, count]) =>
          <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{label}<span>{count}</span></button>)}
      </div>
      {access.accounts && <button className={view === "create" ? "" : styles.primary} type="button" onClick={() => setView(view === "create" ? "directory" : "create")}>
        <Icon name={view === "create" ? "Back" : "Plus"} />{view === "create" ? "Directory" : "Add employee"}</button>}
    </div>
    {access.accounts && view === "reviews" && <Panel title="Employee change requests">
      <Rows items={reviews} empty="No requests awaiting review." render={({ person, section, review }) => <>
        <div className={styles.row}><strong>{person.name} · {sectionLabels[section]}</strong><span className={styles.status} data-status="Pending">Pending</span></div>
        <p>{person.email} · {new Date(review.requestedAt).toLocaleDateString("en-GB")}</p>
        <ProposedChanges person={person} review={review} />
        <p>Reason: {review.reason}</p>
        {section === "bank" && <p>Approval unlocks one banking update. No banking information is shown here.</p>}
        <div className={styles.actions}>{["Approved", "Declined"].map((decision) => <button key={decision} type="button" disabled={busy || person._id === me.id}
          className={decision === "Declined" ? styles.danger : styles.primary}
          onClick={() => submit({ action: "decideDetailsReview", id: person._id, section, decision, requestedAt: review.requestedAt } )}>{decision !== "Approved" ? "Decline request" : review.proposed ? "Approve change" : "Approve one edit"}</button>)}</div>
      </>} />
    </Panel>}
    {access.accounts && view === "create" && <Panel title="Create workspace account"><Form action="createAccount" submit={async (input) => {
      const saved = await submit(input);
      if (saved) setView("directory");
      return saved;
    }} label="Create account">
            <Field name="name" label="Full name" /><Field name="email" label="Work email" type="email" />
            <DepartmentFields /><Field name="joined" label="Joining date" type="date" />
            <Field name="role" label="Workspace access role" options={Object.entries(roleNames).filter(([role]) => role !== "admin")} />
            <Field name="password" label="Initial password" type="password" minLength={12} maxLength={72} autoComplete="new-password" />
          </Form></Panel>}
    {view === "registrations" && <Panel title="Pending registrations"><Rows items={people.filter((person) => person.registrationStatus === "pending")} empty="No registrations waiting for review." render={(person) => <>
            <div className={styles.row}><strong>{person.name}</strong><span className={styles.status} data-status="Pending">Pending review</span></div>
            <p>{person.email} · {staffTitles(person)} · {staffDepartments(person).join(", ")}</p>
            <p>{person.phone} · Joining {person.joined} · {person.emailVerifiedAt ? "Email confirmed" : "Awaiting email confirmation"}</p>
            <details><summary>Contact details</summary><p>{person.address || "No address provided"}</p><p>{person.emergencyContact || "No emergency contact provided"}</p></details>
            <Form action="reviewRegistration" label="Save decision" submit={(values) => submit({ ...values, id: person._id, verified: values.verified === "on" })}>
              <Field name="decision" label="Decision" options={[["approved", "Approve employee"], ["declined", "Decline registration"]]} />
              <label className={styles.checkbox}><input type="checkbox" name="verified" /> I verified this employee’s identity and work email ownership.</label>
            </Form>
          </>} /></Panel>}
    {view === "directory" && <Panel title="Employee directory">
      <div className={s.filters}>
        <label>Search people<input type="search" value={search} placeholder="Name, ID, email or role" onChange={(e) => setSearch(e.target.value)} /></label>
        <label>Department<select value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">All departments</option>{[...new Set(directory.flatMap(staffDepartments))].sort().map((name) => <option key={name}>{name}</option>)}</select></label>
        <label>Account status<select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>{["Active", "Inactive", "Declined"].map((value) => <option key={value}>{value}</option>)}</select></label>
      </div>
      <Rows items={results} empty={directory.length ? "No employees match these filters." : "No employee accounts yet."} render={(person) =>
        <details className={s.employee}>
          <summary>
            <span className={s.identity}><strong>{person.name}</strong><small>{person.employeeId} · {person.email}</small></span>
            <span className={s.assignment}><strong>{staffTitles(person) || "Unassigned"}</strong><small>{staffDepartments(person).join(", ")}</small></span>
            <span className={styles.status} data-status={person.isActive ? "Approved" : "Declined"}>{accountState(person)}</span>
            <Icon name="Arrow" />
          </summary>
          <div className={s.manage}>
            <p>Workspace access: {roleNames[person.workspaceRole]}{access.accounts && hasMealAccess(person.workspaceRole, person.mealManager) && " · Meal manager"} · Joined {person.joined || "date not set"}{person.username && " · Login: " + person.username}</p>
            {access.people && person.isActive && <EmploymentRecord person={person} submit={submit} />}
            {access.people && person.isActive && person._id !== me.id && person.detailReview?.profile?.status !== "Pending" && <Expandable title="Roles and departments">
              <Form action="setDesignation" keepValues submit={(values) => submit({ ...values, id: person._id })} label="Save assignments">
                <DepartmentFields key={JSON.stringify([person.designation, person.additionalDesignation, ...staffDepartments(person)])} person={person} />
              </Form>
              <p>Assigned designers and video editors receive task ratings for their work quality KPI. Job titles do not grant permissions. {access.accounts ? "Use Additional access below to grant project or task creation." : "An administrator can grant project or task creation separately."}</p>
            </Expandable>}
            {access.accounts && person.isActive && <Expandable title="Additional access">
              <ProjectAccess key={person._id + ":" + Boolean(person.projectTools) + ":" + Boolean(person.taskTools)}
                person={person} submit={submit} confirmAction={confirmAction} busy={busy} />
              {person.workspaceRole !== "hr" && <button type="button" disabled={busy}
                onClick={() => confirmAction(person.teamReport ? "Remove company team report?" : "Grant company team report?",
                  person.name + (person.teamReport ? " will lose the company-wide view." : " will see company-wide attendance status and task counts, not employee records or payroll."),
                  person.teamReport ? "Remove access" : "Grant access", () => submit({ action: "setStaffAccess", id: person._id, permission: "teamReport", enabled: !person.teamReport }))}>
                {person.teamReport ? "Revoke company team report" : "Grant company team report"}</button>}
            </Expandable>}
            {access.accounts && person.isActive && <Expandable title="Update employee ID"><Form action="setEmployeeId" keepValues submit={(values) => submit({ ...values, user: person._id })} label="Save employee ID">
              <Field name="employeeId" label="Employee ID" defaultValue={person.employeeId} pattern="[A-Za-z0-9][A-Za-z0-9-]*" maxLength={40} />
            </Form></Expandable>}
            {person.registrationStatus === "declined" && <p>Registration declined</p>}
            {(person.phone || person.address || person.emergencyContact) && <details><summary>Contact details</summary><p>{person.phone}</p><p>{person.address}</p><p>{person.emergencyContact}</p></details>}
            {access.accounts && person.registrationStatus !== "declined" && <div className={styles.actions}>
              <button onClick={() => submit({ action: "setAccountActive", id: person._id, active: !person.isActive })}>{person.isActive ? "Deactivate" : "Reactivate"}</button>
              {(person.isActive || hasMealAccess(person.workspaceRole, person.mealManager)) && <button type="button" disabled={busy}
                onClick={() => {
                  const enabled = !hasMealAccess(person.workspaceRole, person.mealManager);
                  confirmAction(enabled ? "Grant meal management?" : "Revoke meal management?",
                    person.name + (enabled ? " will be able to publish menus and review anonymous meal feedback." : " will lose access to menu editing and anonymous meal reports.") +
                    " Their " + roleNames[person.workspaceRole] + " role and other permissions will not change.",
                    enabled ? "Grant access" : "Revoke access", () => submit({ action: "setMealManager", id: person._id, enabled }));
                }}><Icon name="Meals" />{hasMealAccess(person.workspaceRole, person.mealManager) ? "Revoke meal management" : "Grant meal management"}</button>}
              {person.isActive && !person.emailVerifiedAt && <button onClick={() => confirmAction("Mark email verified?", "Confirm you independently verified this employee’s work email.", "Mark verified", () => submit({ action: "verifyEmail", id: person._id }))}>Mark email verified</button>}
              {person.emailVerifiedAt && <span>Work email verified</span>}
            </div>}
          </div>
        </details>} />
    </Panel>}
  </>;
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { payrollTransition, requestTypes, statuses, taskTransition } from "../operations/rules.mjs";
import styles from "./workspace.module.css";

const endpoint = "/api/admin/operations/";
const bdt = new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT" });
const clock = new Intl.DateTimeFormat("en-BD", { timeZone: "Asia/Dhaka", hour: "numeric", minute: "2-digit" });
const roleNames = { admin: "Super admin", hr: "HR manager", finance: "Finance manager", "project-manager": "Project manager", employee: "Employee" };

function Field({ name, label, options, multiple, type = "text", required = true, ...props }) {
  return <label>{label}{options ? <select name={name} required={required} multiple={multiple} defaultValue={multiple ? [] : ""}>
    {!multiple && <option value="">Select {label.toLowerCase()}</option>}
    {options.map((option) => {
      const [value, text] = Array.isArray(option) ? option : [option, option];
      return <option key={value} value={value}>{text}</option>;
    })}
  </select> : <input name={name} type={type} required={required} {...props} />}</label>;
}

function Panel({ title, children }) {
  return <section className={styles.panel}><h2>{title}</h2>{children}</section>;
}

function Form({ action, submit, children, label }) {
  return <form className={styles.form} onSubmit={async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const values = Object.fromEntries(data);
    if (data.has("members")) values.members = data.getAll("members");
    if (await submit({ ...values, action })) form.reset();
  }}>{children}<button className={styles.primary}>{label}</button></form>;
}

function Rows({ items, empty, render }) {
  return items.length ? <ul className={styles.rows}>{items.map((item) => <li key={item._id}>{render(item)}</li>)}</ul> : <p className={styles.muted}>{empty}</p>;
}

export default function Workspace() {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("Overview");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [taskSearch, setTaskSearch] = useState("");
  const [thread, setThread] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const response = await fetch(endpoint, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);
    setData(result);
  }, []);

  useEffect(() => { load().catch((failure) => setError(failure.message)); }, [load]);
  useEffect(() => {
    if (tab !== "Messages") return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load().catch((failure) => setError(failure.message));
    }, 12000);
    return () => clearInterval(timer);
  }, [tab, load]);

  async function submit(input) {
    if (busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      if (!response.ok) throw new Error((await response.json()).message);
      if (input.action === "payslip") {
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download = "payslip-" + input.id.slice(0, 7) + ".pdf";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        await load();
        setNotice("Saved.");
      }
      return true;
    } catch (failure) {
      setError(failure.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/admin/logout/", { method: "POST" }).catch(() => {});
    await signOut({ callbackUrl: "/admin/auth/signin/" });
  }

  if (!data) return <main className={styles.signin}><Panel title="Decors Digital">
    <p role={error ? "alert" : "status"}>{error || "Loading your workspace…"}</p>
    {error && <><button onClick={() => load().then(() => setError("")).catch((failure) => setError(failure.message))}>Retry</button><button onClick={logout}>Sign out</button></>}
  </Panel></main>;

  const { me, access, today, attendance, requests, clients, projects, tasks, people, payroll, messages, settings, balances } = data;
  const activePeople = people.filter((person) => person.isActive);
  const employeeOptions = activePeople.map((person) => [person._id, person.name]);
  const personName = (id) => id === me.id ? me.name : people.find((person) => person._id === id)?.name || "Team member";
  const todayEntry = attendance.find((entry) => entry.day === today && entry.user === me.id);
  const pending = requests.filter((item) => item.status === "Pending");
  const myTasks = tasks.filter((task) => task.assignee === me.id && task.status !== "Completed");
  const project = projects.find((item) => item._id === projectId) || projects[0];
  const manages = project && (access.accounts || me.id === project.manager);
  const priorContacts = [...new Map(messages.filter((item) => item.sender !== me.id && !activePeople.some((person) => person._id === item.sender))
    .map((item) => [item.sender, item.senderName])).entries()];
  const board = tasks.filter((task) => task.project === project?._id && task.name.toLowerCase().includes(taskSearch.toLowerCase()));
  const tabs = ["Overview", "Attendance", "Requests", "Projects", "Payroll", "Messages", ...(access.people ? ["People"] : []), ...(access.accounts ? ["Settings"] : [])];

  return <div className={styles.shell}>
    <aside className={styles.sidebar}>
      <div className={styles.brand}><span>DD</span> Decors Digital</div>
      <nav aria-label="Workspace">{tabs.map((name) => <button key={name} onClick={() => setTab(name)} aria-current={name === tab ? "page" : undefined}>{name}</button>)}
        {access.finance && <a href="/admin/expenses/">Finance tracker ↗</a>}
      </nav>
      <div className={styles.account}><strong>{me.name}</strong><small>{roleNames[me.role]}</small><button onClick={logout}>Sign out</button></div>
    </aside>
    <main className={styles.content}>
      <header className={styles.header}><div><p>Workspace / {tab}</p><h1>{tab}</h1></div><time dateTime={today}>{today}</time></header>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      <fieldset disabled={busy} className={styles.body}>
        {["Overview", "Attendance"].includes(tab) && <Panel title="Today’s attendance">
          <div className={styles.row}><div><strong>{todayEntry?.status || "Ready to check in"}</strong>
            {todayEntry && <p className={styles.muted}>{clock.format(new Date(todayEntry.checkIn))}{todayEntry.checkOut && " – " + clock.format(new Date(todayEntry.checkOut))}</p>}</div>
            {!todayEntry?.checkOut && <button className={styles.primary} onClick={() => submit({ action: todayEntry ? "checkOut" : "checkIn" })}>{todayEntry ? "Check out" : "Check in"}</button>}</div>
        </Panel>}
        {tab === "Overview" && <div className={styles.grid}>
          <Panel title="My open tasks"><strong className={styles.metric}>{myTasks.length}</strong><button onClick={() => setTab("Projects")}>Open projects</button></Panel>
          <Panel title="Pending requests"><strong className={styles.metric}>{pending.length}</strong><button onClick={() => setTab("Requests")}>Open requests</button></Panel>
          <Panel title="Active projects"><strong className={styles.metric}>{projects.length}</strong><button onClick={() => setTab("Projects")}>View projects</button></Panel>
        </div>}
        {tab === "Attendance" && <Panel title="Attendance history"><Rows items={attendance} empty="No attendance recorded." render={(entry) => <div className={styles.row}>
          <div><strong>{personName(entry.user)}</strong><p>{entry.day} · {entry.status}</p></div>
          <div>{clock.format(new Date(entry.checkIn))}{entry.checkOut && " – " + clock.format(new Date(entry.checkOut))}
            {entry.checkOut && <p>{((new Date(entry.checkOut) - new Date(entry.checkIn)) / 3600000).toFixed(2)} hours</p>}</div>
        </div>} /></Panel>}
        {tab === "Requests" && <>
          {access.people && <Panel title="Annual leave entitlement"><Form action="leaveEntitlement" submit={submit} label="Set entitlement">
            <Field name="user" label="Employee" options={employeeOptions} /><Field name="days" label="Days this calendar year" type="number" min="0" max="366" step="0.5" />
          </Form></Panel>}
          <Panel title="Leave balance"><Rows items={balances} empty="No leave entitlement configured for this year." render={(item) => <div className={styles.row}><strong>{personName(item.user)}</strong><span>{(item.entitlement - item.used) / 100} days remaining</span></div>} /></Panel>
          <Panel title="New request"><Form action="request" submit={submit} label="Submit request">
            <Field name="type" label="Request type" options={requestTypes} /><Field name="start" label="Start date" type="date" defaultValue={today} />
            <Field name="end" label="End date" type="date" defaultValue={today} /><Field name="detail" label="Reason or details" maxLength={2000} />
          </Form></Panel>
          <Panel title={access.people ? "Team requests" : "My requests"}><Rows items={requests} empty="No requests submitted." render={(item) => <>
            <div className={styles.row}><strong>{item.type} · {personName(item.user)}</strong><span className={styles.status}>{item.status}</span></div>
            <p>{item.start} to {item.end} · {item.detail}</p>{item.decision && <p>{item.decision}</p>}
            {access.people && item.status === "Pending" && item.user !== me.id && <Form action="decideRequest" submit={(values) => submit({ ...values, id: item._id })} label="Save decision">
              <Field name="status" label="Decision" options={["Approved", "Rejected"]} />
              {item.type === "Leave" && <Field name="days" label="Chargeable days if approved" type="number" min="0.5" step="0.5" required={false} />}
              <Field name="detail" label="Review comment" maxLength={1000} />
            </Form>}
          </>} /></Panel>
        </>}
        {tab === "Projects" && <>
          {access.projects && <div className={styles.grid}>
            <Panel title="New client"><Form action="client" submit={submit} label="Create client"><Field name="name" label="Client name" /></Form></Panel>
            <Panel title="New project"><Form action="project" submit={submit} label="Create project">
              <Field name="name" label="Project name" /><Field name="client" label="Client" options={clients.map((client) => [client._id, client.name])} />
              <Field name="deadline" label="Deadline" type="date" /><Field name="members" label="Team members" options={employeeOptions} multiple required={false} />
            </Form></Panel>
          </div>}
          <Panel title="Project board">
            {project ? <>
              <div className={styles.form}>
                <label>Project<select value={project._id} onChange={(event) => setProjectId(event.target.value)}>{projects.map((item) => <option key={item._id} value={item._id}>{clients.find((client) => client._id === item.client)?.name} / {item.name}</option>)}</select></label>
                <label>Search tasks<input type="search" value={taskSearch} onChange={(event) => setTaskSearch(event.target.value)} /></label>
              </div>
              {manages && <details><summary>Assign a task</summary><Form action="task" label="Create task" submit={(values) => submit({ ...values, project: project._id })}>
                <Field name="name" label="Task title" /><Field name="detail" label="Description" maxLength={2000} />
                <Field name="assignee" label="Assignee" options={employeeOptions.filter(([id]) => project.members.includes(id))} />
                <Field name="priority" label="Priority" options={["Low", "Normal", "High"]} /><Field name="deadline" label="Deadline" type="date" />
              </Form></details>}
              <div className={styles.board} tabIndex={0} aria-label="Kanban columns">{statuses.map((status) => {
                const column = board.filter((task) => task.status === status);
                return <section key={status} aria-label={status} onDragOver={(event) => {
                  if (event.dataTransfer.types.includes("application/x-decors-task")) event.preventDefault();
                }} onDrop={(event) => {
                  event.preventDefault();
                  const task = board.find((item) => item._id === event.dataTransfer.getData("application/x-decors-task"));
                  if (task && taskTransition(task.status, status, manages, task.assignee === me.id)) submit({ action: "moveTask", id: task._id, status });
                }}><h3>{status} <span>{column.length}</span></h3><Rows items={column} empty="No tasks" render={(task) => {
                  const moves = statuses.filter((to) => taskTransition(task.status, to, manages, task.assignee === me.id));
                  return <article draggable={moves.length > 0} onDragStart={(event) => event.dataTransfer.setData("application/x-decors-task", task._id)}>
                    <strong>{task.name}</strong><p>{task.detail}</p><p className={styles.muted}>{personName(task.assignee)} · {task.priority} · {task.deadline}</p>
                    {moves.length > 0 && <label>Move task<select value="" onChange={(event) => submit({ action: "moveTask", id: task._id, status: event.target.value })}>
                      <option value="" disabled>Select status</option>{moves.map((to) => <option key={to}>{to}</option>)}
                    </select></label>}
                  </article>;
                }} /></section>;
              })}</div>
            </> : <p className={styles.muted}>No projects available.</p>}
          </Panel>
        </>}
        {tab === "Payroll" && <>
          {access.payroll && <Panel title="Create payroll draft"><Form action="payroll" submit={submit} label="Create draft">
            <Field name="user" label="Employee" options={employeeOptions} /><Field name="period" label="Payroll month" type="month" />
            <Field name="basic" label="Basic salary in BDT" inputMode="decimal" /><Field name="additions" label="Additional earnings in BDT" defaultValue="0" inputMode="decimal" />
            <Field name="deductions" label="Deductions in BDT" defaultValue="0" inputMode="decimal" /><Field name="reason" label="Adjustment reason" required={false} />
          </Form></Panel>}
          <Panel title="Payslips"><Rows items={payroll} empty="No payslips available." render={(item) => {
            const next = { Draft: "Review", Review: "Approved", Approved: "Paid" }[item.status];
            const available = ["Approved", "Paid"].includes(item.status);
            return <><div className={styles.row}><strong>{item.employee} · {item.period}</strong><span className={styles.status}>{item.status}</span></div>
              <p>Net pay {bdt.format(item.net / 100)}</p>
              {item.delivery && access.people && <p>Email delivery {item.delivery}</p>}
              <div className={styles.actions}>
                {available && <button onClick={() => submit({ action: "payslip", id: item._id })}>Download PDF</button>}
                {available && access.people && !["Sent", "Sending"].includes(item.delivery) && <button onClick={() => submit({ action: "emailPayslip", id: item._id })}>Email approved payslip</button>}
                {next && next !== "Paid" && payrollTransition(item.status, next, access) && <button onClick={() => submit({ action: "payrollStatus", id: item._id, status: next })}>{next === "Review" ? "Submit for review" : "Approve and lock"}</button>}
              </div>
              {next === "Paid" && access.pay && <Form action="payrollStatus" label="Mark paid" submit={(values) => submit({ ...values, id: item._id, status: next })}><Field name="reference" label="Payment reference" /></Form>}
            </>;
          }} /></Panel>
        </>}
        {tab === "Messages" && <Panel title="Direct messages">
          <label>Team member<select value={thread} onChange={(event) => setThread(event.target.value)}>
            <option value="">Select a conversation</option>{employeeOptions.filter(([id]) => id !== me.id).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            {priorContacts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          {thread && <><Rows items={messages.filter((item) => item.participants.includes(thread)).reverse()} empty="No messages yet." render={(item) => <>
            <strong>{item.senderName}</strong><p className={styles.message}>{item.body}</p><small>{dhakaDateLabel(item.createdAt)} · {clock.format(new Date(item.createdAt))}</small>
          </>} />
          <Form action="message" label="Send message" submit={(values) => submit({ ...values, recipient: thread })}><Field name="body" label="Message" maxLength={4000} /></Form></>}
        </Panel>}
        {tab === "People" && <>
          {access.accounts && <Panel title="Create workspace account"><Form action="createAccount" submit={submit} label="Create account">
            <Field name="name" label="Full name" /><Field name="email" label="Work email" type="email" />
            <Field name="designation" label="Designation" /><Field name="department" label="Department" /><Field name="joined" label="Joining date" type="date" />
            <Field name="role" label="Role" options={Object.entries(roleNames).filter(([role]) => role !== "admin")} />
            <Field name="password" label="Initial password" type="password" minLength={12} maxLength={72} autoComplete="new-password" />
          </Form></Panel>}
          <Panel title="Employee directory"><Rows items={people} empty="No employee accounts yet." render={(person) => <>
            <div className={styles.row}><strong>{person.name}</strong><span className={styles.status}>{roleNames[person.workspaceRole]}</span></div>
            <p>{person.designation} · {person.department} · {person.email} · {person.joined}</p>
            {access.accounts && <div className={styles.actions}>
              <button onClick={() => submit({ action: "setAccountActive", id: person._id, active: !person.isActive })}>{person.isActive ? "Deactivate" : "Reactivate"}</button>
              {person.isActive && !person.emailVerifiedAt && <button onClick={() => {
                if (window.confirm("Confirm that you independently verified this employee's work email.")) submit({ action: "verifyEmail", id: person._id });
              }}>Mark email verified</button>}
              {person.emailVerifiedAt && <span>Work email verified</span>}
            </div>}
          </>} /></Panel>
        </>}
        {tab === "Settings" && <Panel title="Attendance policy"><Form action="attendancePolicy" submit={submit} label="Save attendance policy">
          <Field name="start" label="Office start time in Dhaka" type="time" defaultValue={settings?.start} />
          <Field name="grace" label="Grace period in minutes" type="number" min="0" max="180" defaultValue={settings?.grace} />
        </Form></Panel>}
      </fieldset>
    </main>
  </div>;
}

function dhakaDateLabel(timestamp) {
  return new Intl.DateTimeFormat("en-BD", { timeZone: "Asia/Dhaka", dateStyle: "medium" }).format(new Date(timestamp));
}

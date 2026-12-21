"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import { firstAttendanceCorrectionDay, payrollTransition, datedRequestTypes, ratingFields, requestTypes, statuses, taskTransition } from "../operations/rules.mjs";
import { Brand, ConfirmationDialog, Icon, WorkspaceLoader } from "./workspace-ui";
import { WorkspaceInbox, Conversation, TaskWindow, PdfPreview } from "./workspace-panels";
import { usernameHelp, usernamePattern } from "../operations/username.mjs";
import { departments, designations } from "../operations/employee.mjs";
import AttendanceMap from "./attendance-map";
import { notifyWorkspaceChanged, useLiveRefresh } from "./live-sync";
import styles from "./workspace.module.css";

const endpoint = "/api/admin/operations/";
const bdt = new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT" });
const clock = new Intl.DateTimeFormat("en-BD", { timeZone: "Asia/Dhaka", hour: "numeric", minute: "2-digit" });
const attendanceTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const descriptions = {
  Overview: "Track your work and see what needs your attention.",
  Time: "Track time on assigned tasks and review manual entries.",
  Attendance: "Check in, check out, and review recorded working hours.",
  Requests: "Submit leave, WFH, or overtime and track decisions.",
  Projects: "Organize client work and move tasks through review.",
  Payroll: "Access payslips and track payroll periods.",
  Messages: "Catch up with your team in private conversations.",
  People: "Review employee registrations and manage your directory.",
  Settings: "Set workplace rules for attendance.",
  Announcements: "Read office notices and announcements.",
  Requisition: "Submit supply and service requests or review employee needs.",
  Rating: "Share anonymous workplace feedback.",
  Profile: "Review your employment details and update your contact information.",
};
const roleNames = { admin: "Super admin", hr: "HR manager", finance: "Finance manager", "project-manager": "Project manager", employee: "Employee" };

function Field({ name, label, options, multiple, type = "text", required = true, ...props }) {
  return <label>{label}{options ? <select name={name} required={required} multiple={multiple} defaultValue={props.defaultValue ?? (multiple ? [] : "")}>
    {!multiple && !options.some((option) => Array.isArray(option) && option[0] === "") && <option value="">Select {label.toLowerCase()}</option>}
    {options.map((option) => {
      const [value, text] = Array.isArray(option) ? option : [option, option];
      return <option key={value} value={value}>{text}</option>;
    })}
  </select> : <input name={name} type={type} required={required} {...props} />}</label>;
}

function Panel({ title, children }) {
  return <section className={styles.panel}><header className={styles.panelHeading}><h2>{title}</h2></header><div className={styles.panelBody}>{children}</div></section>;
}

function Expandable({ title, children }) {
  return <details className={styles.expandable}><summary>{title}</summary><div>{children}</div></details>;
}

function Form({ action, submit, children, label, keepValues = false, className = styles.form }) {
  return <form className={className} onSubmit={async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const values = Object.fromEntries(data);
    if (data.has("members")) values.members = data.getAll("members");
    if (action === "attendancePolicy") values.workingDays = data.getAll("workingDays");
    if (await submit({ ...values, action }, form) && !keepValues) form.reset();
  }}>{children}<button className={styles.primary}>{label}</button></form>;
}

function Rows({ items, empty, render }) {
  return items.length ? <ul className={styles.rows}>{items.map((item) => <li key={item._id}>{render(item)}</li>)}</ul> : <p className={styles.muted}>{empty}</p>;
}

export default function Workspace() {
  const [data, setData] = useState(null);
  const loadVersion = useRef(0);
  const moreVersion = useRef(0);
  const attendanceVersion = useRef(0);
  const [pdfPreview, setPdfPreview] = useState(null);
  const [more, setMore] = useState(null);
  const [requestType, setRequestType] = useState("");
  const [reportMode, setReportMode] = useState("month");
  const [unread, setUnread] = useState(0);
  const [muteMessages, setMuteMessages] = useState(false);
  const [payrollSummary, setPayrollSummary] = useState({ basic: 0, additions: 0, deductions: 0 });
  const netDraft = payrollSummary.basic + payrollSummary.additions - payrollSummary.deductions;
  const [tab, setTab] = useState("Overview");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [taskSearch, setTaskSearch] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => setCollapsed(localStorage.getItem("decors-sidebar") === "collapsed"), []);
  const [thread, setThread] = useState("team");
  const [openedTask, setOpenedTask] = useState("");
  const [editTask, setEditTask] = useState(false);
  const [projectView, setProjectView] = useState("board");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [channelSearch, setChannelSearch] = useState("");
  const [showChannels, setShowChannels] = useState(false);
  const [theme, setTheme] = useState("system");
  const [attendancePerson, setAttendancePerson] = useState("");
  const [attendanceHistory, setAttendanceHistory] = useState(null);
  const [notice, setNotice] = useState("");
  const [payrollEmployee, setPayrollEmployee] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3200);
    return () => clearTimeout(timer);
  }, [notice]);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    const response = await fetch(endpoint, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) {
      if ([401, 403].includes(response.status) && version === loadVersion.current) {
        setData(null);
        setError(result.message || "Sign in to continue.");
      }
      throw new Error(result.message);
    }
    if (version === loadVersion.current) setData((old) => JSON.stringify(old) === JSON.stringify(result) ? old : result);
  }, []);

  const refreshMore = useCallback(async (section) => {
    const version = ++moreVersion.current;
    const query = section === "Rating" ? "ratings" : "announcements";
    const response = await fetch(endpoint + "?" + query, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load " + section.toLowerCase() + ".");
    const result = await response.json();
    if (version === moreVersion.current) setMore((old) =>
      old?.tab === section && JSON.stringify(old.value) === JSON.stringify(result) ? old : { tab: section, value: result });
  }, []);
  const hasData = Boolean(data);
  useEffect(() => setMuteMessages(localStorage.getItem("decor-message-badge") === "muted"), []);
  useEffect(() => { load().catch((failure) => setError(failure.message)); }, [load]);
  useLiveRefresh(load, 6000, hasData);

  const refreshSection = useCallback(() => refreshMore(tab), [refreshMore, tab]);
  useLiveRefresh(refreshSection, 5000, hasData && ["Announcements", "Rating"].includes(tab));

  const refreshMessageBadge = useCallback(async () => {
    const response = await fetch(endpoint + "?messagesUnread=1", { cache: "no-store" });
    if (response.ok) setUnread((await response.json()).count);
  }, []);
  useLiveRefresh(refreshMessageBadge, 5000, hasData && !muteMessages);
  useEffect(() => { if (hasData && !muteMessages) void refreshMessageBadge().catch(() => {}); }, [tab, thread, hasData, muteMessages, refreshMessageBadge]);

  const refreshAttendance = useCallback(async () => {
    const version = ++attendanceVersion.current;
    const response = await fetch(endpoint + "?attendanceUser=" + encodeURIComponent(attendancePerson), { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);
    if (version === attendanceVersion.current) setAttendanceHistory((old) => {
      const next = { ...result, person: attendancePerson };
      return JSON.stringify(old) === JSON.stringify(next) ? old : next;
    });
  }, [attendancePerson]);
  useLiveRefresh(refreshAttendance, 6000, hasData && tab === "Attendance");
  useEffect(() => {
    const saved = localStorage.getItem("decors-workspace-theme");
    if (["system", "light", "dark"].includes(saved)) setTheme(saved);
  }, []);

  function changeTheme(value) {
    setTheme(value);
    localStorage.setItem("decors-workspace-theme", value);
  }

  function openNotification(item) {
    setTab(item.tab);
    setNavOpen(false);
    if (item.tab === "Attendance") setAttendancePerson(item.subject || "");
    if (item.tab === "Messages") {
      const taskId = item.subject?.startsWith("task:") ? item.subject.slice(5) : "";
      const task = taskId && data?.tasks.find((entry) => entry._id === taskId);
      if (task) { setProjectId(task.project); setOpenedTask(task._id); setEditTask(false); setTab("Projects"); }
      else setThread(item.subject || "team");
    }
  }

  async function submit(input) {
    if (busy) return false;
    if (input.fileError) {
      setError("Attach a file up to 1 MB.");
      return false;
    }
    setBusy(true);
    setPublishing(["publishAnnouncement", "deliverAnnouncement"].includes(input.action));
    setError("");
    setNotice("");
    let announcementPublished = false;
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      if (!response.ok) throw new Error((await response.json()).message);
      if (["payslip", "downloadAttachment", "attendanceReport", "annualPayrollReport"].includes(input.action)) {
        const blob = await response.blob();
        const filename = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1]
          || input.filename || "salary-invoice.pdf";
        if (input.action === "payslip" && input.preview) {
          setPdfPreview({ blob, filename });
        } else {
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = filename;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
      } else if (["publishAnnouncement", "deliverAnnouncement"].includes(input.action)) {
        const published = await response.json();
        const announcement = published.announcement || input.id;
        announcementPublished = input.action === "publishAnnouncement";
        if (announcementPublished) setNotice("Announcement published. Sending emails…");
        await refreshMore("Announcements").catch(() => {});
        notifyWorkspaceChanged();
        let remaining = published.remaining ?? 1;
        while (remaining > 0) {
          const delivery = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "deliverAnnouncement", id: announcement }) });
          if (!delivery.ok) throw new Error("The notice is published. Announcement emails are pending; review delivery and continue when ready.");
          ({ remaining } = await delivery.json());
          await refreshMore("Announcements").catch(() => {});
        }
        await refreshMore("Announcements").catch(() => {});
        setNotice(input.action === "publishAnnouncement" ? "Announcement published. Check its email delivery status." : "Announcement email delivery updated.");
      } else if (input.action !== "message") {
        await load().catch(() => {});
        setNotice(input.action === "emailPayslip" ? "Salary invoice email sent." : input.action === "requestDetailsReview" ? "Review requested." : "Saved.");
      }
      notifyWorkspaceChanged();
      return true;
    } catch (failure) {
      if (["publishAnnouncement", "deliverAnnouncement"].includes(input.action)) await refreshMore("Announcements").catch(() => {});
      if (["emailPayslip", "publishAnnouncement", "deliverAnnouncement"].includes(input.action)) await load().catch(() => {});
      notifyWorkspaceChanged();
      setError(failure.message);
      return announcementPublished;
    } finally {
      setBusy(false);
      setPublishing(false);
    }
  }

  async function logout() {
    await fetch("/api/admin/logout/", { method: "POST" }).catch(() => {});
    await signOut({ callbackUrl: "/admin/auth/signin/" });
  }

  const confirmAction = (title, description, label, run, danger = false) => setConfirmation({ title, description, label, run, danger });
  const confirmLogout = () => confirmAction("Sign out?", "You’ll need to sign in again to access your workspace.", "Sign out", logout);
  const dialog = confirmation && <ConfirmationDialog confirmation={confirmation} dismiss={() => setConfirmation(null)} />;

  if (!data && !error) return <WorkspaceLoader />;
  if (!data) return <main className={styles.loading}><Panel title="Decor's OS">
    <p role={error ? "alert" : "status"}>{error || "Loading your workspace…"}</p>
    {error && <><button onClick={() => load().then(() => setError("")).catch((failure) => setError(failure.message))}>Retry</button><button onClick={confirmLogout}>Sign out</button></>}
  </Panel>{dialog}</main>;

  const { me, access, today, attendance, requests, clients, projects, tasks, people, payroll, messages, settings, balances, timeEntries, timer, pendingTime, taskTotals, officeNetwork, ownBankDetails, bankProfiles = [] } = data;
  const banking = new Map(bankProfiles.map((item) => [item._id, item]));
  const selectedBank = banking.get(payrollEmployee);
  const pendingDetails = access.accounts ? people.flatMap((person) => ["profile", "bank"].filter((section) => person.detailReview?.[section]?.status === "Pending").map((section) => ({ person, section, review: person.detailReview[section] }))) : [];
  const activePeople = people.filter((person) => person.isActive);
  const employeeOptions = activePeople.map((person) => [person._id, person.name]);
  const personName = (id) => id === me.id ? me.name : people.find((person) => person._id === id)?.name || "Team member";
  const todayEntry = attendance.find((entry) => entry.day === today && entry.user === me.id);
  const pending = requests.filter((item) => item.status === "Pending");
  const myTasks = tasks.filter((task) => task.assignee === me.id && task.status !== "Completed");
  const project = projects.find((item) => item._id === projectId) || projects[0];
  const manages = project && (access.accounts || me.id === project.manager);
  const priorContacts = [...new Map(messages.filter((item) => item.participants && item.sender !== me.id && !activePeople.some((person) => person._id === item.sender))
    .map((item) => [item.sender, item.senderName])).entries()];
  const board = tasks.filter((task) => task.project === project?._id && (!assigneeFilter || task.assignee === assigneeFilter) && task.name.toLowerCase().includes(taskSearch.toLowerCase()));
  const visibleAttendancePerson = (access.people && people.find((person) => person._id === attendancePerson)) || me;
  const attendanceEmployee = { ...visibleAttendancePerson, id: visibleAttendancePerson._id || me.id };
  const firstCorrectionDay = firstAttendanceCorrectionDay(today);
  const attendanceReady = attendanceHistory?.person === attendancePerson ? attendanceHistory : null;
  const loggedMinutes = new Map(taskTotals.map((item) => [item._id, item.minutes]));
  const projectMembers = employeeOptions.filter(([id]) => project?.members.includes(id));
  const canReviewTask = (task) => manages || (task.supervisor === me.id && task.assignee !== me.id);
  const taskDraft = tasks.find((task) => task._id === openedTask && task.project === project?._id);
  const chatProjects = projects.map((item) => ["project:" + item._id, item.name]);
  const chatClients = clients.filter((item) => projects.some((project) => project.client === item._id)).map((item) => ["client:" + item._id, item.name]);
  const channel = thread === "team" ? "team" : thread.split(":")[0];
  const room = thread.slice(channel.length + 1);
  const chatGroups = [
    ["Workspace", [["team", "General"]]],
    ["Projects", chatProjects],
    ["Clients", chatClients],
    ["Direct messages", [...employeeOptions.filter(([id]) => id !== me.id), ...priorContacts].map(([id, name]) => ["direct:" + id, name])],
  ];
  const chatTitle = chatGroups.flatMap(([, items]) => items).find(([id]) => id === thread)?.[1] || "Conversation";
  const tabs = ["Overview", "Attendance", "Requests", "Requisition", "Projects", "Time", "Payroll", "Messages", "Announcements", "Rating", ...(access.people ? ["People"] : []), ...(access.accounts ? ["Settings"] : ["Profile"])];

  return <div className={styles.shell} data-theme={theme} data-collapsed={collapsed}>
    <aside className={styles.sidebar}>
      <div className={styles.sideHeader}><Brand /><button className={styles.collapseSidebar} type="button" aria-controls="workspace-nav" aria-expanded={!collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => { setCollapsed(!collapsed); localStorage.setItem("decors-sidebar", collapsed ? "expanded" : "collapsed"); }}><Icon name="Sidebar" /></button><button className={styles.mobileMenu} aria-controls="workspace-nav" aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}>{navOpen ? "Close" : "Menu"}</button></div>
      <nav id="workspace-nav" className={navOpen ? styles.navOpen : undefined} aria-label="Workspace">{tabs.map((name) => <button key={name} aria-label={name === "Messages" && !muteMessages && unread ? "Messages, " + unread + " unread" : name === "Profile" ? "My settings" : name} title={name === "Profile" ? "My settings" : name} onClick={() => { setTab(name); setNavOpen(false); }} aria-current={name === tab ? "page" : undefined}><Icon name={name === "Time" ? "Attendance" : name} /><span className={styles.navLabel}>{name === "Profile" ? "My settings" : name}</span>{name === "Time" && pendingTime > 0 && <span className={styles.count}>{pendingTime}</span>}{name === "Messages" && !muteMessages && unread > 0 && <span className={styles.messageCount} aria-label={unread + " unread messages"}>{unread >= 100 ? "99+" : unread}</span>}</button>)}
        {access.finance && <a href="/admin/expenses/" aria-label="Finance tracker" title="Finance tracker"><Icon name="Finance" /><span className={styles.navLabel}>Finance tracker</span><Icon name="Arrow" /></a>}
      </nav>
      <div className={styles.account}><span className={styles.avatar}>{me.name.slice(0, 1).toUpperCase()}</span><div className={styles.navLabel}><strong>{me.name}</strong><small>{roleNames[me.role]}</small></div><button onClick={confirmLogout} aria-label="Sign out" title="Sign out"><Icon name="Logout" /></button></div>
    </aside>
    <main className={styles.content}>
      <header className={styles.header}>
        <div><h1>{tab === "Profile" ? "My settings" : tab}</h1><p>{descriptions[tab]}</p></div>
        <div className={styles.toolbar}>
          <label className={styles.themeControl}><Icon name="Theme" /><select aria-label="Workspace theme" value={theme} onChange={(event) => changeTheme(event.target.value)}>
            <option value="system">System theme</option><option value="light">Light theme</option><option value="dark">Dark theme</option>
          </select></label>
          <WorkspaceInbox onNavigate={openNotification} activeThread={tab === "Messages" ? thread : tab === "Projects" && openedTask ? "task:" + openedTask : ""} />
        </div>
      </header>
      {busy && !publishing && <WorkspaceLoader overlay />}
      {pdfPreview && <PdfPreview document={pdfPreview} close={() => setPdfPreview(null)} />}
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {notice && <div className={styles.saveToast} role="status"><span aria-hidden="true">✓</span>{notice}</div>}
      <fieldset disabled={busy} className={styles.body}>
        {["Overview", "Attendance"].includes(tab) && <section className={styles.workday}>
          <div><div className={styles.metricIcon} data-tone="teal"><Icon name="Attendance" /></div><div><h2>Today’s attendance</h2><p>{todayEntry?.status || "You haven’t checked in yet."}
            {todayEntry && " · " + clock.format(new Date(todayEntry.checkIn)) + (todayEntry.checkOut ? " – " + clock.format(new Date(todayEntry.checkOut)) : "")}</p>{officeNetwork?.enabled && <p>{officeNetwork.allowed ? "Office network verified." : "Office network required for clock-in and clock-out."}</p>}</div></div>
          {!todayEntry?.checkOut && <button className={styles.primary} onClick={() => submit({ action: todayEntry ? "checkOut" : "checkIn" })}>{todayEntry ? "Check out" : "Check in"}<Icon name="Arrow" /></button>}
        </section>}
        {tab === "Overview" && <>
          <div className={styles.metrics}>{[
            ["My open tasks", myTasks.length, "Projects", "blue"],
            ["Pending requests", pending.length, "Requests", "amber"],
            ["Active projects", projects.length, "Projects", "violet"],
          ].map(([label, count, destination, tone]) => <button key={label} className={styles.metricCard} data-tone={tone} onClick={() => setTab(destination)}>
            <span><span className={styles.metricIcon} data-tone={tone}><Icon name={destination} /></span><Icon name="Arrow" /></span><strong>{count}</strong><span>{label}</span>
          </button>)}</div>
          <Panel title="My upcoming work"><Rows items={[...myTasks].sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 5)} empty="No open tasks assigned to you." render={(task) => <div className={styles.row}><div><strong>{task.name}</strong><p>Due {task.deadline}</p></div><span className={styles.status} data-status={task.status}>{task.status}</span></div>} /></Panel>
        </>}
        {tab === "Attendance" && <>
          <Panel title="Attendance activity">
            {access.people && <label>Employee<select value={attendancePerson} onChange={(event) => setAttendancePerson(event.target.value)}><option value="">My attendance</option>{employeeOptions.filter(([id]) => id !== me.id).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
            {attendanceReady ? <AttendanceMap today={today} employee={attendanceEmployee} attendance={attendanceReady.attendance} requests={attendanceReady.leave} policy={settings} /> : <p role="status">Loading attendance activity…</p>}
          </Panel>
          {access.accounts && <Panel title="Correct attendance">
            <p>Manage records for {attendanceEmployee.name} for the last eight calendar days, including today. Times are in Dhaka time.</p>
            <Expandable title="Add attendance record" key={attendanceEmployee.id}>
              <Form action="addAttendance" submit={(values) => submit({ ...values, user: attendanceEmployee.id })} label="Add record">
                <Field name="day" label="Date" type="date" min={firstCorrectionDay} max={today} />
                <Field name="checkIn" label="Check-in" type="time" />
                <Field name="checkOut" label="Check-out (optional)" type="time" required={false} />
              </Form>
            </Expandable>
          </Panel>}
          <Panel title="Attendance PDF">
            <label>Report period<select value={reportMode} onChange={(event) => setReportMode(event.target.value)}><option value="month">Monthly</option><option value="custom">Custom date range</option></select></label>
            <Form key={reportMode} action="attendanceReport" keepValues label="Download attendance PDF"
              submit={(values) => submit({ ...values, user: attendanceEmployee.id })}>
              {reportMode === "month" ? <Field name="month" label="Month" type="month" defaultValue={today.slice(0, 7)} /> : <>
                <Field name="start" label="Start date" type="date" defaultValue={today.slice(0, 7) + "-01"} />
                <Field name="end" label="End date" type="date" defaultValue={today} />
              </>}
            </Form>
          </Panel>
          <Panel title="Attendance history"><Rows items={attendanceReady?.attendance || []} empty="No attendance recorded." render={(entry) => <>
            <div className={styles.row}>
              <div><strong>{personName(entry.user)}</strong><p>{entry.day} · {entry.status}</p></div>
              <div>{clock.format(new Date(entry.checkIn))}{entry.checkOut && " – " + clock.format(new Date(entry.checkOut))}
                {entry.checkOut && <p>{((new Date(entry.checkOut) - new Date(entry.checkIn)) / 3600000).toFixed(2)} hours</p>}</div>
            </div>
            {access.accounts && entry.day >= firstCorrectionDay && entry.day <= today && <Expandable title={"Manage " + entry.day}>
              <Form action="editAttendance" submit={(values) => submit({ ...values, user: entry.user, day: entry.day, version: entry.updatedAt || entry.createdAt || "" })} label="Save correction" keepValues>
                <Field name="checkIn" label="Check-in (Dhaka time)" type="time" step="1" defaultValue={attendanceTime.format(new Date(entry.checkIn))} />
                <Field name="checkOut" label="Check-out (optional)" type="time" step="1" required={false} defaultValue={entry.checkOut ? attendanceTime.format(new Date(entry.checkOut)) : ""} />
              </Form>
              <button type="button" className={styles.danger} onClick={() => confirmAction("Delete attendance record?", personName(entry.user) + " · " + entry.day + ". This cannot be undone.", "Delete record",
                () => submit({ action: "deleteAttendance", user: entry.user, day: entry.day, version: entry.updatedAt || entry.createdAt || "" }), true)}><Icon name="Delete" />Delete record</button>
            </Expandable>}
          </>} /></Panel>
        </>}
        {tab === "Requests" && <>
          {access.people && <Panel title="Annual leave entitlement"><Form action="leaveEntitlement" submit={submit} label="Set entitlement">
            <Field name="user" label="Employee" options={employeeOptions} /><Field name="days" label="Days this calendar year" type="number" min="0" max="366" step="0.5" />
          </Form></Panel>}
          <Panel title="Leave balance"><Rows items={balances} empty="No leave entitlement configured for this year." render={(item) => <div className={styles.row}><strong>{personName(item.user)}</strong><span>{(item.entitlement - item.used) / 100} days remaining</span></div>} /></Panel>
          <Panel title="New request"><Form action="request" submit={async (values) => {
            const saved = await submit(values);
            if (saved) setRequestType("");
            return saved;
          }} label="Submit request">
            <label>Request type<select name="type" required value={requestType} onChange={(event) => setRequestType(event.target.value)}>
              <option value="">Select request type</option>{requestTypes.filter((type) => type !== "Requisition").map((type) => <option key={type}>{type}</option>)}
            </select></label>
            {datedRequestTypes.includes(requestType) && <>
              <Field name="start" label="Start date" type="date" defaultValue={today} />
              <Field name="end" label="End date (optional)" type="date" required={false} />
            </>}
            <Field name="detail" label="Reason or details" maxLength={2000} />
          </Form></Panel>
          <Panel title={access.people ? "Team requests" : "My requests"}><Rows items={requests.filter((item) => item.type !== "Requisition")} empty="No requests submitted." render={(item) => <>
            <div className={styles.row}><strong>{item.type} · {personName(item.user)}</strong><span className={styles.status} data-status={item.status}>{item.status}</span></div>
            <p>{item.start && (item.start === item.end ? item.start : item.start + " to " + item.end) + " · "}{item.detail}</p>{item.decision && <p>{item.decision}</p>}
            {access.people && item.status === "Pending" && item.user !== me.id && <Form action="decideRequest" submit={(values) => submit({ ...values, id: item._id })} label="Save decision">
              <Field name="status" label="Decision" options={["Approved", "Rejected"]} />
              {item.type === "Leave" && <Field name="days" label="Chargeable days if approved" type="number" min="0.5" step="0.5" required={false} />}
              <Field name="detail" label="Review comment (optional)" required={false} maxLength={1000} />
            </Form>}
          </>} /></Panel>
        </>}
        {tab === "Requisition" && <>
          <Panel title="New requisition"><Form action="request" submit={(values) => submit({ ...values, type: "Requisition" })} label="Send to HR">
            <label>What do you need?<textarea name="detail" required maxLength={2000} rows={4} /></label>
          </Form></Panel>
          <Panel title={access.people ? "Requisitions for review" : "My requisitions"}><Rows items={requests.filter((item) => item.type === "Requisition")} empty="No requisitions yet." render={(item) => <>
            <div className={styles.row}><strong>{personName(item.user)}</strong><span className={styles.status} data-status={item.status}>{item.status}</span></div>
            <p>{item.detail}</p>{item.decision && <p>{item.decision}</p>}
            {access.people && item.status === "Pending" && item.user !== me.id && <Form action="decideRequest" submit={(values) => submit({ ...values, id: item._id })} label="Save decision">
              <Field name="status" label="Decision" options={["Approved", "Rejected"]} /><Field name="detail" label="Review comment (optional)" required={false} maxLength={1000} />
            </Form>}
          </>} /></Panel>
        </>}
        {tab === "Announcements" && <>
          {access.accounts && <Panel title="New announcement"><Form action="publishAnnouncement" label="Publish and email employees" className={styles.settingsForm} submit={(values, form) => {
            confirmAction("Publish announcement?", "This notice will appear in the portal and be emailed to active employees.", "Publish and send", async () => {
              if (await submit(values)) form.reset();
            });
            return false;
          }}>
            <Field name="title" label="Subject" maxLength={140} /><label>Office notice<textarea name="body" required rows={6} maxLength={5000} /></label>
          </Form></Panel>}
          <Panel title="Office notices"><Rows items={more?.tab === tab ? more.value : []} empty={more?.tab === tab ? "No announcements yet." : "Loading announcements…"} render={(item) => <>
            <div className={styles.row}><strong>{item.title}</strong><span>{dhakaDateLabel(item.createdAt)}</span></div>
            <p className={styles.message}>{item.body}</p>
            {access.accounts && <><p>{item.delivery.map((delivery) => delivery.count + " " + delivery.status.toLowerCase()).join(" · ") || "No email recipients"}</p>
              {item.delivery.some(({ status }) => status === "Pending") && <button onClick={() => submit({ action: "deliverAnnouncement", id: item._id })}>Continue email delivery</button>}
            </>}
          </>} /></Panel>
        </>}
        {tab === "Rating" && <>
          {!access.accounts && <Panel title="Anonymous monthly feedback">
            {more?.tab !== tab ? <p>Loading feedback…</p> : more.value.submitted ? <p>Your feedback for this month was submitted.</p> :
              <Form action="rateWorkplace" submit={submit} label="Submit anonymous rating" className={styles.settingsForm}>
                <div className={styles.settingsGrid}>{ratingFields.map(([name, label]) => <Field key={name} name={name} label={label} options={["1", "2", "3", "4", "5"]} />)}</div>
                <p>1 is poor and 5 is excellent. Please leave names and identifying details out of written feedback.</p>
                <label>What can be improved? (optional)<textarea name="comment" maxLength={1000} rows={4} /></label>
              </Form>}
          </Panel>}
          {access.accounts && <Panel title="Workplace feedback summary">
            <p>Results appear after at least three employees submit feedback for a month. Individual scores and employee identities are omitted.</p>
            <Rows items={more?.tab === tab ? more.value.summary : []} empty={more?.tab === tab ? "No month has enough responses yet." : "Loading feedback…"} render={(item) => <>
              <div className={styles.row}><strong>{item._id}</strong><span>{item.count} responses</span></div>
              <dl className={styles.profileDetails}>{ratingFields.map(([name, label]) => <div key={name}><dt>{label}</dt><dd>{item[name].toFixed(1)} / 5</dd></div>)}</dl>
              {more.value.comments.filter((entry) => entry.month === item._id).map((entry, index) => <p key={index} className={styles.message}>{entry.comment}</p>)}
            </>} />
          </Panel>}
        </>}
        {tab === "Projects" && <>
          {access.projects && <div className={styles.grid}>
            <Expandable title="New client"><Form action="client" submit={submit} label="Create client"><Field name="name" label="Client name" /></Form></Expandable>
            <Expandable title="New project"><Form action="project" submit={submit} label="Create project">
              <Field name="name" label="Project name" /><Field name="client" label="Client" options={clients.map((client) => [client._id, client.name])} />
              <Field name="description" label="Description" required={false} /><Field name="start" label="Start date" type="date" /><Field name="deadline" label="Due date" type="date" /><Field name="members" label="Team members" options={employeeOptions} multiple required={false} />
            </Form></Expandable>
          </div>}
          <Panel title="Project board">
            {project ? <>
              <div className={styles.form}>
                <label>Project<select value={project._id} onChange={(event) => { setProjectId(event.target.value); setAssigneeFilter(""); setOpenedTask(""); }}>{projects.map((item) => <option key={item._id} value={item._id}>{clients.find((client) => client._id === item.client)?.name} / {item.name}</option>)}</select></label>
                <label>Search tasks<input type="search" value={taskSearch} onChange={(event) => setTaskSearch(event.target.value)} /></label>
                <label>Assignee<select value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)}>
                  <option value="">All assignees</option>{projectMembers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select></label>
                <div className={styles.segment} aria-label="Project view">
                  <button aria-pressed={projectView === "board"} onClick={() => setProjectView("board")}>Board</button>
                  <button aria-pressed={projectView === "list"} onClick={() => setProjectView("list")}>List</button>
                </div>
              </div>
              <div className={styles.row}><div><strong>{project.state || "Active"}</strong><p>{project.start || "Start date not set"} · Due {project.deadline}</p></div><button onClick={() => { setThread("project:" + project._id); setTab("Messages"); }}>Project chat</button></div>
              {project.description && <p>{project.description}</p>}
              {manages && <details key={project._id}><summary>Edit project details</summary>
                <Form action="updateProject" keepValues label="Save project" submit={(values) => submit({ ...values, id: project._id, client: project.client })}>
                  <Field name="name" label="Project name" defaultValue={project.name} />
                  <Field name="description" label="Description" required={false} defaultValue={project.description} />
                  <Field name="start" label="Start date" type="date" defaultValue={project.start} />
                  <Field name="deadline" label="Due date" type="date" defaultValue={project.deadline} />
                  <Field name="state" label="Project status" defaultValue={project.state || "Active"} options={["Planned", "Active", "On hold", "Completed"]} />
                </Form>
              </details>}
              {manages && <details><summary>Assign a task</summary><TaskForm project={project} projectMembers={projectMembers} submit={submit} /></details>}
              {projectView === "list" && <div className={styles.taskList} aria-label="Tasks">
                {board.length ? board.map((task) => <button key={task._id} onClick={() => { setOpenedTask(task._id); setEditTask(false); }}>
                  <strong>{task.name}</strong><span>{personName(task.assignee)}</span><time>{task.deadline}</time>
                  <span className={styles.status} data-status={task.status}>{task.status}</span>
                </button>) : <p>No tasks match these filters.</p>}
              </div>}
              {taskDraft && <TaskWindow title={taskDraft.name} close={() => { setOpenedTask(""); setEditTask(false); }}>
                <div className={styles.taskWindowBody}>
                  <section className={styles.taskDetails} aria-label="Task details">
                    {error && <p className={styles.alert} role="alert">{error}</p>}
                    <div className={styles.row}><span>{project.name}</span>{manages && <button onClick={() => setEditTask(!editTask)}>{editTask ? "Cancel edit" : "Edit details"}</button>}</div>
                    {editTask ? <TaskForm key={taskDraft._id} project={project} projectMembers={projectMembers} task={taskDraft} submit={async (values) => {
                      const saved = await submit(values);
                      if (saved) setEditTask(false);
                      return saved;
                    }} /> : <>
                      <dl className={styles.taskMeta}>
                        <div><dt>Status</dt><dd><span className={styles.status} data-status={taskDraft.status}>{taskDraft.status}</span></dd></div>
                        <div><dt>Assignee</dt><dd>{personName(taskDraft.assignee)}</dd></div>
                        <div><dt>Start date</dt><dd>{taskDraft.start || "Unscheduled"}</dd></div>
                        <div><dt>Due date</dt><dd>{taskDraft.deadline}</dd></div>
                        <div><dt>Supervisor</dt><dd>{personName(taskDraft.supervisor || project.manager)}</dd></div>
                        <div><dt>Priority</dt><dd>{taskDraft.priority}</dd></div>
                        <div><dt>Logged</dt><dd>{formatDuration(loggedMinutes.get(taskDraft._id) || 0)}</dd></div>
                        <div><dt>Estimate</dt><dd>{taskDraft.estimate ? formatDuration(taskDraft.estimate) : "No estimate"}</dd></div>
                      </dl>
                      <h3>Description</h3><p className={styles.message}>{taskDraft.detail}</p>
                      <div className={styles.actions}>
                        {taskDraft.assignee === me.id && !timer && taskDraft.status !== "Completed" && <button onClick={() => submit({ action: "startTimer", task: taskDraft._id })}>Start timer</button>}
                        {statuses.some((to) => taskTransition(taskDraft.status, to, canReviewTask(taskDraft), taskDraft.assignee === me.id)) &&
                          <label>Move task<select value="" onChange={(event) => submit({ action: "moveTask", id: taskDraft._id, status: event.target.value })}>
                            <option disabled value="">Select status</option>
                            {statuses.filter((to) => taskTransition(taskDraft.status, to, canReviewTask(taskDraft), taskDraft.assignee === me.id)).map((to) => <option key={to}>{to}</option>)}
                          </select></label>}
                      </div>
                    </>}
                  </section>
                  <Conversation key={taskDraft._id} channel="task" room={taskDraft._id} title="Task comments" me={me} submit={submit} busy={busy} compact />
                </div>
              </TaskWindow>}
              {projectView === "board" && <div className={styles.board} tabIndex={0} aria-label="Kanban columns">{statuses.map((status) => {
                const column = board.filter((task) => task.status === status);
                return <section key={status} data-status={status} aria-label={status} onDragOver={(event) => {
                  if (event.dataTransfer.types.includes("application/x-decors-task")) event.preventDefault();
                }} onDrop={(event) => {
                  event.preventDefault();
                  const task = board.find((item) => item._id === event.dataTransfer.getData("application/x-decors-task"));
                  if (task && taskTransition(task.status, status, canReviewTask(task), task.assignee === me.id)) submit({ action: "moveTask", id: task._id, status });
                }}><h3>{status} <span>{column.length}</span></h3><Rows items={column} empty="No tasks" render={(task) => {
                  const moves = statuses.filter((to) => taskTransition(task.status, to, canReviewTask(task), task.assignee === me.id));
                  return <article draggable={moves.length > 0} onDragStart={(event) => event.dataTransfer.setData("application/x-decors-task", task._id)}>
                    <button className={styles.taskTitle} onClick={() => { setOpenedTask(task._id); setEditTask(false); }}>{task.name}</button><p className={styles.muted}>{personName(task.assignee)} · {task.priority}</p>
                    <p className={styles.muted}>{task.start ? "Starts " + task.start + " · " : ""}Due {task.deadline}</p>
                    <p className={styles.muted}>Supervisor: {personName(task.supervisor || project.manager)}</p>
                    <p className={styles.muted}>Logged {formatDuration(loggedMinutes.get(task._id) || 0)}{task.estimate ? " / " + formatDuration(task.estimate) + " estimated" : ""}</p>
                    {task.deadline < today && task.status !== "Completed" && <span className={styles.status} data-status="Rejected">Overdue</span>}
                    <div className={styles.actions}>
                      
                      {task.assignee === me.id && task.status !== "Completed" && !timer && <button onClick={() => submit({ action: "startTimer", task: task._id })}>Start timer</button>}
                    </div>
                    {moves.length > 0 && <label>Move task<select value="" onChange={(event) => submit({ action: "moveTask", id: task._id, status: event.target.value })}>
                      <option value="" disabled>Select status</option>{moves.map((to) => <option key={to}>{to}</option>)}
                    </select></label>}
                  </article>;
                }} /></section>;
              })}</div>}
            </> : <p className={styles.muted}>No projects available.</p>}
          </Panel>
        </>}
        {tab === "Time" && <>
          <Panel title="Task timer">{timer ? <>
            <div className={styles.row}><strong>{timer.title}</strong><TimerClock start={timer.startedAt} /></div>
            <div className={styles.actions}><button className={styles.primary} onClick={() => submit({ action: "stopTimer" })}>Stop and save</button><button onClick={() => confirmAction("Discard running timer?", "The elapsed time will be lost.", "Discard timer", () => submit({ action: "discardTimer" }), true)}>Discard timer</button></div>
          </> : <Form action="startTimer" submit={submit} label="Start timer"><Field name="task" label="Task" options={myTasks.map((item) => [item._id, item.name])} /></Form>}</Panel>
          <Panel title="Manual time entry"><Form action="manualTime" submit={submit} label="Submit for admin review">
            <Field name="task" label="Task" options={tasks.filter((item) => item.assignee === me.id || access.accounts).map((item) => [item._id, item.name])} />
            <Field name="day" label="Work date" type="date" max={today} defaultValue={today} />
            <Field name="hours" label="Hours worked" type="number" min="0.02" max="24" step="0.01" />
            <Field name="detail" label="Reason for manual entry" maxLength={1000} />
          </Form></Panel>
          <Panel title={access.accounts ? "Time entries and approvals" : "My time entries"}><Rows items={timeEntries} empty="No time entries yet." render={(entry) => <>
            <div className={styles.row}><strong>{entry.title} · {formatDuration(entry.duration)}</strong><span className={styles.status} data-status={entry.status}>{entry.status}</span></div>
            <p>{entry.day} · {personName(entry.user)}</p>{entry.detail && <p>{entry.detail}</p>}{entry.decision && <p>{entry.decision}</p>}
            {access.accounts && entry.status === "Pending" && entry.user !== me.id && <Form action="reviewTime" label="Save decision" submit={(values) => submit({ ...values, id: entry._id })}>
              <Field name="status" label="Decision" options={["Approved", "Rejected"]} />
              <Field name="detail" label="Review note" maxLength={1000} />
            </Form>}
          </>} /></Panel>
        </>}
        {tab === "Payroll" && <>
          {access.payroll && <Panel title="Create payroll draft"><Form action="payroll" className={styles.settingsForm} submit={async (values) => {
            const saved = await submit(values);
            if (saved) { setPayrollEmployee(""); setPayrollSummary({ basic: 0, additions: 0, deductions: 0 }); }
            return saved;
          }} label="Create draft">
            <div className={styles.settingsGrid}>
            <label>Employee<select name="user" value={payrollEmployee} required onChange={(event) => setPayrollEmployee(event.target.value)}>
              <option value="">Select employee</option>{employeeOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select></label>
            <Field name="period" label="Payroll month" type="month" defaultValue={today.slice(0, 7)} />
            <Field name="dueDate" label="Invoice due date (optional)" type="date" required={false} />
            </div>
            {payrollEmployee && <p>{selectedBank ? selectedBank.bankName + " · account ending " + selectedBank.lastFour : "No banking details saved for this employee yet."}</p>}
            <div className={styles.settingsGrid}>{[["basic", "Basic salary"], ["additions", "Additional earnings"], ["deductions", "Deductions"]].map(([name, label]) =>
              <Field key={name} name={name} label={label + " (BDT)"} inputMode="decimal" defaultValue={name === "basic" ? undefined : "0"}
                onChange={(event) => setPayrollSummary((previous) => ({ ...previous, [name]: Number(event.target.value) || 0 }))} />)}</div>
            <Field name="reason" label="Adjustment reason" required={false} />
            <div className={styles.payrollPreview}><span>Estimated net pay</span><strong>{bdt.format(netDraft)}</strong></div>
          </Form></Panel>}
          {access.accounts && <Panel title="Annual payroll statements"><Form action="annualPayrollReport" submit={submit} keepValues label="Download annual statement">
            <Field name="year" label="Year" inputMode="numeric" pattern="[0-9]{4}" defaultValue={today.slice(0, 4)} />
            <Field name="user" label="Employee" options={[["", "All employees"], ...people.filter((person) => !["pending", "declined"].includes(person.registrationStatus)).map((person) => [person._id, person.name])]} required={false} />
          </Form></Panel>}
          <Panel title="Payslips"><Rows items={payroll} empty="No payslips available." render={(item) => {
            const next = { Draft: "Review", Review: "Approved", Approved: "Paid" }[item.status];
            const available = ["Approved", "Paid"].includes(item.status);
            const hasPdf = !item.invoiceDeletedAt && Boolean(item.generatedAt || item.invoiceNumber || item.delivery === "Sent");
            const bank = item.invoiceBank || (access.payroll ? banking.get(item.user) : null);
            return <><div className={styles.row}><strong>{item.employee} · {item.period}</strong><span className={styles.status} data-status={item.status}>{item.status}</span></div>
              <p>Net pay {bdt.format(item.net / 100)}</p>
              {bank && <p>{bank.bankName} · account ending {bank.lastFour}</p>}
              {available && access.payroll && !hasPdf && !bank && <p>Banking details required before generating the invoice.</p>}
              {item.invoiceNumber && <p>Invoice {item.invoiceNumber}{item.invoiceDeletedAt ? " · PDF deleted" : ""}</p>}
              {available && <p className={styles.delivery} data-status={item.delivery || "Not sent"}><Icon name="Mail" />{item.delivery === "Sent" ? "Email sent" + (item.sentAt ? " · " + new Date(item.sentAt).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" }) : "") : item.delivery === "Unconfirmed" ? "Delivery unconfirmed" : item.delivery === "Failed" ? "Email failed" : item.delivery === "Sending" ? "Sending email" : "Email not sent"}</p>}
              <div className={styles.actions}>
                {available && access.payroll && item.delivery !== "Sending" && bank &&
                  <button onClick={() => submit({ action: "generatePayslip", id: item._id })}>{hasPdf ? "Regenerate PDF" : "Generate salary invoice"}</button>}
                {available && hasPdf && <><button onClick={() => submit({ action: "payslip", id: item._id, preview: true })}>Preview PDF</button><button onClick={() => submit({ action: "payslip", id: item._id })}>Download PDF</button></>}
                {available && hasPdf && access.payroll && item.delivery !== "Sending" &&
                  <button className={styles.danger} onClick={() => confirmAction("Delete salary invoice PDF?", "The payroll record and email history will be kept.", "Delete PDF",
                    () => submit({ action: "deletePayslip", id: item._id, revision: item.invoiceRevision ?? null }), true)}><Icon name="Delete" />Delete PDF</button>}
                {available && hasPdf && item.status === "Paid" && access.people && !["Sent", "Sending", "Unconfirmed"].includes(item.delivery) &&
                  <button onClick={() => confirmAction("Email salary invoice?", "The paid salary invoice will be sent to " + item.employee + ".", "Send invoice", () => submit({ action: "emailPayslip", id: item._id }))}>Email salary invoice</button>}
                {next && next !== "Paid" && payrollTransition(item.status, next, access) && <button onClick={() => submit({ action: "payrollStatus", id: item._id, status: next })}>{next === "Review" ? "Submit for review" : "Approve and lock"}</button>}
              </div>
              {next === "Paid" && access.pay && <Form action="payrollStatus" label="Mark paid" submit={(values) => submit({ ...values, id: item._id, status: next })}><Field name="reference" label="Payment reference" /></Form>}
            </>;
          }} /></Panel>
        </>}
        {tab === "Messages" && <section className={styles.messaging} aria-label="Workspace chat">
          <button className={styles.channelToggle} onClick={() => setShowChannels(!showChannels)} aria-expanded={showChannels}>Channels · {chatTitle}</button>
          <nav className={styles.channelRail} data-open={showChannels} aria-label="Chat channels">
            <label>Find a channel or teammate<input type="search" value={channelSearch} onChange={(event) => setChannelSearch(event.target.value)} placeholder="Search conversations" /></label>
            {chatGroups.map(([group, items]) => {
              const matches = items.filter(([, title]) => title.toLowerCase().includes(channelSearch.trim().toLowerCase()));
              return matches.length > 0 && <div key={group} className={styles.channelGroup}>
                <h2>{group}</h2>
                {matches.map(([id, title]) => <button key={id} onClick={() => { setThread(id); setShowChannels(false); }} aria-current={id === thread ? "true" : undefined}>
                  <span aria-hidden="true">{id.startsWith("direct:") ? title.slice(0, 1).toUpperCase() : "#"}</span>{title}
                </button>)}
              </div>;
            })}
            {!chatGroups.some(([, items]) => items.some(([, title]) => title.toLowerCase().includes(channelSearch.trim().toLowerCase()))) && <p>No matching conversations.</p>}
          </nav>
          <Conversation key={thread} channel={channel} room={room} title={chatTitle} me={me} submit={submit} busy={busy} />
        </section>}
        {tab === "People" && access.accounts && <Panel title="Employee detail change requests">
          <Rows items={pendingDetails.map((item) => ({ ...item, _id: item.person._id + ":" + item.section }))} empty="No change requests awaiting review." render={({ person, section, review }) => <>
            <strong>{person.name} · {section === "bank" ? "Banking details" : "Profile details"}</strong>
            <p>{review.reason}</p>
            <div className={styles.actions}>{["Approved", "Declined"].map((decision) => <button key={decision} className={decision === "Declined" ? styles.danger : styles.primary}
              onClick={() => submit({ action: "decideDetailsReview", id: person._id, section, decision, requestedAt: review.requestedAt })}>{decision === "Approved" ? "Approve one edit" : "Decline request"}</button>)}</div>
          </>} />
        </Panel>}
        {tab === "People" && <>
          {access.accounts && <Expandable title="Create workspace account"><Form action="createAccount" submit={submit} label="Create account">
            <Field name="name" label="Full name" /><Field name="email" label="Work email" type="email" />
            <Field name="designation" label="Employee role" options={designations} /><Field name="department" label="Department" options={departments} /><Field name="joined" label="Joining date" type="date" />
            <Field name="role" label="Role" options={Object.entries(roleNames).filter(([role]) => role !== "admin")} />
            <Field name="password" label="Initial password" type="password" minLength={12} maxLength={72} autoComplete="new-password" />
          </Form></Expandable>}
          <Panel title="Pending registrations"><Rows items={people.filter((person) => person.registrationStatus === "pending")} empty="No registrations waiting for review." render={(person) => <>
            <div className={styles.row}><strong>{person.name}</strong><span className={styles.status} data-status="Pending">Pending review</span></div>
            <p>{person.email} · {person.designation} · {person.department}</p>
            <p>{person.phone} · Joining {person.joined} · {person.emailVerifiedAt ? "Email confirmed" : "Awaiting email confirmation"}</p>
            <details><summary>Contact details</summary><p>{person.address || "No address provided"}</p><p>{person.emergencyContact || "No emergency contact provided"}</p></details>
            <Form action="reviewRegistration" label="Save decision" submit={(values) => submit({ ...values, id: person._id, verified: values.verified === "on" })}>
              <Field name="decision" label="Decision" options={[["approved", "Approve employee"], ["declined", "Decline registration"]]} />
              <label className={styles.checkbox}><input type="checkbox" name="verified" /> I verified this employee’s identity and work email ownership.</label>
            </Form>
          </>} /></Panel>
          <Panel title="Employee directory"><Rows items={people.filter((person) => person.registrationStatus !== "pending")} empty="No employee accounts yet." render={(person) => <>
            <div className={styles.row}><strong>{person.name}{person.employeeId && " · " + person.employeeId}</strong><span className={styles.status}>{roleNames[person.workspaceRole]}</span></div>
            {access.accounts && person.isActive && <Expandable title="Update employee ID"><Form action="setEmployeeId" keepValues submit={(values) => submit({ ...values, user: person._id })} label="Save employee ID">
              <Field name="employeeId" label="Employee ID" defaultValue={person.employeeId} pattern="[A-Za-z0-9][A-Za-z0-9-]*" maxLength={40} />
            </Form></Expandable>}
            <p>{person.designation} · {person.department} · {person.email} · {person.joined}</p>
            {person.registrationStatus === "declined" && <p>Registration declined</p>}
            {(person.phone || person.address || person.emergencyContact) && <details><summary>Contact details</summary><p>{person.phone}</p><p>{person.address}</p><p>{person.emergencyContact}</p></details>}
            {access.accounts && person.registrationStatus !== "declined" && <div className={styles.actions}>
              <button onClick={() => submit({ action: "setAccountActive", id: person._id, active: !person.isActive })}>{person.isActive ? "Deactivate" : "Reactivate"}</button>
              {person.isActive && !person.emailVerifiedAt && <button onClick={() => confirmAction("Mark email verified?", "Confirm you independently verified this employee’s work email.", "Mark verified", () => submit({ action: "verifyEmail", id: person._id }))}>Mark email verified</button>}
              {person.emailVerifiedAt && <span>Work email verified</span>}
            </div>}
          </>} /></Panel>
        </>}
        {tab === "Profile" && <>
          <Panel title="Username">
            <p>Current username: <strong>{me.username || "Not set"}</strong>. You can also sign in with your work email.</p>
            <Form action="updateUsername" submit={submit} label="Save username" keepValues>
              <Field key={me.username} name="username" label="New username" defaultValue={me.username?.includes("@") ? "" : me.username}
                maxLength={30} pattern={usernamePattern} autoComplete="username" autoCapitalize="none" spellCheck={false} aria-describedby="change-username-help" />
            </Form>
            <p id="change-username-help">{usernameHelp}</p>
          </Panel>
          <Panel title="My profile">
            <dl className={styles.profileDetails}>
              {[["Employee ID", me.employeeId], ["Name", me.name], ["Work email", me.email], ["Employee role", me.designation], ["Department", me.department], ["Joining date", me.joined], ["Contact number", me.phone], ["Address", me.address], ["Emergency contact", me.emergencyContact]].map(([label, value]) =>
                <div key={label}><dt>{label}</dt><dd>{value || "Not provided"}</dd></div>)}
            </dl>
            <DetailsReview section="profile" review={me.detailReview?.profile} submit={submit}>
              <Form action="updateProfile" submit={submit} label="Save profile details">
                <Field name="name" label="Full name" maxLength={120} defaultValue={me.name} />
                <Field name="designation" label="Employee role" options={[...new Set([...designations, me.designation].filter(Boolean))]} defaultValue={me.designation} />
                <Field name="department" label="Department" options={[...new Set([...departments, me.department].filter(Boolean))]} defaultValue={me.department} />
                <Field name="joined" label="Joining date" type="date" defaultValue={me.joined} />
                <Field name="phone" label="Phone number" type="tel" maxLength={40} defaultValue={me.phone} />
                <Field name="address" label="Address" maxLength={300} defaultValue={me.address} required={false} />
                <Field name="emergencyContact" label="Emergency contact" maxLength={300} defaultValue={me.emergencyContact} required={false} />
              </Form>
            </DetailsReview>
          </Panel>
          <Panel title="Payroll banking details">
            {ownBankDetails && <dl className={styles.profileDetails}>
              {[["Account holder", ownBankDetails.holder], ["Bank", ownBankDetails.bankName], ["Branch", ownBankDetails.branch], ["Account number", ownBankDetails.account], ["Routing number", ownBankDetails.routing]].map(([label, value]) =>
                <div key={label}><dt>{label}</dt><dd>{value || "Not provided"}</dd></div>)}
            </dl>}
            <DetailsReview section="bank" review={me.detailReview?.bank} submit={submit} firstSave={!ownBankDetails}>
              <Form action="saveBankDetails" submit={submit} label="Save banking details">
                <Field name="holder" label="Account holder name" maxLength={100} defaultValue={ownBankDetails?.holder} />
                <Field name="bankName" label="Bank name" maxLength={100} defaultValue={ownBankDetails?.bankName} />
                <Field name="branch" label="Bank branch" maxLength={100} defaultValue={ownBankDetails?.branch} />
                <Field name="accountNumber" label="Account number" inputMode="numeric" autoComplete="off" maxLength={40} defaultValue={ownBankDetails?.account} />
                <Field name="routing" label="Routing number (optional)" required={false} inputMode="numeric" autoComplete="off" maxLength={9} defaultValue={ownBankDetails?.routing} />
              </Form>
            </DetailsReview>
          </Panel>
        </>}
        {["Settings", "Profile"].includes(tab) && <Panel title="Message notifications">
          <label className={styles.checkbox}><input type="checkbox" checked={!muteMessages} onChange={(event) => {
            setMuteMessages(!event.target.checked);
            localStorage.setItem("decor-message-badge", event.target.checked ? "on" : "muted");
          }} />Show unread count beside Messages</label>
          <p>This preference applies to this browser.</p>
        </Panel>}
        {tab === "Settings" && <><Panel title="Attendance policy">
          <Form key={JSON.stringify(settings)} className={styles.settingsForm} action="attendancePolicy" submit={submit} label="Save attendance policy" keepValues>
            <div className={styles.settingsGrid}>
              <Field name="start" label="Office start time (Dhaka)" type="time" defaultValue={settings?.start} />
              <Field name="grace" label="Grace period (minutes)" type="number" min="0" max="180" defaultValue={settings?.grace} />
              <Field name="targetHours" label="Daily target (hours)" type="number" min="1" max="24" step="0.25" defaultValue={settings?.targetHours ?? 7} />
            </div>
            <fieldset className={styles.workdays}>
              <legend>Scheduled workdays</legend>
              <div>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((name, day) =>
                <label key={name}><input type="checkbox" name="workingDays" value={day} defaultChecked={settings?.workingDays?.includes(day)} />{name}</label>)}</div>
              <p>Select the days the attendance calendar should count as scheduled workdays.</p>
            </fieldset>
          </Form></Panel>
          <OfficeNetworkSettings key={JSON.stringify(officeNetwork)} policy={officeNetwork} submit={submit} />
        </>}
      </fieldset>
    </main>
    {dialog}
  </div>;
}

function dhakaDateLabel(timestamp) {
  return new Intl.DateTimeFormat("en-BD", { timeZone: "Asia/Dhaka", dateStyle: "medium" }).format(new Date(timestamp));
}

function formatDuration(mins) {
  return Math.floor(mins / 60) + "h " + mins % 60 + "m";
}

function TimerClock({ start }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(start)) / 1000));
  return <strong className={styles.timer}>{[Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, "0")).join(":")}</strong>;
}

function TaskForm({ project, projectMembers, task, submit }) {
  return <Form action={task ? "updateTask" : "task"} label={task ? "Save task" : "Create task"}
    submit={(values) => submit({ ...values, project: project._id, ...(task ? { id: task._id } : {}) })}>
    <Field name="name" label="Task title" defaultValue={task?.name} />
    <Field name="detail" label="Description" maxLength={2000} defaultValue={task?.detail} />
    <Field name="assignee" label="Assignee" options={projectMembers} defaultValue={task?.assignee} />
    <Field name="supervisor" label="Supervisor" options={[["", "Project manager"], ...projectMembers]} required={false} defaultValue={task?.supervisor === project.manager ? "" : task?.supervisor} />
    <Field name="priority" label="Priority" options={["Low", "Normal", "High"]} defaultValue={task?.priority || "Normal"} />
    <Field name="start" label="Start date" type="date" defaultValue={task?.start || project.start} />
    <Field name="deadline" label="Due date" type="date" defaultValue={task?.deadline} />
    <Field name="estimate" label="Estimated hours" type="number" min="0.02" max="1000" step="0.01" required={false} defaultValue={task?.estimate ? (task.estimate / 60).toFixed(2) : ""} />
  </Form>;
}

function DetailsReview({ section, review, submit, firstSave = false, children }) {
  if (firstSave || review?.status === "Approved") return <>{!firstSave && <p>Approved for one update.</p>}{children}</>;
  if (review?.status === "Pending") return <p role="status">Your request is awaiting administrator review.</p>;
  return <>
    {review?.status === "Declined" && <p>Your last request was declined.</p>}
    <Expandable title="Request approval to edit">
      <Form action="requestDetailsReview" submit={(values) => submit({ ...values, section })} label="Request review">
        <Field name="reason" label="Reason for the change" maxLength={300} />
      </Form>
    </Expandable>
  </>;
}

function OfficeNetworkSettings({ policy, submit }) {
  const [ips, setIps] = useState(policy?.ips?.join("\n") || "");
  const [enabled, setEnabled] = useState(Boolean(policy?.enabled));
  const currentIp = policy?.currentIp;
  return <Panel title="Office network for attendance">
    <p>{enabled ? "Only the listed public IP addresses can be used to clock in or out." : "With the restriction off, employees can clock in and out from any network."}</p>
    <form className={styles.settingsForm} onSubmit={(event) => {
      event.preventDefault();
      void submit({ action: "officeNetwork", enabled, ips });
    }}>
      <label className={styles.checkbox}><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        Restrict clock-in and clock-out</label>
      <div className={styles.networkFields}><label>Allowed public IP addresses<textarea rows={4} value={ips} onChange={(event) => setIps(event.target.value)} maxLength={500} required={enabled}
        aria-describedby="office-network-help" placeholder="Enter one public IP address per line" /></label>
      {currentIp && <button type="button" disabled={ips.split(/[\s,;]+/).includes(currentIp)} onClick={() => {
        setIps((previous) => [...previous.split(/[\s,;]+/).filter(Boolean), currentIp].join("\n"));
      }}>{ips.split(/[\s,;]+/).includes(currentIp) ? "Current IP added" : "Add current connection IP"}</button>}
      </div>
      <p id="office-network-help">Enter up to 10 IPv4 or IPv6 addresses, one per line. Save office network to apply changes.</p>
      <button className={styles.primary}>Save office network</button>
    </form>
  </Panel>;
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { assigneeIds, teamIds, matchesAssignees, taskReviewer, sortWorkspaceTasks } from "../operations/projects.mjs";
import { workspaceTabs, readWorkspaceLocation, workspaceLocationSearch } from "../operations/workspace-location.mjs";
import HomeTasks from "./home-tasks";
import KpiPanel from "./kpi-panel";
import { canSubmitWork } from "../operations/kpis.mjs";
import { disableWorkspacePush } from "./push-client.mjs";
import { AvatarStack, MemberPicker, ProjectDialog, GlobalTaskSearch } from "./project-controls";
import { signOut } from "next-auth/react";
import { firstAttendanceCorrectionDay, payrollTransition, datedRequestTypes, requestTypes, statuses, taskTransition } from "../operations/rules.mjs";
import { Brand, ConfirmationDialog, Icon, WorkspaceLoader } from "./workspace-ui";
import { WorkspaceInbox, Conversation, TaskWindow, PdfPreview } from "./workspace-panels";
import { usernameHelp, usernamePattern } from "../operations/username.mjs";
import { departments, designations } from "../operations/employee.mjs";
import AttendanceMap from "./attendance-map";
import AttendanceCorrectionReview, { AttendanceCorrectionResult } from "./attendance-correction";
import { Meals, Ratings } from "./feedback-panels";
import { notifyWorkspaceChanged, useLiveRefresh } from "./live-sync";
import styles from "./workspace.module.css";

const endpoint = "/api/admin/operations/";
const bdt = new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT" });
const clock = new Intl.DateTimeFormat("en-BD", { timeZone: "Asia/Dhaka", hour: "numeric", minute: "2-digit" });
const attendanceTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const descriptions = {
  Home: "Track your work and see what needs your attention.",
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
  KPIs: "Review monthly work quality and on-time delivery.",
  Rating: "Share anonymous workplace feedback.",
  Meals: "View the weekly menu and share daily meal feedback.",
  Profile: "Review your employment details and update your contact information.",
};
const roleNames = { admin: "Super admin", hr: "HR manager", finance: "Finance manager", "project-manager": "Project manager", "office-operator": "Office Operator", employee: "Employee" };

function Field({ name, label, options, multiple, type = "text", required = true, ...props }) {
  return <label>{label}{options ? <select name={name} aria-label={label} required={required} multiple={multiple} defaultValue={props.defaultValue ?? (multiple ? [] : "")}>
    {!multiple && !options.some((option) => Array.isArray(option) && option[0] === "") && <option value="">Select {label.toLowerCase()}</option>}
    {options.map((option) => {
      const [value, text] = Array.isArray(option) ? option : [option, option];
      return <option key={value} value={value}>{text}</option>;
    })}
  </select> : <input name={name} aria-label={label} type={type} required={required} {...props} />}</label>;
}

function Panel({ title, children }) {
  return <section className={styles.panel}><header className={styles.panelHeading}><h2>{title}</h2></header><div className={styles.panelBody}>{children}</div></section>;
}

function Expandable({ title, children }) {
  return <details className={styles.expandable}><summary>{title}</summary><div>{children}</div></details>;
}

function Form({ action, submit, children, label, keepValues = false, preview = false, className = styles.form }) {
  return <form className={className} onSubmit={async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const values = Object.fromEntries(data);
    if (preview && event.nativeEvent.submitter?.value === "preview") values.preview = true;
    if (["project", "updateProject"].includes(action)) values.members = data.getAll("members");
    if (["task", "updateTask"].includes(action)) values.assignees = data.getAll("assignees");
    if (action === "attendancePolicy") values.workingDays = data.getAll("workingDays");
    if (await submit({ ...values, action }, form) && !keepValues) form.reset();
  }}>{children}{preview && <button type="submit" value="preview"><Icon name="Preview" /> Preview PDF</button>}<button type="submit" className={styles.primary}>{label}</button></form>;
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
  const [messageState, setMessageState] = useState({ count: 0, conversations: {}, directContacts: [] });
  const unread = messageState.count;
  const unreadVersion = useRef(0);
  const [markingRead, setMarkingRead] = useState(false);
  const [chatPopupProject, setChatPopupProject] = useState("");
  const [muteMessages, setMuteMessages] = useState(false);
  const [payrollSummary, setPayrollSummary] = useState({ basic: 0, additions: 0, deductions: 0 });
  const netDraft = payrollSummary.basic + payrollSummary.additions - payrollSummary.deductions;
  const [tabState, setTabState] = useState("Home");
  const [locationReady, setLocationReady] = useState(false);
  const tab = data && !workspaceTabs(data.access).includes(tabState) ? "Home" : tabState;
  const [navigation, setNavigation] = useState([]);
  const [scrolled, setScrolled] = useState(false);
  const [dragId, setDragId] = useState("");
  const [dropStatus, setDropStatus] = useState("");
  const dragRef = useRef("");
  const touchDrag = useRef(null);
  const boardRef = useRef(null);
  const projectSelect = useRef(null);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 28);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [projectDialog, setProjectDialog] = useState("");
  const [revisionTask, setRevisionTask] = useState(null);
  const focusProject = useRef({ project: "", task: "" });
  const [taskSearch, setTaskSearch] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => setCollapsed(localStorage.getItem("decors-sidebar") === "collapsed"), []);
  const [thread, setThread] = useState("team");
  const [openedTask, setOpenedTask] = useState("");
  const [editTask, setEditTask] = useState(false);
  const [projectView, setProjectView] = useState("list");
  const [assigneeFilter, setAssigneeFilter] = useState([]);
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
    const focus = new URLSearchParams();
    if (focusProject.current.project) focus.set("focusProject", focusProject.current.project);
    if (focusProject.current.task) focus.set("focusTask", focusProject.current.task);
    const response = await fetch(endpoint + (focus.size ? "?" + focus : ""), { cache: "no-store" });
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
  // Restore navigation before the initial API request so older focused projects
  // and tasks are fetched with their normal server-side access checks.
  useEffect(() => {
    const restore = () => {
      const location = readWorkspaceLocation(window.location.search);
      setTabState(location.tab);
      setProjectId(location.projectId);
      setOpenedTask(location.taskId);
      setProjectView(location.projectView);
      setThread(location.thread);
      setAttendancePerson(location.attendancePerson);
      setEditTask(false);
      setChatPopupProject("");
      focusProject.current = { project: location.projectId, task: location.taskId };
    };
    restore();
    setLocationReady(true);
    const onPopState = () => {
      restore();
      setNavigation([]);
      void load().catch((failure) => setError(failure.message));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [load]);
  useEffect(() => { load().catch((failure) => setError(failure.message)); }, [load]);
  useEffect(() => {
    if (!locationReady || !data) return;
    if (tabState !== tab) setTabState(tab);
    const task = data.tasks.find((item) => item._id === openedTask);
    const project = data.projects.find((item) => item._id === (task?.project || projectId)) || data.projects[0];
    const employee = data.access.people && data.people.some((item) => item._id === attendancePerson) ? attendancePerson : "";
    if (tab === "Attendance" && attendancePerson && !employee) setAttendancePerson("");
    const search = workspaceLocationSearch(window.location.search, {
      tab, projectId: project?._id || "", taskId: task?._id || "", projectView, thread, attendancePerson: employee,
    });
    if (search !== window.location.search) window.history.replaceState(window.history.state, "", window.location.pathname + search + window.location.hash);
  }, [locationReady, data, tab, tabState, projectId, openedTask, projectView, thread, attendancePerson]);
  useLiveRefresh(load, 6000, hasData);

  const refreshSection = useCallback(() => refreshMore(tab), [refreshMore, tab]);
  useLiveRefresh(refreshSection, 5000, hasData && ["Announcements", "Rating"].includes(tab));

  const refreshMessageBadge = useCallback(async () => {
    const version = ++unreadVersion.current;
    const response = await fetch(endpoint + "?messagesUnread=1", { cache: "no-store" });
    if (response.ok) {
      const result = await response.json();
      if (version === unreadVersion.current) setMessageState({ count: result.count || 0, conversations: result.conversations || {}, directContacts: result.directContacts || [] });
    }
  }, []);
  useLiveRefresh(refreshMessageBadge, 5000, hasData);
  useEffect(() => { if (hasData) void refreshMessageBadge().catch(() => {}); }, [tab, thread, hasData, refreshMessageBadge]);
  async function markMessagesRead(target) {
    if (markingRead) return;
    setMarkingRead(true); setError("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "markMessagesRead", target }) });
      if (!response.ok) throw new Error((await response.json()).message || "Could not mark messages as read.");
      await refreshMessageBadge();
      notifyWorkspaceChanged();
    } catch (failure) { setError(failure.message); }
    finally { setMarkingRead(false); }
  }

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

  function setTab(next) {
    if (next === "Overview") next = "Home";
    if (next === tab || (data && !workspaceTabs(data.access).includes(next))) return;
    if (tab === "Projects") { setOpenedTask(""); setEditTask(false); }
    setNavigation((previous) => [...previous, { tab, projectId, thread }].slice(-30));
    setTabState(next);
    setChatPopupProject("");
    setNavOpen(false);
    window.scrollTo({ top: 0 });
  }

  function goBack() {
    const previous = navigation.at(-1);
    setNavigation((history) => history.slice(0, -1));
    setOpenedTask(""); setEditTask(false); setChatPopupProject("");
    setTabState(previous?.tab || "Home");
    if (previous?.tab === "Projects") {
      setProjectId(previous.projectId);
      focusProject.current = { project: previous.projectId, task: "" };
      setTaskSearch(""); setAssigneeFilter([]);
      void load().catch((failure) => setError(failure.message));
    }
    if (previous?.tab === "Messages") setThread(previous.thread);
    setNavOpen(false);
    window.scrollTo({ top: 0 });
  }

  function openProjectTarget(project, task = "") {
    if (tab === "Projects" && project && project !== (projectId || data?.projects[0]?._id)) {
      setNavigation((previous) => [...previous, { tab, projectId: projectId || data?.projects[0]?._id, thread }].slice(-30));
    }
    setChatPopupProject("");
    focusProject.current = { project, task };
    setProjectId(project);
    setOpenedTask(task);
    setEditTask(false);
    setAssigneeFilter([]);
    setTaskSearch("");
    setTab("Projects");
    setNavOpen(false);
    void load().catch((failure) => setError(failure.message));
  }

  function openNotification(item) {
    setNavOpen(false);
    // Project-related notifications navigate directly, avoiding two history entries.
    if (item.tab === "Projects" && item.subject) {
      const [type, target] = item.subject.split(":");
      if (type === "project") { openProjectTarget(target); return; }
      if (type === "task") {
        const task = data?.tasks.find((entry) => entry._id === target);
        openProjectTarget(task?.project || "", target); return;
      }
    }
    if (item.tab === "Messages") {
      const taskId = item.subject?.startsWith("task:") ? item.subject.slice(5) : "";
      const task = taskId && data?.tasks.find((entry) => entry._id === taskId);
      if (task) { openProjectTarget(task.project, task._id); return; }
      setThread(item.subject || "team");
    }
    setTab(item.tab);
    if (item.tab === "Attendance") setAttendancePerson(item.subject || "");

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
          || input.filename || "report.pdf";
        if (input.preview) {
          const title = { payslip: "Salary invoice", attendanceReport: "Attendance report", annualPayrollReport: "Annual payroll statement", downloadAttachment: "Attachment" }[input.action];
          setPdfPreview({ blob, filename, title });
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
        if (input.action === "project") {
          const created = await response.json();
          if (created.project) {
            focusProject.current = { project: created.project, task: "" };
            setProjectId(created.project); setOpenedTask(""); setTaskSearch(""); setAssigneeFilter([]);
          }
        }
        await load().catch(() => {});
        setNotice(input.action === "deleteProject" ? "Project deleted." : input.action === "deleteTask" ? "Task deleted." : input.action === "emailPayslip" ? "Salary invoice email sent." : input.action === "requestDetailsReview" ? "Review requested." : "Saved.");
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
    await disableWorkspacePush();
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
  const pendingDetails = access.accounts ? people.flatMap((person) => ["username", "bank"].filter((section) => person.detailReview?.[section]?.status === "Pending").map((section) => ({ person, section, review: person.detailReview[section] }))) : [];
  const activePeople = people.filter((person) => person.isActive);
  const employeeOptions = activePeople.map((person) => [person._id, person.name]);
  const personName = (id) => id === me.id ? me.name : people.find((person) => person._id === id)?.name || projects.find((project) => project.manager === id)?.managerName || (id === "admin" ? "Administrator" : "Team member");
  const todayEntry = attendance.find((entry) => entry.day === today && entry.user === me.id);
  const myTasks = tasks.filter((task) => assigneeIds(task).includes(me.id) && task.status !== "Completed");
  const openedRecord = tasks.find((task) => task._id === openedTask);
  const project = projects.find((item) => item._id === (openedRecord?.project || projectId)) || projects[0];
  const manages = project && (access.accounts || me.id === project.manager);
  const priorContacts = [...new Map([...messageState.directContacts,
    ...messages.filter((item) => item.participants && item.sender !== me.id).map((item) => [item.sender, item.senderName])]
    .filter(([id]) => id !== me.id && !activePeople.some((person) => person._id === id))).entries()];
  const board = tasks.filter((task) => task.project === project?._id && matchesAssignees(task, assigneeFilter) && (task.name + " " + (task.detail || "")).toLowerCase().includes(taskSearch.toLowerCase()));
  const visibleAttendancePerson = (access.people && people.find((person) => person._id === attendancePerson)) || me;
  const attendanceEmployee = { ...visibleAttendancePerson, id: visibleAttendancePerson._id || me.id };
  const firstCorrectionDay = firstAttendanceCorrectionDay(today);
  const attendanceReady = attendanceHistory?.person === attendancePerson ? attendanceHistory : null;
  const loggedMinutes = new Map(taskTotals.map((item) => [item._id, item.minutes]));
  const managerOptions = [...employeeOptions, ...(!employeeOptions.some(([id]) => id === me.id) ? [[me.id, me.name]] : [])];
  const projectMembers = managerOptions.filter(([id]) => teamIds(project).includes(id));
  const canReviewTask = (task) => Boolean(project && taskReviewer(task, project, { id: me.id, access }));
  const isAssigned = (task) => assigneeIds(task).includes(me.id);
  const openTask = (task) => { setOpenedTask(task._id); setProjectId(task.project); focusProject.current = { project: task.project, task: task._id }; setEditTask(false); setError(""); };
  const editTaskFromBoard = (task) => { openTask(task); setEditTask(true); };
  const deleteTask = (task) => confirmAction("Delete task?", "Remove “" + task.name + "” from the board. Recorded time and comments will be retained in storage.", "Delete task", async () => {
    if (await submit({ action: "deleteTask", id: task._id })) {
      if (openedTask === task._id) closeTask();
    }
  }, true);
  const deleteProject = () => confirmAction("Delete project?", "Remove “" + project.name + "” and its tasks from the active workspace. Recorded time and comments will be retained in storage.", "Delete project", async () => {
    if (await submit({ action: "deleteProject", id: project._id })) {
      setProjectId(""); setOpenedTask(""); setEditTask(false); setChatPopupProject(""); setProjectDialog("");
      focusProject.current = { project: "", task: "" };
      setTaskSearch(""); setAssigneeFilter([]);
    }
  }, true);
  const closeTask = () => { setOpenedTask(""); setEditTask(false); if (project) { setProjectId(project._id); focusProject.current = { project: project._id, task: "" }; } };
  const moveTask = (task, status) => {
    if (status === "Changes Requested") { setError(""); setRevisionTask(task); }
    else void submit({ action: "moveTask", id: task._id, status });
  };
  const allowedDrop = (id, status) => {
    const task = board.find((item) => item._id === id);
    return Boolean(task && taskTransition(task.status, status, canReviewTask(task), isAssigned(task)));
  };
  function resetDrag() { dragRef.current = ""; touchDrag.current = null; setDragId(""); setDropStatus(""); }
  function startDrag(id) { dragRef.current = id; setDragId(id); }
  function dropTask(id, status) {
    const task = board.find((item) => item._id === id);
    resetDrag();
    if (task && allowedDrop(id, status)) moveTask(task, status);
  }
  function touchMove(event) {
    const drag = touchDrag.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
    if (!drag.active) { drag.active = true; startDrag(drag.id); }
    const box = boardRef.current?.getBoundingClientRect();
    if (box) {
      if (event.clientX > box.right - 38) boardRef.current.scrollLeft += 30;
      else if (event.clientX < box.left + 38) boardRef.current.scrollLeft -= 30;
    }
    if (event.clientY > window.innerHeight - 55) window.scrollBy(0, 30);
    else if (event.clientY < 100) window.scrollBy(0, -30);
    const status = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-kanban-status]")?.dataset.kanbanStatus || "";
    setDropStatus(allowedDrop(drag.id, status) ? status : "");
  }
  const taskDraft = tasks.find((task) => task._id === openedTask && task.project === project?._id);
  const chatProjects = projects.map((item) => ["project:" + item._id, item.name]);
  const chatClients = clients.filter((item) => projects.some((project) => project.client === item._id)).map((item) => ["client:" + item._id, item.name]);
  const channel = thread === "team" ? "team" : thread.split(":")[0];
  const room = thread.slice(channel.length + 1);
  const chatGroups = [
    ["Workspace", [["team", "General"]]],
    ["Projects", chatProjects],
    ["Clients", chatClients],
    ["Task comments", tasks.filter((item) => messageState.conversations["task:" + item._id] || thread === "task:" + item._id).map((item) => ["task:" + item._id, item.name])],
    ["Direct messages", [...employeeOptions.filter(([id]) => id !== me.id), ...priorContacts].map(([id, name]) => ["direct:" + id, name])],
  ];
  const chatTitle = chatGroups.flatMap(([, items]) => items).find(([id]) => id === thread)?.[1] || "Conversation";
  const tabLabel = (name) => name === "Profile" ? "My settings" : name === "Meals" && access.manageMeals ? "Meal Management" : name;
  const tabs = workspaceTabs(access);

  return <div className={styles.shell} data-theme={theme} data-collapsed={collapsed} data-workspace-tab={tab}>
    <aside className={styles.sidebar}>
      <div className={styles.sideHeader}><Brand /><button className={styles.collapseSidebar} type="button" aria-controls="workspace-nav" aria-expanded={!collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => { setCollapsed(!collapsed); localStorage.setItem("decors-sidebar", collapsed ? "expanded" : "collapsed"); }}><Icon name="Sidebar" /></button><button className={styles.mobileMenu} aria-controls="workspace-nav" aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}>{navOpen ? "Close" : "Menu"}</button></div>
      <nav id="workspace-nav" className={navOpen ? styles.navOpen : undefined} aria-label="Workspace">{tabs.map((name) => <button key={name} aria-label={name === "Messages" && !muteMessages && unread ? "Messages, " + unread + " unread" : tabLabel(name)} title={tabLabel(name)} onClick={() => { setTab(name); setNavOpen(false); }} aria-current={name === tab ? "page" : undefined}><Icon name={name === "Time" ? "Attendance" : name} /><span className={styles.navLabel}>{tabLabel(name)}</span>{name === "Time" && pendingTime > 0 && <span className={styles.count}>{pendingTime}</span>}{name === "Messages" && !muteMessages && unread > 0 && <span className={styles.messageCount} aria-label={unread + " unread messages"}>{unread >= 100 ? "99+" : unread}</span>}</button>)}
        {access.finance && <a href="/admin/expenses/" aria-label="Finance tracker" title="Finance tracker"><Icon name="Finance" /><span className={styles.navLabel}>Finance tracker</span><Icon name="Arrow" /></a>}
      </nav>
      <div className={styles.account}><span className={styles.avatar}>{me.name.slice(0, 1).toUpperCase()}</span><div className={styles.navLabel}><strong>{me.name}</strong><small>{roleNames[me.role]}</small></div><button onClick={confirmLogout} aria-label="Sign out" title="Sign out"><Icon name="Logout" /></button></div>
    </aside>
    <main className={styles.content}>
      <header className={styles.header} data-scrolled={scrolled}>
        <nav className={styles.breadcrumb} aria-label="Breadcrumb">
          {tab !== "Home" && <button type="button" className={styles.backButton} onClick={goBack} aria-label="Go back" title="Go back"><Icon name="Back" /></button>}
          <button type="button" onClick={() => { setTab("Home"); setOpenedTask(""); }} aria-label="Workspace home">Workspace</button>
          <Icon name="Chevron" />
          {tab === "Projects" && project ? <><button type="button" onClick={() => projectSelect.current?.focus()}>Projects</button><Icon name="Chevron" /><span aria-current="page" title={project.name}>{project.name}</span></> :
            tab === "Messages" ? <><button type="button" onClick={() => { setThread("team"); setShowChannels(true); }}>Messages</button><Icon name="Chevron" /><span aria-current="page">{chatTitle}</span></> :
            <span aria-current="page">{tabLabel(tab)}</span>}
        </nav>
        <div className={styles.pageHeading}><h1>{tabLabel(tab)}</h1><p>{tab === "Meals" && access.manageMeals ? "Publish the weekly meal plan and review anonymous meal feedback." : descriptions[tab]}</p></div>
        <div className={styles.toolbar}>
          <GlobalTaskSearch onOpen={openProjectTarget} />
          {timer && <div className={styles.activeTimer} aria-label="Running task timer">
            <button type="button" onClick={() => { if (timer.project && timer.task) openProjectTarget(timer.project, timer.task); else setTab("Time"); }} title={timer.title}><span className={styles.liveDot} /><TimerClock start={timer.startedAt} /><span className={styles.timerTask}>{timer.title}</span></button>
            <button type="button" aria-label="Stop and save timer" title="Stop and save timer" onClick={() => submit({ action: "stopTimer" })}><Icon name="Stop" /></button>
          </div>}
          <label className={styles.themeControl}><Icon name="Theme" /><select aria-label="Workspace theme" value={theme} onChange={(event) => changeTheme(event.target.value)}>
            <option value="system">System theme</option><option value="light">Light theme</option><option value="dark">Dark theme</option>
          </select></label>
          <WorkspaceInbox userId={me.id} onNavigate={openNotification} activeThread={tab === "Messages" ? thread : tab === "Projects" && openedTask ? "task:" + openedTask : tab === "Projects" && chatPopupProject ? "project:" + chatPopupProject : ""} />
        </div>
      </header>
      {busy && !publishing && <WorkspaceLoader overlay />}
      {pdfPreview && <PdfPreview document={pdfPreview} close={() => setPdfPreview(null)} />}
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {notice && <div className={styles.saveToast} role="status"><span aria-hidden="true">✓</span>{notice}</div>}
      <fieldset disabled={busy} className={styles.body}>
        {["Home", "Attendance"].includes(tab) && <section className={styles.workday}>
          <div><div className={styles.metricIcon} data-tone="teal"><Icon name="Attendance" /></div><div><h2>Today’s attendance</h2><p>{todayEntry?.status || "You haven’t checked in yet."}
            {todayEntry && " · " + clock.format(new Date(todayEntry.checkIn)) + (todayEntry.checkOut ? " – " + clock.format(new Date(todayEntry.checkOut)) : "")}</p>{officeNetwork?.enabled && <p>{officeNetwork.allowed ? "Office network verified." : "Office network required for clock-in and clock-out."}</p>}</div></div>
          {!todayEntry?.checkOut && <button className={styles.primary} onClick={() => submit({ action: todayEntry ? "checkOut" : "checkIn" })}>{todayEntry ? "Check out" : "Check in"}<Icon name="Arrow" /></button>}
        </section>}
        {tab === "Home" && <HomeTasks tasks={tasks} projects={projects} me={me} access={access}
          today={today} personName={personName} openTask={(task) => openProjectTarget(task.project, task._id)} />}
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
            <Form key={reportMode} action="attendanceReport" preview keepValues label="Download attendance PDF"
              submit={(values) => submit({ ...values, user: attendanceEmployee.id })}>
              {reportMode === "month" ? <Field name="month" label="Month" type="month" defaultValue={today.slice(0, 7)} /> : <>
                <Field name="start" label="Start date" type="date" defaultValue={today.slice(0, 7) + "-01"} />
                <Field name="end" label="End date" type="date" defaultValue={today} />
              </>}
            </Form>
          </Panel>
          <Panel title="Attendance history"><Rows items={attendanceReady?.attendance || []} empty="No attendance recorded." render={(entry) => <>
            <div className={styles.row}>
              <div><strong>{personName(entry.user)}</strong><p>{entry.day} · {entry.status}{entry.source === "manual" && " · Manual entry"}</p></div>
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
            {requestType === "Attendance correction" && <Field name="start" label="Attendance date" type="date" min={firstCorrectionDay} max={today} defaultValue={today} />}
            {datedRequestTypes.includes(requestType) && <>
              <Field name="start" label="Start date" type="date" defaultValue={today} />
              <Field name="end" label="End date (optional)" type="date" required={false} />
            </>}
            <Field name="detail" label="Reason or details" maxLength={2000} />
          </Form></Panel>
          <Panel title={access.people ? "Team requests" : "My requests"}><Rows items={requests.filter((item) => item.type !== "Requisition")} empty="No requests submitted." render={(item) => <>
            <div className={styles.row}><strong>{item.type} · {personName(item.user)}</strong><span className={styles.status} data-status={item.status}>{item.status}</span></div>
            <p>{item.start && (item.start === item.end ? item.start : item.start + " to " + item.end) + " · "}{item.detail}</p>{item.decision && <p>{item.decision}</p>}
            {item.type === "Attendance correction" && <AttendanceCorrectionResult correction={item.manualAttendance} />}
            {access.people && item.status === "Pending" && item.user !== me.id && item.type === "Attendance correction" && <AttendanceCorrectionReview item={item} admin={access.accounts} today={today} submit={submit} busy={busy} />}
            {access.people && item.status === "Pending" && item.user !== me.id && item.type !== "Attendance correction" && <Form action="decideRequest" submit={(values) => submit({ ...values, id: item._id })} label="Save decision">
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
        {tab === "Meals" && <Meals today={data.today} canManage={Boolean(access.manageMeals)} canRate={!access.accounts} submit={submit} busy={busy} />}
        {tab === "KPIs" && <KpiPanel today={today} me={me} peopleAccess={access.people} />}
        {tab === "Rating" && <Ratings data={more?.tab === tab ? more.value : null} admin={access.accounts} submit={submit} busy={busy} openMeals={() => setTab("Meals")} refresh={() => refreshMore("Rating").catch(() => {})} />}
        {tab === "Projects" && <section className={styles.projectWorkspace} aria-label="Project management">
          <header className={styles.projectTop}>
            <div className={styles.projectSelector}>
              <label>Project<select ref={projectSelect} aria-label="Select project" value={project?._id || ""} onChange={(event) => openProjectTarget(event.target.value)}>
                {!project && <option value="">No projects</option>}
                {projects.map((item) => <option key={item._id} value={item._id}>{clients.find((client) => client._id === item.client)?.name || "Client"} / {item.name}</option>)}
              </select></label>
            </div>
            <div className={styles.actions}>
              {access.projects && <><button type="button" onClick={() => (setError(""), setProjectDialog("client"))}>New client</button><button type="button" onClick={() => (setError(""), setProjectDialog("project"))}><Icon name="Plus" /> New project</button></>}
              {manages && <><button type="button" onClick={() => (setError(""), setProjectDialog("edit"))}><Icon name="Edit" /> Edit project</button><button className={styles.danger} type="button" onClick={deleteProject}><Icon name="Delete" /> Delete project</button><button className={styles.primary} type="button" onClick={() => (setError(""), setProjectDialog("task"))}><Icon name="Plus" /> New task</button></>}
            </div>
          </header>
          {project ? <>
            <div className={styles.projectOverview}>
              <div><div className={styles.projectBreadcrumb}>{clients.find((client) => client._id === project.client)?.name || "Client"}</div>
                <h2>{project.name}</h2>{project.description && <p>{project.description}</p>}
                <div className={styles.projectDates}><span className={styles.status} data-status={project.state || "Active"}>{project.state || "Active"}</span><span>{project.start || "Unscheduled"} · Due {project.deadline}</span></div>
              </div>
              <div className={styles.projectPeople}>
                <div><span className={styles.fieldLabel}>Assignees</span><AvatarStack ids={project.members || []} nameOf={personName} showNames /></div>
                <div><span className={styles.fieldLabel}>Project manager</span><AvatarStack ids={[project.manager].filter(Boolean)} nameOf={personName} showNames /></div>

              </div>
            </div>
            <div className={styles.projectToolbar}>
              <div className={styles.segment} aria-label="Project view">
                <button type="button" aria-pressed={projectView === "board"} onClick={() => setProjectView("board")}>Board</button>
                <button type="button" aria-pressed={projectView === "list"} onClick={() => setProjectView("list")}>List</button>
              </div>
              <span className={styles.taskCount}>{board.length} {board.length === 1 ? "task" : "tasks"}</span>
              <div className={styles.boardSearch}><Icon name="Search" /><input aria-label="Search tasks in project" type="search" placeholder="Search this project" value={taskSearch} onChange={(event) => setTaskSearch(event.target.value)} /></div>
              <MemberPicker label="Filter assignees" options={projectMembers} value={assigneeFilter} onChange={setAssigneeFilter} placeholder="All assignees" />
            </div>
            {projectView === "list" && <div className={styles.taskList} aria-label="Tasks">
              <div className={styles.taskListHead} data-manages={Boolean(manages)}><span>Task</span><span>Assignees</span><span>Due date</span><span>Status</span>{manages && <span>Actions</span>}</div>
              {board.length ? sortWorkspaceTasks(board).map((task) => <div key={task._id} className={styles.taskListRow} data-manages={Boolean(manages)}>
                <button className={styles.taskTitle} onClick={() => openTask(task)}>{task.name}</button><AvatarStack ids={assigneeIds(task)} nameOf={personName} /><time>{task.deadline}</time>
                <div className={styles.listStatusCell}><span className={styles.status} data-status={task.status}>{task.status}</span>
                  {statuses.some((to) => taskTransition(task.status, to, canReviewTask(task), isAssigned(task))) && <select className={styles.listStatusMove} aria-label={"Move " + task.name} value="" onChange={(event) => moveTask(task, event.target.value)}>
                    <option value="" disabled>Move task</option>{statuses.filter((to) => taskTransition(task.status, to, canReviewTask(task), isAssigned(task))).map((to) => <option key={to}>{to}</option>)}
                  </select>}</div>
                {manages && <TaskControls task={task} edit={editTaskFromBoard} remove={deleteTask} />}
              </div>) : <p className={styles.emptyProject}>No tasks match these filters.</p>}
            </div>}
            {taskDraft && <TaskWindow title={taskDraft.name} projectTitle={project.name} close={closeTask}>
              <div className={styles.taskWindowBody}>
                <section className={styles.taskDetails} aria-label="Task details">
                  {error && <p className={styles.alert} role="alert">{error}</p>}
                  {manages && <div className={styles.row}><span className={styles.fieldLabel}>Task details</span><div className={styles.actions}><button onClick={() => setEditTask(!editTask)}><Icon name="Edit" />{editTask ? "Cancel edit" : "Edit task"}</button><button className={styles.danger} onClick={() => deleteTask(taskDraft)}><Icon name="Delete" /> Delete task</button></div></div>}
                  {editTask ? <TaskForm key={taskDraft._id} project={project} projectMembers={projectMembers} task={taskDraft} submit={async (values) => {
                    const saved = await submit(values);
                    if (saved) setEditTask(false);
                    return saved;
                  }} /> : <>
                    <dl className={styles.taskMeta}>
                      <div><dt>Status</dt><dd><span className={styles.status} data-status={taskDraft.status}>{taskDraft.status}</span></dd></div>
                      <div><dt>Assignees</dt><dd><AvatarStack ids={assigneeIds(taskDraft)} nameOf={personName} showNames /></dd></div>
                      <div><dt>Start date</dt><dd>{taskDraft.start || "Unscheduled"}</dd></div>
                      <div><dt>Due date</dt><dd>{taskDraft.deadline}</dd></div>
                      <div><dt>Supervisor</dt><dd>{personName(taskDraft.supervisor || project.manager)}</dd></div>
                      <div><dt>Priority</dt><dd><span className={styles.priority} data-priority={taskDraft.priority}>{taskDraft.priority}</span></dd></div>
                      <div><dt>Time tracked</dt><dd>{formatDuration(loggedMinutes.get(taskDraft._id) || 0)}</dd></div>
                      <div><dt>Time estimate</dt><dd>{taskDraft.estimate ? formatDuration(taskDraft.estimate) : "Not set"}</dd></div>
                    </dl>
                    <div className={styles.taskActions}>
                      {timer?.task === taskDraft._id ? <button type="button" className={styles.activeTaskTimer} onClick={() => submit({ action: "stopTimer" })}><span className={styles.liveDot} /><TimerClock start={timer.startedAt} /> Stop &amp; save</button> :
                        (isAssigned(taskDraft) || access.accounts) && !timer && taskDraft.status !== "Completed" && <button type="button" onClick={() => submit({ action: "startTimer", task: taskDraft._id })}><Icon name="Attendance" /> Start timer</button>}
                      {statuses.some((to) => taskTransition(taskDraft.status, to, canReviewTask(taskDraft), isAssigned(taskDraft))) &&
                        <label>Move task<select value="" onChange={(event) => moveTask(taskDraft, event.target.value)}>
                          <option disabled value="">Select status</option>
                          {statuses.filter((to) => taskTransition(taskDraft.status, to, canReviewTask(taskDraft), isAssigned(taskDraft))).map((to) => <option key={to}>{to}</option>)}
                        </select></label>}
                      {taskDraft.status === "Changes Requested" && isAssigned(taskDraft) && <button className={styles.primary} onClick={() => moveTask(taskDraft, "In Revision")}>Start revision</button>}
                    </div>
                    <h3>Description</h3><p className={styles.taskDescription}>{taskDraft.detail}</p>
                    {taskDraft.revisions?.length > 0 && <section className={styles.revisionHistory}><h3>Revision feedback</h3>{[...taskDraft.revisions].reverse().map((entry, index) => <article key={entry.date + index}><strong>{entry.byName}</strong><time>{dhakaDateLabel(entry.date)}</time><p>{entry.note}</p></article>)}</section>}
                  </>}
                </section>
                <Conversation key={taskDraft._id} channel="task" room={taskDraft._id} title="Task comments" me={me} submit={submit} busy={busy} onRead={refreshMessageBadge} compact />
              </div>
            </TaskWindow>}
            {projectView === "board" && <div ref={boardRef} className={styles.board} data-dragging={Boolean(dragId)} tabIndex={0} aria-label="Kanban columns">{statuses.map((status) => {
              const column = board.filter((task) => task.status === status);
              const eligible = Boolean(dragId && allowedDrop(dragId, status));
              return <section key={status} data-status={status} data-kanban-status={status} data-drop={dropStatus === status && eligible ? "active" : eligible ? "eligible" : undefined} aria-label={status} onDragOver={(event) => {
                if (!allowedDrop(dragRef.current, status)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropStatus(status);
              }} onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setDropStatus((value) => value === status ? "" : value);
              }} onDrop={(event) => {
                event.preventDefault();
                dropTask(event.dataTransfer.getData("application/x-decors-task") || dragRef.current, status);
              }}><h3>{status}<span>{column.length}</span></h3><Rows items={column} empty="No tasks" render={(task) => {
                const moves = statuses.filter((to) => taskTransition(task.status, to, canReviewTask(task), isAssigned(task)));
                return <article data-dragged={dragId === task._id} draggable={moves.length > 0} onDragStart={(event) => {
                  if (!moves.length) { event.preventDefault(); return; }
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("application/x-decors-task", task._id);
                  event.dataTransfer.setData("text/plain", task._id);
                  startDrag(task._id);
                }} onDragEnd={resetDrag}>
                  <div className={styles.cardHeading}><button className={styles.taskTitle} onClick={() => openTask(task)}>{task.name}</button>
                    {moves.length > 0 && <span className={styles.dragHandle} draggable title="Drag to move task" aria-label="Drag to move task" role="img"
                      onPointerDown={(event) => {
                        if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        touchDrag.current = { id: task._id, pointer: event.pointerId, x: event.clientX, y: event.clientY, active: false };
                      }} onPointerMove={touchMove} onPointerCancel={resetDrag} onPointerUp={(event) => {
                        const drag = touchDrag.current;
                        if (drag?.active) {
                          const target = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-kanban-status]");
                          dropTask(drag.id, target?.dataset.kanbanStatus || "");
                        } else resetDrag();
                      }}><Icon name="Grip" /></span>}
                  </div>
                  <div className={styles.cardMeta}><span className={styles.priority} data-priority={task.priority}>{task.priority}</span><span className={styles.cardDue} data-overdue={task.deadline < today && task.status !== "Completed"}>{task.deadline || "No due date"}</span></div>
                  {task.revisions?.length > 0 && ["Changes Requested", "In Revision"].includes(task.status) && <p className={styles.cardRevision}>Revision feedback available</p>}
                  <div className={styles.cardBottom}><AvatarStack ids={assigneeIds(task)} nameOf={personName} /><span className={styles.cardTime}>{formatDuration(loggedMinutes.get(task._id) || 0)}{task.estimate ? " / " + formatDuration(task.estimate) : ""}</span></div>
                  {timer?.task === task._id ? <button className={styles.cardControl} onClick={() => submit({ action: "stopTimer" })}><span className={styles.liveDot} /><TimerClock start={timer.startedAt} /> Stop</button> :
                    (isAssigned(task) || access.accounts) && task.status !== "Completed" && !timer && <button className={styles.cardControl} onClick={() => submit({ action: "startTimer", task: task._id })}><Icon name="Attendance" /> Start timer</button>}
                  {manages && <TaskControls task={task} edit={editTaskFromBoard} remove={deleteTask} />}
                  {moves.length > 0 && <select aria-label={"Move " + task.name} className={styles.cardMove} value="" onChange={(event) => moveTask(task, event.target.value)}>
                    <option value="" disabled>Move task</option>{moves.map((to) => <option key={to}>{to}</option>)}
                  </select>}
                </article>;
              }} /></section>;
            })}</div>}
            <div className={styles.projectChatDock}>
              {chatPopupProject === project._id && <section className={styles.projectChatPopup} aria-label="Project chat popup">
                <div className={styles.projectChatHeader}><div><strong>{project.name}</strong><small>Project chat</small></div><button type="button" aria-label="Close project chat" title="Close project chat" onClick={() => setChatPopupProject("")}>×</button></div>
                <Conversation key={project._id} channel="project" room={project._id} title="Project chat" me={me} submit={submit} busy={busy} onRead={refreshMessageBadge} popup />
              </section>}
              <button className={styles.projectChatLauncher} type="button" aria-expanded={chatPopupProject === project._id} aria-label={chatPopupProject === project._id ? "Close project chat popup" : "Open project chat"} onClick={() => setChatPopupProject(chatPopupProject === project._id ? "" : project._id)}>
                <Icon name="Messages" /> <span>Project chat</span>{messageState.conversations["project:" + project._id] > 0 && <span className={styles.chatUnreadBadge}>{messageState.conversations["project:" + project._id]}</span>}
              </button>
            </div>
          </> : <div className={styles.emptyProject}><h2>No projects available</h2><p>{access.projects ? "Create a client and project to get started." : "Projects assigned to you will appear here."}</p></div>}
        </section>}
        {tab === "Time" && <>
          <Panel title="Task timer">{timer ? <>
            <div className={styles.row}><strong>{timer.title}</strong><TimerClock start={timer.startedAt} /></div>
            <div className={styles.actions}><button className={styles.primary} onClick={() => submit({ action: "stopTimer" })}>Stop and save</button><button onClick={() => confirmAction("Discard running timer?", "The elapsed time will be lost.", "Discard timer", () => submit({ action: "discardTimer" }), true)}>Discard timer</button></div>
          </> : <Form action="startTimer" submit={submit} label="Start timer"><Field name="task" label="Task" options={myTasks.map((item) => [item._id, item.name])} /></Form>}</Panel>
          <Panel title="Manual time entry"><Form action="manualTime" submit={submit} label="Submit for admin review">
            <Field name="task" label="Task" options={tasks.filter((item) => assigneeIds(item).includes(me.id) || access.accounts).map((item) => [item._id, item.name])} />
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
          {access.accounts && <Panel title="Annual payroll statements"><Form action="annualPayrollReport" submit={submit} preview keepValues label="Download annual statement">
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
            <div className={styles.channelRailTitle}><strong>Conversations</strong>{unread > 0 && <button type="button" disabled={markingRead} onClick={() => markMessagesRead("all")} title="Mark all conversations as read" aria-label="Mark all messages as read"><Icon name="Check" /> Mark all read</button>}</div>
            <label>Find a channel or teammate<input type="search" value={channelSearch} onChange={(event) => setChannelSearch(event.target.value)} placeholder="Search conversations" /></label>
            {chatGroups.map(([group, items]) => {
              const matches = items.filter(([, title]) => title.toLowerCase().includes(channelSearch.trim().toLowerCase()));
              return matches.length > 0 && <div key={group} className={styles.channelGroup}>
                <h2>{group}</h2>
                {matches.map(([id, title]) => {
                  const unreadCount = messageState.conversations[id] || 0;
                  return <div className={styles.channelRow} key={id} data-unread={unreadCount > 0}>
                    <button className={styles.channelSelect} onClick={() => { setThread(id); setShowChannels(false); }} aria-current={id === thread ? "true" : undefined} aria-label={title + (unreadCount ? ", " + unreadCount + " unread" : "")}>
                      <span className={styles.channelAvatar} aria-hidden="true">{id.startsWith("direct:") ? title.slice(0, 1).toUpperCase() : "#"}</span><span className={styles.channelName}>{title}</span>
                      {unreadCount > 0 && <span className={styles.chatUnreadBadge}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
                    </button>
                    {unreadCount > 0 && <button className={styles.markReadButton} type="button" disabled={markingRead} aria-label={"Mark " + title + " as read"} title="Mark as read" onClick={() => markMessagesRead(id)}><Icon name="Check" /></button>}
                  </div>;
                })}
              </div>;
            })}
            {!chatGroups.some(([, items]) => items.some(([, title]) => title.toLowerCase().includes(channelSearch.trim().toLowerCase()))) && <p>No matching conversations.</p>}
          </nav>
          <Conversation key={thread} channel={channel} room={room} title={chatTitle} me={me} submit={submit} busy={busy} onRead={refreshMessageBadge} />
        </section>}
        {tab === "People" && access.accounts && <Panel title="Employee detail change requests">
          <Rows items={pendingDetails.map((item) => ({ ...item, _id: item.person._id + ":" + item.section }))} empty="No change requests awaiting review." render={({ person, section, review }) => <>
            <strong>{person.name} · {section === "bank" ? "Banking details" : "Username"}</strong>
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
            {access.people && person.isActive && person._id !== me.id && <Expandable title="Change employee role">
              <Form action="setDesignation" keepValues submit={(values) => submit({ ...values, id: person._id })} label="Save employee role">
                <Field key={person.designation} name="designation" label="Employee role" options={designations} defaultValue={person.designation} />
              </Form>
              <p>Only designers and video editors can submit work. This does not change other workspace permissions.</p>
            </Expandable>}
            {access.accounts && person.isActive && <Expandable title="Update employee ID"><Form action="setEmployeeId" keepValues submit={(values) => submit({ ...values, user: person._id })} label="Save employee ID">
              <Field name="employeeId" label="Employee ID" defaultValue={person.employeeId} pattern="[A-Za-z0-9][A-Za-z0-9-]*" maxLength={40} />
            </Form></Expandable>}
            <p>{person.designation} · {person.department} · {person.email} · {person.joined}</p>
            {person.registrationStatus === "declined" && <p>Registration declined</p>}
            {(person.phone || person.address || person.emergencyContact) && <details><summary>Contact details</summary><p>{person.phone}</p><p>{person.address}</p><p>{person.emergencyContact}</p></details>}
            {access.accounts && person.registrationStatus !== "declined" && <div className={styles.actions}>
              <button onClick={() => submit({ action: "setAccountActive", id: person._id, active: !person.isActive })}>{person.isActive ? "Deactivate" : "Reactivate"}</button>
              {((person.isActive && person.workspaceRole === "employee") || person.workspaceRole === "office-operator") && <button type="button"
                onClick={() => {
                  const enabled = person.workspaceRole !== "office-operator";
                  confirmAction(enabled ? "Assign Office Operator?" : "Revoke Office Operator?",
                    enabled ? person.name + " will be able to publish weekly meal menus and review anonymous meal feedback. Other administrative permissions remain restricted." : person.name + " will return to the Employee role and lose meal management access.",
                    enabled ? "Assign role" : "Revoke role", () => submit({ action: "setOfficeOperator", id: person._id, enabled }));
                }}><Icon name="Meals" />{person.workspaceRole === "office-operator" ? "Revoke Office Operator" : "Assign Office Operator"}</button>}
              {person.isActive && !person.emailVerifiedAt && <button onClick={() => confirmAction("Mark email verified?", "Confirm you independently verified this employee’s work email.", "Mark verified", () => submit({ action: "verifyEmail", id: person._id }))}>Mark email verified</button>}
              {person.emailVerifiedAt && <span>Work email verified</span>}
            </div>}
          </>} /></Panel>
        </>}
        {tab === "Profile" && <>
          <Panel title="Username">
            <p>Current username: <strong>{me.username || "Not set"}</strong>. You can also sign in with your work email.</p>
            <DetailsReview section="username" review={me.detailReview?.username} submit={submit}>
            <Form action="updateUsername" submit={submit} label="Save username" keepValues>
              <Field key={me.username} name="username" label="New username" defaultValue={me.username?.includes("@") ? "" : me.username}
                maxLength={30} pattern={usernamePattern} autoComplete="username" autoCapitalize="none" spellCheck={false} aria-describedby="change-username-help" />
            </Form>
            <p id="change-username-help">{usernameHelp}</p>
            </DetailsReview>
          </Panel>
          <Panel title="My profile">
            <dl className={styles.profileDetails}>
              {[["Employee ID", me.employeeId], ["Name", me.name], ["Work email", me.email], ["Employee role", me.designation], ["Department", me.department], ["Joining date", me.joined], ["Contact number", me.phone], ["Address", me.address], ["Emergency contact", me.emergencyContact]].map(([label, value]) =>
                <div key={label}><dt>{label}</dt><dd>{value || "Not provided"}</dd></div>)}
            </dl>
            <p>You can update these profile details directly. Ask HR to change your access to creative work submissions. Your sign-in email, employee ID, and workspace permissions are managed separately.</p>
              <Form action="updateProfile" submit={submit} label="Save profile details" keepValues>
                <Field name="name" label="Full name" maxLength={120} defaultValue={me.name} />
                <Field name="designation" label="Employee role" options={[...new Set([...designations.filter((title) => canSubmitWork(title) === canSubmitWork(me.designation)), me.designation].filter(Boolean))]} defaultValue={me.designation} />
                <Field name="department" label="Department" options={[...new Set([...departments, me.department].filter(Boolean))]} defaultValue={me.department} />
                <Field name="joined" label="Joining date" type="date" defaultValue={me.joined} />
                <Field name="phone" label="Phone number" type="tel" maxLength={40} defaultValue={me.phone} />
                <Field name="address" label="Address" maxLength={300} defaultValue={me.address} required={false} />
                <Field name="emergencyContact" label="Emergency contact" maxLength={300} defaultValue={me.emergencyContact} required={false} />
              </Form>
          </Panel>
          <Panel title="Payroll banking details">
            {ownBankDetails && <dl className={styles.profileDetails}>
              {[["Account holder", ownBankDetails.holder], ["Bank", ownBankDetails.bankName], ["Branch", ownBankDetails.branch], ["Account number", ownBankDetails.account], ["Routing number", ownBankDetails.routing]].map(([label, value]) =>
                <div key={label}><dt>{label}</dt><dd>{value || "Not provided"}</dd></div>)}
            </dl>}
            <DetailsReview section="bank" review={me.detailReview?.bank} submit={submit}>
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
          <p>This preference applies to this browser. Open the notification bell to enable and test desktop alerts or the notification sound.</p>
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
    {projectDialog && <ProjectDialog title={projectDialog === "client" ? "New client" : projectDialog === "project" ? "New project" : projectDialog === "edit" ? "Edit project" : "Assign task"} close={() => setProjectDialog("")} wide={projectDialog !== "client"}>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {projectDialog === "client" && <Form action="client" submit={async (values) => { const saved = await submit(values); if (saved) setProjectDialog(""); return saved; }} label="Create client"><Field name="name" label="Client name" /></Form>}
      {["project", "edit"].includes(projectDialog) && <ProjectForm project={projectDialog === "edit" ? project : null} clients={clients} employeeOptions={employeeOptions} managerOptions={managerOptions} me={me} submit={async (values) => {
        const saved = await submit(values); if (saved) setProjectDialog(""); return saved;
      }} />}
      {projectDialog === "task" && project && <TaskForm project={project} projectMembers={projectMembers} submit={async (values) => { const saved = await submit(values); if (saved) setProjectDialog(""); return saved; }} />}
    </ProjectDialog>}
    {revisionTask && <ProjectDialog title="Request changes" close={() => setRevisionTask(null)}>
      <p className={styles.muted}>Send specific feedback to the assignees of <strong>{revisionTask.name}</strong>.</p>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      <form className={styles.revisionForm} onSubmit={async (event) => {
        event.preventDefault();
        const reason = new FormData(event.currentTarget).get("reason");
        if (await submit({ action: "moveTask", id: revisionTask._id, status: "Changes Requested", reason })) setRevisionTask(null);
      }}>
        <label>What needs to change?<textarea autoFocus name="reason" required maxLength={2000} rows={6} placeholder="Describe the changes needed before approval…" /></label>
        <AvatarStack ids={assigneeIds(revisionTask)} nameOf={personName} showNames />
        <div className={styles.actions}><button type="button" onClick={() => setRevisionTask(null)}>Cancel</button><button type="submit" className={styles.primary} disabled={busy}>Send changes</button></div>
      </form>
    </ProjectDialog>}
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

function TaskControls({ task, edit, remove }) {
  return <div className={styles.taskControls}>
    <button type="button" title="Edit task" aria-label={"Edit task " + task.name} onClick={() => edit(task)}><Icon name="Edit" /> Edit</button>
    <button type="button" title="Delete task" aria-label={"Delete task " + task.name} className={styles.danger} onClick={() => remove(task)}><Icon name="Delete" /> Delete</button>
  </div>;
}

function ProjectForm({ project, clients, employeeOptions, managerOptions, me, submit }) {
  const manager = project?.manager || me.id;
  const options = managerOptions.some(([id]) => id === manager) ? managerOptions : [...managerOptions, [manager, project?.managerName || "Current project manager"]];
  return <Form action={project ? "updateProject" : "project"} className={styles.projectForm} label={project ? "Save project" : "Create project"}
    submit={(values) => submit({ ...values, ...(project ? { id: project._id, client: project.client } : {}) })}>
    <Field name="name" label="Project name" defaultValue={project?.name} />
    {!project && <Field name="client" label="Client" options={clients.map((client) => [client._id, client.name])} />}
    <label className={styles.fullField}>Description<textarea name="description" rows={3} maxLength={2000} defaultValue={project?.description || ""} /></label>
    <Field name="start" label="Start date" type="date" defaultValue={project?.start} required={false} />
    <Field name="deadline" label="Due date" type="date" defaultValue={project?.deadline} />
    <Field name="manager" label="Project manager" options={options} defaultValue={manager} />
    <Field name="state" label="Project status" defaultValue={project?.state || "Active"} options={["Planned", "Active", "On hold", "Completed"]} />
    <MemberPicker name="members" label="Assignees / project team" options={employeeOptions} defaultValue={project?.members || []} placeholder="Select team members" />
  </Form>;
}

function TaskForm({ project, projectMembers, task, submit }) {
  return <Form action={task ? "updateTask" : "task"} className={styles.projectForm} label={task ? "Save task" : "Create task"}
    submit={(values) => submit({ ...values, project: project._id, ...(task ? { id: task._id } : {}) })}>
    <Field name="name" label="Task title" defaultValue={task?.name} />
    <label className={styles.fullField}>Description<textarea name="detail" rows={4} required maxLength={2000} defaultValue={task?.detail || ""} /></label>
    <MemberPicker name="assignees" label="Assignees" options={projectMembers} defaultValue={assigneeIds(task)} />
    <Field name="supervisor" label="Supervisor" options={[["", "Project manager"], ...projectMembers]} required={false} defaultValue={task?.supervisor === project.manager ? "" : task?.supervisor} />
    <Field name="priority" label="Priority" options={["Low", "Normal", "High"]} defaultValue={task?.priority || "Normal"} />
    <Field name="start" label="Start date" type="date" required={false} defaultValue={task?.start || project.start} />
    <Field name="deadline" label="Due date" type="date" defaultValue={task?.deadline} />
    <Field name="estimate" label="Estimated hours (optional)" type="number" min="0.02" max="1000" step="0.01" required={false} defaultValue={task?.estimate ? (task.estimate / 60).toFixed(2) : ""} />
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
  const [ips, setIps] = useState(() => policy?.ips?.length ? [...policy.ips] : [""]);
  const [enabled, setEnabled] = useState(Boolean(policy?.enabled));
  const currentIp = policy?.currentIp;
  const filled = ips.map((ip) => ip.trim()).filter(Boolean);
  return <Panel title="Office network for attendance">
    <p>{enabled ? "Only the listed public IP addresses can be used to clock in or out." : "With the restriction off, employees can clock in and out from any network."}</p>
    <form className={styles.settingsForm} onSubmit={(event) => {
      event.preventDefault(); void submit({ action: "officeNetwork", enabled, ips: filled });
    }}>
      <label className={styles.checkbox}><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Restrict clock-in and clock-out</label>
      <div className={styles.ipList}><span className={styles.fieldLabel}>Allowed public IP addresses</span>
        {ips.map((ip, index) => <div className={styles.ipRow} key={index}>
          <input aria-label={"Allowed public IP " + (index + 1)} placeholder="IPv4 or IPv6 address" value={ip} maxLength={45} onChange={(event) => setIps((prev) => prev.map((value, i) => i === index ? event.target.value : value))} />
          <button type="button" aria-label={"Remove IP address " + (index + 1)} onClick={() => setIps((prev) => prev.length === 1 ? [""] : prev.filter((_, i) => i !== index))}><Icon name="Delete" /></button>
        </div>)}
        <div className={styles.actions}><button type="button" disabled={ips.length >= 10} onClick={() => setIps((prev) => [...prev, ""])}><Icon name="Plus" /> Add IP address</button>
          {currentIp && <button type="button" disabled={filled.includes(currentIp) || (ips.length >= 10 && filled.length === 10)} onClick={() => setIps((prev) => {
            const blank = prev.findIndex((value) => !value.trim());
            return blank >= 0 ? prev.map((value, index) => index === blank ? currentIp : value) : [...prev, currentIp];
          })}>{filled.includes(currentIp) ? "Current IP added" : "Add current connection IP"}</button>}
        </div>
      </div>
      <p>Enter up to 10 individual IPv4 or IPv6 addresses. Save to apply changes.</p>
      <button className={styles.primary}>Save office network</button>
    </form>
  </Panel>;
}

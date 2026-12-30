import { splitThread } from "./messaging.mjs";

const publicTabs = ["Home", "Attendance", "Requests", "Requisition", "Projects", "Time", "Payroll", "Messages", "Announcements", "Policies", "Meals", "KPIs", "Rating"];

export function workspaceTabs(access = {}) {
  return [...publicTabs, ...(access.teamReport || access.people || access.managedTeam ? ["Team"] : []), ...(access.people ? ["People"] : []), ...(access.accounts ? ["Settings"] : ["Profile"])];
}

const allTabs = [...publicTabs, "Team", "People", "Settings", "Profile"];
const tabBySlug = new Map(allTabs.map((tab) => [tab.toLowerCase(), tab]));
tabBySlug.set("overview", "Home");
const id = (value) => typeof value === "string" && value.length <= 160 ? value.trim() : "";

export function readWorkspaceLocation(search, access) {
  const params = new URLSearchParams(search);
  const candidate = tabBySlug.get((params.get("page") || "").toLowerCase()) || "Home";
  const tab = access && !workspaceTabs(access).includes(candidate) ? "Home" : candidate;
  const thread = params.get("thread") || "";
  return {
    tab,
    projectId: tab === "Projects" ? id(params.get("project")) : "",
    taskId: tab === "Projects" ? id(params.get("task")) : "",
    projectView: params.get("view") === "board" ? "board" : "list",
    thread: tab === "Messages" && thread.length <= 170 && splitThread(thread) ? thread : "team",
    attendancePerson: tab === "Attendance" && (!access || access.people) ? id(params.get("employee")) : "",
  };
}

// Keep non-workspace query parameters and persist only the current section.
export function workspaceLocationSearch(search, state) {
  const params = new URLSearchParams(search);
  for (const key of ["page", "project", "task", "view", "thread", "employee"]) params.delete(key);
  if (state.tab !== "Home") params.set("page", state.tab.toLowerCase());
  if (state.tab === "Projects") {
    if (id(state.projectId)) params.set("project", state.projectId);
    if (id(state.taskId)) params.set("task", state.taskId);
    if (state.projectView === "board") params.set("view", "board");
  }
  if (state.tab === "Messages" && state.thread !== "team" && splitThread(state.thread)) params.set("thread", state.thread);
  if (state.tab === "Attendance" && id(state.attendancePerson)) params.set("employee", state.attendancePerson);
  const query = params.toString();
  return query ? "?" + query : "";
}

"use client";

import { useMemo, useState } from "react";
import { statuses } from "../operations/rules.mjs";
import { assigneeIds, sortWorkspaceTasks } from "../operations/projects.mjs";
import { AvatarStack } from "./project-controls";
import { Icon } from "./workspace-ui";
import styles from "./workspace.module.css";

export default function HomeTasks({ tasks, projects, me, access, today, personName, openTask }) {
  const [scope, setScope] = useState(access.accounts ? "all" : "mine");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(30);
  const projectNames = useMemo(() => new Map(projects.map((project) => [project._id, project.name])), [projects]);
  const scoped = useMemo(() => tasks.filter((task) => scope === "all" || assigneeIds(task).includes(me.id)), [tasks, scope, me.id]);
  const counts = useMemo(() => scoped.reduce((totals, task) => {
    totals[task.status] = (totals[task.status] || 0) + 1;
    return totals;
  }, Object.create(null)), [scoped]);
  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sortWorkspaceTasks(scoped.filter((task) => (!status || task.status === status) &&
      (!term || (task.name + " " + (projectNames.get(task.project) || "")).toLowerCase().includes(term))));
  }, [scoped, status, search, projectNames]);

  return <section className={styles.homeTasks} aria-label="Task overview">
    <header className={styles.homeTasksHeader}>
      <h2>Tasks</h2>
      <div className={styles.homeTaskFilters}>
        <div className={styles.segment} aria-label="Task scope">
          <button type="button" aria-pressed={scope === "mine"} onClick={() => { setScope("mine"); setLimit(30); }}>My tasks</button>
          <button type="button" aria-pressed={scope === "all"} onClick={() => { setScope("all"); setLimit(30); }}>All tasks</button>
        </div>
        <div className={styles.boardSearch}><Icon name="Search" /><input type="search" value={search} aria-label="Search all tasks" placeholder="Search tasks or projects" onChange={(event) => { setSearch(event.target.value); setLimit(30); }} /></div>
      </div>
    </header>
    <div className={styles.homeStatusFilters} aria-label="Filter tasks by status">
      {[["", "All", scoped.length], ...statuses.map((item) => [item, item, counts[item] || 0])].map(([value, label, count]) =>
        <button type="button" key={label} aria-pressed={status === value} onClick={() => { setStatus(value); setLimit(30); }}>
          <span className={value ? styles.status : styles.homeAllLabel} data-status={value || undefined}>{label}</span><strong>{count}</strong>
        </button>)}
    </div>
    <div className={styles.homeTaskList} role="table" aria-label="Tasks across projects">
      <div className={styles.homeTaskListHead} role="row"><span role="columnheader">Task</span><span role="columnheader">Assignees</span><span role="columnheader">Due date</span><span role="columnheader">Status</span><span role="columnheader">Priority</span></div>
      {matches.slice(0, limit).map((task) => <div className={styles.homeTaskListRow} role="row" key={task._id}>
        <div className={styles.homeTaskName} role="cell"><button type="button" className={styles.taskTitle} onClick={() => openTask(task)}>{task.name}</button><small>{projectNames.get(task.project) || "Project"}</small></div>
        <div role="cell" className={styles.homeTaskAssignees}><AvatarStack ids={assigneeIds(task)} nameOf={personName} /></div>
        <div role="cell"><time className={styles.cardDue} data-overdue={Boolean(task.deadline && task.deadline < today && task.status !== "Completed")}>{task.deadline || "No due date"}</time></div>
        <div role="cell"><span className={styles.status} data-status={task.status}>{task.status}</span></div>
        <div role="cell"><span className={styles.priority} data-priority={task.priority}>{task.priority || "Normal"}</span></div>
      </div>)}
    </div>
    {!matches.length && <div className={styles.homeTaskEmpty}><p>{scoped.length ? "No tasks match these filters." : "No tasks to show."}</p></div>}
    {matches.length > 0 && <footer className={styles.homeTaskFooter}><span>Showing {Math.min(limit, matches.length)} of {matches.length} {matches.length === 1 ? "task" : "tasks"}</span>{matches.length > limit && <button type="button" onClick={() => setLimit((value) => value + 30)}>Show more</button>}</footer>}
  </section>;
}

"use client";

import { MonthlyTargets } from "./staff-hub";
import { useCallback, useRef, useState } from "react";
import { Icon } from "./workspace-ui";
import { Stars } from "./feedback-panels";
import { useLiveRefresh } from "./live-sync";
import styles from "./workspace.module.css";
import s from "./kpi-panel.module.css";

const endpoint = "/api/admin/operations/";
const day = (value) => value ? new Date(value + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "Not recorded";
const monthLabel = (value) => new Date(value + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

async function request(url, init) {
  const response = await fetch(endpoint + url, { ...init, cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.message || "Could not reach the workspace. Please try again.");
  return data;
}

function Summary({ quality, delivery }) {
  return <div className={s.metrics}>
    <section className={styles.panel}>
      <div className={styles.panelBody}>
        <h2 className={styles.iconHeading}><Icon name="Rating" />Work quality</h2>
        <div className={s.value}>
          <strong>{quality.score === null ? "Not rated" : quality.score.toFixed(2)}{quality.score !== null && <small> / 5</small>}</strong>
          {quality.score !== null && <Stars score={quality.score} />}
        </div>
        <p>{quality.rated} of {quality.total} tasks rated · {quality.reviews} {quality.reviews === 1 ? "review" : "reviews"}</p>
      </div>
    </section>
    <section className={styles.panel}>
      <div className={styles.panelBody}>
        <h2 className={styles.iconHeading}><Icon name="Attendance" />On-time delivery</h2>
        <div className={s.value}>
          <strong>{delivery.percent === null ? "No score yet" : delivery.percent + "%"}</strong>
          {delivery.scored > 0 && <progress aria-label="On-time tasks" max={delivery.scored} value={delivery.onTime} />}
        </div>
        <p>{delivery.onTime} on time · {delivery.late} late · {delivery.overdue} overdue</p>
      </div>
    </section>
  </div>;
}

function Files({ row }) {
  const [index, setIndex] = useState(null);
  const url = (i) => endpoint + "?kpiFile=" + encodeURIComponent(row.id) + "&index=" + i;
  const file = row.files[index];
  return <>
    <div className={s.files}>{row.files.map((item, i) =>
      <div className={s.file} key={i}>
        <button type="button" aria-expanded={index === i} onClick={() => setIndex(i === index ? null : i)}>
          <Icon name="Preview" /><span>{item.name}</span>
        </button>
        <a title={"Download " + item.name} aria-label={"Download " + item.name} href={url(i) + "&download=1"} download={item.name}><Icon name="Download" /></a>
      </div>)}</div>
    {file && <div className={s.media} key={index}>
      {file.type.startsWith("video/") ? <video controls playsInline preload="metadata" src={url(index)} aria-label={file.name} /> :
        file.type === "application/pdf" ? <iframe title={file.name} src={url(index)} /> : <img src={url(index)} alt={file.name} />}
      <button type="button" onClick={() => setIndex(null)}>Close preview</button>
    </div>}
  </>;
}

function Review({ row, onSave, busy }) {
  const [draft, setDraft] = useState(null);
  const label = row.author + " on " + row.name;
  const score = draft?.score ?? row.myScore;
  const comment = draft?.comment ?? row.myComment;
  const changed = score !== row.myScore || comment !== row.myComment;
  if (!row.editable) return <p>{score ? "Your rating: " + score + "/5" : "Ratings closed"}</p>;
  return <form className={s.review} onSubmit={async (event) => {
    event.preventDefault();
    if (await onSave("", { headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rateTask", task: row.task, employee: row.employee, score, comment }) }, "Rating saved.")) setDraft(null);
  }}>
    <div className={s.flex}>
      <Stars label={"Rate " + label} score={score} onChange={(value) => setDraft({ score: value, comment })} />
      <small>{score ? score + " / 5" : "Choose a rating"}</small>
    </div>
    {(draft || !row.myScore) && <>
      <label>Feedback (optional)<textarea value={comment} maxLength={500} rows={2} placeholder="What worked well? What could be improved?"
        onChange={(event) => setDraft({ score, comment: event.target.value })} /></label>
      <button type="submit" className={styles.primary} disabled={busy || !score || !changed}>{row.myScore ? "Update rating" : "Save rating"}</button>
    </>}
    {row.myScore > 0 && !draft && <button type="button" onClick={() => setDraft({ score, comment })}><Icon name="Edit" /> Edit rating</button>}
  </form>;
}

function WorkList({ items, reviewing, closed, onSave, busy }) {
  if (!items.length) return <p className={s.empty}>{reviewing ? "No assigned tasks to rate this month." : "No tasks to show for this month."}</p>;
  return <div>{items.map((row) => <article className={s.sample} key={row.id}>
    <div className={s.flex}>
      <div><strong>{row.name}</strong><p>{[row.author, row.project, day(row.day)].filter(Boolean).join(" · ")}</p></div>
      {!reviewing && (row.average === null ? <small>{closed ? "Not rated" : "Awaiting ratings"}</small> :
        <div className={s.flex}><Stars score={row.average} /><strong>{row.average.toFixed(2)} / 5</strong><small>{row.count} {row.count === 1 ? "rating" : "ratings"}</small></div>)}
    </div>
    {row.files.length > 0 && <Files row={row} />}
    {reviewing ? <Review row={row} onSave={onSave} busy={busy} /> :
      row.feedback.length > 0 && <details><summary>Feedback ({row.feedback.length})</summary>
        {row.feedback.map((note, index) => <p key={index}>{note}</p>)}</details>}
  </article>)}</div>;
}

function DeliveryList({ delivery }) {
  return <div className={styles.panelBody}>
    <p>Tasks due this month count as on time if the final version went to review by the deadline and was accepted. Late and overdue tasks count against the rate. Upcoming tasks, pending reviews and missing dates are excluded.</p>
    {!delivery.entries.length ? <p>No assigned tasks due this month.</p> :
      <div className={styles.feedbackTableWrap}><table className={styles.feedbackTable}>
        <thead><tr><th>Task</th><th>Deadline</th><th>Last handoff</th><th>Result</th></tr></thead>
        <tbody>{delivery.entries.map((task) => <tr key={task.id}>
          <td>{task.name}</td><td>{day(task.deadline)}</td><td>{day(task.submitted)}</td>
          <td><span className={s.result} data-state={task.state}>{task.state}</span></td>
        </tr>)}</tbody>
      </table></div>}
  </div>;
}

export function TaskRatings({ task }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const token = ++version.current;
    try {
      const result = await request("?taskRatings=" + encodeURIComponent(task));
      if (token === version.current) { setRows(result); setError(""); }
    } catch (failure) {
      if (token === version.current) setError(failure.message);
    }
  }, [task]);
  useLiveRefresh(refresh, 15000);
  const save = async (url, config, success) => {
    setSaving(true); setError(""); setNotice("");
    try {
      await request(url, { ...config, method: "POST" });
      setNotice(success);
      await refresh();
      return true;
    } catch (failure) { setError(failure.message); return false; }
    finally { setSaving(false); }
  };
  if (!error && !rows?.length) return null;
  return <section className={s.section} aria-label="Task ratings">
    <div className={s.taskRatings}>
      <h3>Task ratings</h3>
      {error && <p role="alert">{error} <button type="button" onClick={refresh}>Retry</button></p>}
      {notice && <p className={styles.feedbackDone} role="status">{notice}</p>}
      {rows?.map((row) => <div key={row.employee} className={s.person}>
        {row.own ? <>
          <strong>Your work</strong>
          {row.average === null ? <small>Not yet rated</small> :
            <div className={s.flex}><Stars score={row.average} /><strong>{row.average.toFixed(2)} / 5</strong><small>{row.count} {row.count === 1 ? "rating" : "ratings"}</small></div>}
          {row.feedback.map((comment, index) => <p key={index}>{comment}</p>)}
        </> : <>
          <strong>{row.author}</strong>
          <Review row={row} busy={saving} onSave={save} />
        </>}
      </div>)}
    </div>
  </section>;
}

export default function KpiPanel({ today, me, peopleAccess }) {
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [employee, setEmployee] = useState("");
  const [view, setView] = useState("work");
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const version = useRef(0);
  const key = JSON.stringify([me.id, peopleAccess, month, employee]);
  const data = report?.key === key ? report.data : null;
  const refresh = useCallback(async () => {
    const requestId = ++version.current;
    try {
      const params = new URLSearchParams({ kpis: month, employee, compare: "1" });
      const result = await request("?" + params);
      if (requestId === version.current) { setReport({ key, data: result }); setError(""); }
    } catch (failure) {
      if (requestId === version.current) setError(failure.message);
    }
  }, [month, employee, key]);
  useLiveRefresh(refresh, 15000, Boolean(month && month <= current && month >= "2000-01"));
  const reset = () => {
    version.current++;
    setNotice(""); setError(""); setView("work");
  };
  const save = async (url, config, success) => {
    setSaving(true); setError(""); setNotice("");
    try {
      await request(url, { ...config, method: "POST" });
      setNotice(success);
      await refresh();
      return true;
    } catch (failure) { setError(failure.message); return false; }
    finally { setSaving(false); }
  };
  const queueCount = data?.queue.filter((row) => row.editable && !row.myScore).length || 0;

  return <section className={s.section} aria-label="Monthly KPIs">
    <div className={s.toolbar}>
      <div className={s.filters}>
        {peopleAccess && <label>Employee<select disabled={saving} value={employee} onChange={(e) => { reset(); setEmployee(e.target.value); }}>
          <option value="">My results</option>
          {(report?.data.directory || []).filter((p) => p._id !== me.id).map((p) =>
            <option key={p._id} value={p._id}>{p.name}{p.designation ? " · " + p.designation : ""}</option>)}
        </select></label>}
        <label>Report month<input type="month" max={current} min="2000-01" value={month} disabled={saving}
          onChange={(e) => { reset(); setMonth(e.target.value); }} /></label>
      </div>
    </div>
    {error && <p className={styles.alert} role="alert">{error} <button type="button" onClick={refresh}>Retry</button></p>}
    {notice && <p className={styles.feedbackDone} role="status"><Icon name="Check" /> {notice}</p>}
    {!month || month > current || month < "2000-01" ? <p>Select the current month or an earlier month.</p> :
    !data ? (!error && <p role="status">Loading monthly results…</p>) : <>
      {data.previous && <MonthlyTargets key={key} report={data} current={current} user={employee || me.id} canEdit={peopleAccess}
        submit={(values) => save("", { headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) }, "Monthly targets saved.")} />}
      <Summary quality={data.quality} delivery={data.delivery} />
      <section className={styles.panel}>
        <header className={s.nav}>
          <div className={styles.segment} aria-label="KPI details">
            {[["work", "Task ratings"], ...(data.mine ? [["reviews", "Rate tasks" + (queueCount ? " (" + queueCount + ")" : "")]] : []), ["deadlines", "Delivery"]].map(([id, label]) =>
              <button key={id} type="button" aria-pressed={id === view} onClick={() => { setView(id); setNotice(""); }}>{label}</button>)}
          </div>
          <small>{monthLabel(month)} · {current === month ? "In progress" : "Reviews closed"}</small>
        </header>
        {view === "deadlines" ? <DeliveryList delivery={data.delivery} /> : <>
          <p className={s.helper}>{view === "reviews" ?
            (month !== current ? "Ratings close at the end of each month." : "Rate the designers and editors you work with on assigned tasks in review or completed. You can update your rating until month-end.") :
            "Ratings come directly from tasks. Each rated task counts equally. Unrated tasks do not lower the average."}</p>
          <WorkList key={key + view} items={view === "reviews" ? data.queue : data.work} reviewing={view === "reviews"} closed={month !== current} onSave={save} busy={saving} />
        </>}
      </section>
    </>}
  </section>;
}

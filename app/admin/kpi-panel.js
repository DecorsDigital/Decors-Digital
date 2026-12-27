"use client";

import { useCallback, useRef, useState } from "react";
import { Icon } from "./workspace-ui";
import { Stars } from "./feedback-panels";
import { useLiveRefresh } from "./live-sync";
import { fileLimit, uploadLimit } from "../operations/kpis.mjs";
import styles from "./workspace.module.css";
import s from "./kpi-panel.module.css";

const endpoint = "/api/admin/operations/";
const day = (value) => value ? new Date(value + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "Not recorded";
const monthLabel = (value) => new Date(value + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

async function request(url, init) {
  const response = await fetch(endpoint + url, { ...init, cache: "no-store" });
  if (response.status === 413) throw new Error("Upload too large. Try a smaller export.");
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
        <p>{quality.rated} of {quality.total} submissions rated · {quality.reviews} {quality.reviews === 1 ? "review" : "reviews"}</p>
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

function WorkUpload({ options, onSave, busy }) {
  const [error, setError] = useState("");
  if (!options.length) return <p className={styles.muted}>No assigned tasks available. Each task accepts one submission per creator.</p>;
  return <form className={s.upload} onSubmit={async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const files = form.getAll("files");
    if (files.length > fileLimit || files.some((file) => !file.size) || files.reduce((n, file) => n + file.size, 0) > uploadLimit) {
      setError("Choose up to 3 non-empty files, 40 MB combined."); return;
    }
    setError("");
    await onSave("?submitWork", { headers: { "X-Work-Upload": "1" }, body: form }, "Work submitted for review.");
  }}>
    <label>Assigned task<select name="task" required defaultValue="">
      <option value="" disabled>Select a task</option>
      {options.map((task) => <option key={task.id} value={task.id}>{task.project} / {task.name}</option>)}
    </select></label>
    <label>Attachments<input type="file" name="files" required multiple accept=".jpg,.jpeg,.png,.webp,.pdf,.mp4,.webm" /></label>
    <small>Up to 3 files, 40 MB total. JPG, PNG, WebP, PDF, MP4 or WebM. Submit the final version once per task.</small>
    {error && <p role="alert">{error}</p>}
    <button type="submit" className={styles.primary} disabled={busy}>{busy ? "Uploading…" : "Submit for review"}</button>
  </form>;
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
  const score = draft?.score ?? row.myScore;
  const comment = draft?.comment ?? row.myComment;
  const changed = score !== row.myScore || comment !== row.myComment;
  if (!row.editable) return <p>{score ? "Your rating: " + score + "/5" : "Reviews closed"}</p>;
  return <form className={s.review} onSubmit={async (event) => {
    event.preventDefault();
    if (await onSave("", { headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rateWork", id: row.id, score, comment }) }, "Review saved.")) setDraft(null);
  }}>
    <div className={s.flex}>
      <Stars label={"Rate " + row.name} score={score} onChange={(value) => setDraft({ score: value, comment })} />
      <small>{score ? score + " / 5" : "Rate this work"}</small>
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
  if (!items.length) return <p className={s.empty}>{reviewing ? "No other work was shared in your projects this month." : "No work submitted this month."}</p>;
  return <div>{items.map((row) => <article className={s.sample} key={row.id}>
    <div className={s.flex}>
      <div><strong>{row.name}</strong><p>{[row.author, row.project, day(row.day)].filter(Boolean).join(" · ")}</p></div>
      {!reviewing && (row.average === null ? <small>{closed ? "Not rated" : "Awaiting ratings"}</small> :
        <div className={s.flex}><Stars score={row.average} /><strong>{row.average.toFixed(2)} / 5</strong><small>{row.count} {row.count === 1 ? "rating" : "ratings"}</small></div>)}
    </div>
    <Files row={row} />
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

export default function KpiPanel({ today, me, peopleAccess }) {
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [employee, setEmployee] = useState("");
  const [view, setView] = useState("work");
  const [upload, setUpload] = useState(false);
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
      const params = new URLSearchParams({ kpis: month, employee });
      const result = await request("?" + params);
      if (requestId === version.current) { setReport({ key, data: result }); setError(""); }
    } catch (failure) {
      if (requestId === version.current) setError(failure.message);
    }
  }, [month, employee, key]);
  useLiveRefresh(refresh, 15000, Boolean(month && month <= current && month >= "2000-01"));
  const reset = () => {
    version.current++;
    setNotice(""); setError(""); setUpload(false); setView("work");
  };
  const save = async (url, config, success) => {
    setSaving(true); setError(""); setNotice("");
    try {
      await request(url, { ...config, method: "POST" });
      setNotice(success); setUpload(false);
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
      {data?.eligible && month === current && <button type="button" className={styles.primary} aria-expanded={upload} disabled={saving}
        onClick={() => { setUpload(!upload); setError(""); setNotice(""); }}><Icon name={upload ? "Back" : "Plus"} />{upload ? "Cancel" : "Submit work"}</button>}
    </div>
    {error && <p className={styles.alert} role="alert">{error} <button type="button" onClick={refresh}>Retry</button></p>}
    {notice && <p className={styles.feedbackDone} role="status"><Icon name="Check" /> {notice}</p>}
    {!month || month > current || month < "2000-01" ? <p>Select the current month or an earlier month.</p> :
    !data ? (!error && <p role="status">Loading monthly results…</p>) : <>
      {upload && data.eligible && month === current && <div className={styles.panel}>
        <div className={styles.panelBody}><WorkUpload options={data.options} onSave={save} busy={saving} /></div>
      </div>}
      <Summary quality={data.quality} delivery={data.delivery} />
      <section className={styles.panel}>
        <header className={s.nav}>
          <div className={styles.segment} aria-label="KPI details">
            {[["work", "Submissions"], ...(data.mine ? [["reviews", "Review work" + (queueCount ? " (" + queueCount + ")" : "")]] : []), ["deadlines", "Delivery"]].map(([id, label]) =>
              <button key={id} type="button" aria-pressed={id === view} onClick={() => { setView(id); setNotice(""); }}>{label}</button>)}
          </div>
          <small>{monthLabel(month)} · {current === month ? "In progress" : "Reviews closed"}</small>
        </header>
        {view === "deadlines" ? <DeliveryList delivery={data.delivery} /> : <>
          <p className={s.helper}>{view === "reviews" ? (month !== current ? "Reviews for this month are closed." : "Rate your teammates’ work from 1 to 5. You can edit your rating until month-end. Creators see comments without your name.") :
            data.mine && !data.eligible && !data.work.length ?
              "Designers and video editors can submit work. Open Review work to rate your teammates’ submissions, or Delivery to check your deadlines." :
            "Each rated task counts equally. Unrated submissions are excluded. Project teammates and administrators can review work until month-end, Dhaka time."}</p>
          <WorkList key={key + view} items={view === "reviews" ? data.queue : data.work} reviewing={view === "reviews"} closed={month !== current} onSave={save} busy={saving} />
        </>}
      </section>
    </>}
  </section>;
}

"use client";
import { useEffect, useCallback, useState } from "react";
import { feedbackCategories, mealPrivacyMinimum, isMealDay, menuDays, shiftDay, weekStart } from "../operations/feedback.mjs";
import { Icon } from "./workspace-ui";
import { useLiveRefresh } from "./live-sync";
import styles from "./workspace.module.css";

const endpoint = "/api/admin/operations/";
const dayLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const displayDay = (day) => dayLabel.format(new Date(day + "T00:00:00Z"));

export function Stars({ score, onChange, label = "Rating" }) {
  const interactive = typeof onChange === "function";
  return <div className={styles.stars} role={interactive ? "group" : "img"} aria-label={interactive ? label : score.toFixed(1) + " out of 5 stars"}>
    {[1,2,3,4,5].map((star) => interactive ?
      <button type="button" key={star} title={star + " of 5 stars"} aria-label={star + " of 5 stars"} aria-pressed={score === star}
        data-filled={score >= star} onClick={() => onChange(star)}><Icon name="Rating" /></button> :
      <span key={star} data-filled={score >= star - .5}><Icon name="Rating" /></span>)}
  </div>;
}
function RatingForm({ category, submit, busy, onSaved }) {
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState("");
  return <form className={styles.ratingForm} onSubmit={async (event) => {
    event.preventDefault();
    if (await submit({ action: "rateFeedback", category: category.id, score, comment })) { onSaved?.(score); setScore(0); setComment(""); }
  }}>
    <p>{category.prompt}</p>
    <Stars score={score} onChange={setScore} label={category.label + " rating"} />
    <small className={styles.muted}>{score ? score + " / 5" : "Choose 1 to 5 stars"}</small>
    <label>What can be improved? (optional)<textarea rows={3} maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Share constructive, anonymous feedback…" /></label>
    <button className={styles.primary} disabled={!score || busy}><Icon name="Check" /> Submit rating</button>
  </form>;
}
function Card({ category, children }) {
  return <section className={styles.panel}><header className={styles.panelHeading}><h2 className={styles.iconHeading}><Icon name={category.icon} />{category.label}</h2></header><div className={styles.panelBody}>{children}</div></section>;
}
function MealReceipt({ day, score }) {
  return <div role="status">
    <p className={styles.feedbackDone}><Icon name="Check" /> Meal rating saved for {displayDay(day)}.</p>
    {score && <div className={styles.ratingAverage}><Stars score={score} /><strong>Your rating: {score} / 5</strong></div>}
  </div>;
}

function FeedbackTable({ rows, comments, category }) {
  return <div className={styles.feedbackTableWrap}><table className={styles.feedbackTable}><thead><tr><th>{category.id === "meal" ? "Date" : "Month"}</th><th>Average rating</th><th>Responses</th></tr></thead>
    <tbody>{rows.length ? rows.map((row) => <tr key={row.period}><td>{row.period.length === 10 ? displayDay(row.period) : row.period}</td><td>
      {row.average == null ? <span className={styles.muted}>{mealPrivacyMinimum - row.count} more needed</span> :
        <div className={styles.ratingAverage}><Stars score={row.average} /><strong>{row.average.toFixed(1)}</strong></div>}
    </td><td>{row.count}</td></tr>) : <tr><td colSpan={3} className={styles.muted}>{category.id === "meal" ? "No meal ratings yet." : "No period has at least 3 responses yet."}</td></tr>}</tbody></table>
    {comments.length > 0 && <details className={styles.feedbackComments}><summary>Improvement suggestions ({comments.length})</summary>{comments.map((entry, i) => <article key={i}><small>{entry.period}</small><p>{entry.comment}</p></article>)}</details>}
  </div>;
}
export function Ratings({ data, admin, submit, busy, openMeals, refresh }) {
  if (!data) return <p role="status">Loading feedback…</p>;
  return <>
    <p className={styles.muted}>{admin ? "Meal response counts appear immediately. Averages and suggestions are only shared after three responses in the same period." : "Your ratings are anonymous. Avoid including names or identifying details in suggestions."}</p>
    <div className={admin ? styles.feedbackStack : styles.feedbackGrid}>
      {feedbackCategories.map((category) => <Card key={category.id} category={category}>
        {admin ? <FeedbackTable category={category} rows={data.summary?.[category.id] || []} comments={(data.comments || []).filter((row) => row.category === category.id)} /> :
          category.id === "meal" ? <>{data.submitted?.meal ? <MealReceipt day={data.today} /> : <p>{isMealDay(data.today) ? "Rate today’s meal in the meal planner." : "Meal ratings are open Sunday through Thursday."}</p>}<button type="button" onClick={openMeals}><Icon name="Meals" /> Open meals <Icon name="Arrow" /></button></> :
          data.submitted?.[category.id] ? <p className={styles.feedbackDone}><Icon name="Check" /> Submitted for this month.</p> :
          <RatingForm category={category} submit={submit} busy={busy} onSaved={refresh} />}
      </Card>)}
    </div>
    {admin && data.legacy?.length > 0 && <details className={styles.expandable}><summary>Previous monthly survey (archive)</summary><div className={styles.feedbackTableWrap}><table className={styles.feedbackTable}><thead><tr><th>Month</th><th>Work culture</th><th>Meal quality</th><th>Work-life balance</th><th>Responses</th></tr></thead><tbody>{data.legacy.map((row) => <tr key={row._id}><td>{row._id}</td><td>{row.average?.toFixed(1) ?? "-"}</td><td>{row.meal?.toFixed(1) ?? "-"}</td><td>{row.balance?.toFixed(1) ?? "-"}</td><td>{row.count}</td></tr>)}</tbody></table>{(data.legacyComments || []).map((entry, i) => <p key={i}>{entry.month}: {entry.comment}</p>)}</div></details>}
  </>;
}
export function Meals({ today, canManage, canRate, submit, busy }) {
  const [start, setStart] = useState(() => weekStart(today));
  const [view, setView] = useState(null);
  // Keep the exact score in this view only. Anonymous feedback has no user ID.
  const [receipt, setReceipt] = useState(null);
  const [draft, setDraft] = useState({});
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const response = await fetch(endpoint + "?meals=" + start, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load the meal plan.");
      const data = await response.json();
      setView(data); setError("");
    } catch (e) { setError(e.message); }
  }, [start]);
  useLiveRefresh(refresh, 5000);
  useEffect(() => { setEditing(false); setDraft({}); }, [start, canManage]);
  const data = view?.start === start ? view : null;
  const days = data?.days || menuDays(start);
  const currentWeek = start === weekStart(today);
  return <>
    <section className={styles.panel}>
      <header className={styles.panelHeading}><div className={styles.row}><h2 className={styles.iconHeading}><Icon name="Calendar" /> Weekly meal plan</h2>
        <div className={styles.weekNavigation}>
          <button type="button" title="Previous week" aria-label="Previous week" onClick={() => setStart(shiftDay(start, -7))}><Icon name="Back" /></button>
          <button type="button" onClick={() => setStart(weekStart(today))}>This week</button>
          <button type="button" title="Next week" aria-label="Next week" onClick={() => setStart(shiftDay(start, 7))}><Icon name="Arrow" /></button>
        </div></div></header>
      <div className={styles.panelBody}>
        <div className={styles.row}><strong>{displayDay(start)} to {displayDay(shiftDay(start, 4))}</strong>{canManage && data && !editing && <button type="button" onClick={() => { setDraft(Object.fromEntries(days.map((day) => [day.day, day.menu || ""]))); setEditing(true); }}><Icon name="Edit" /> Edit menu</button>}</div>
        {error && <p role="alert">{error} <button type="button" onClick={refresh}>Retry</button></p>}
        {!data ? <p role="status">Loading menu…</p> : <form className={styles.mealForm} onSubmit={async (event) => {
          event.preventDefault();
          if (canManage && editing && await submit({ action: "saveMealMenu", start, days: draft })) { setEditing(false); await refresh(); }
        }}>
          <div className={styles.mealGrid}>{days.map((day) => <article key={day.day} className={styles.mealDay} data-today={day.day === today}>
            <div className={styles.mealDayHeading}><Icon name="Meals" /><strong>{day.label}</strong>{day.day === today && <span className={styles.todayLabel}>Today</span>}</div>
            <small>{displayDay(day.day)}</small>
            {canManage && editing ? <label className={styles.mealLabel}>Menu<textarea aria-label={day.label + " menu"} rows={4} maxLength={800} value={draft[day.day] || ""} onChange={(event) => setDraft((old) => ({ ...old, [day.day]: event.target.value }))} placeholder="e.g. Rice, chicken curry, vegetables" /></label> : <p className={styles.mealMenu}>{day.menu || "Menu not published yet"}</p>}
          </article>)}</div>
          {canManage && editing && <div className={styles.actions}><button type="button" onClick={() => setEditing(false)}>Cancel</button><button className={styles.primary} disabled={busy}><Icon name="Check" /> Save weekly menu</button></div>}
        </form>}
      </div>
    </section>
    {canManage && data?.management && <section className={styles.panel}>
      <header className={styles.panelHeading}><h2 className={styles.iconHeading}><Icon name="Rating" /> Meal quality feedback</h2></header>
      <div className={styles.panelBody}>
        <p className={styles.muted}>Response counts appear immediately. Averages and suggestions appear after three responses on the same day.</p>
        <FeedbackTable category={feedbackCategories[2]} rows={data.management.rows} comments={data.management.comments} />
      </div>
    </section>}
    {canRate && currentWeek && <Card category={feedbackCategories[2]}>
      {!isMealDay(today) ? <p>Meal ratings are open Sunday through Thursday.</p> :
        receipt?.day === today || (data?.today === today && data.submitted) ? <MealReceipt day={today} score={receipt?.day === today ? receipt.score : null} /> :
        !data || data.today !== today ? <p>Loading today's feedback…</p> :
        <RatingForm key={today} category={feedbackCategories[2]} submit={submit} busy={busy} onSaved={(score) => {
          setReceipt({ day: today, score });
          void refresh();
        }} />}
    </Card>}
  </>;
}

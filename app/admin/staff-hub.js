"use client";

import { useCallback, useState } from "react";
import { Field, Form, Panel, Rows } from "./workspace-forms";
import { useLiveRefresh } from "./live-sync";
import styles from "./workspace.module.css";
import h from "./staff-hub.module.css";

function useFeed(query) {
  const [record, setRecord] = useState({});
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/operations/?" + query, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.message || "Could not load this section.");
      setRecord({ query, data });
    } catch (error) { setRecord({ query, error: error.message }); }
  }, [query]);
  useLiveRefresh(refresh, 30000, Boolean(query));
  return record.query === query ? record : {};
}

function Pending({ error }) {
  return <p role="status" className={error ? styles.alert : styles.muted}>{error || "Loading…"}</p>;
}

function DocumentForm({ children, label, save }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return <form className={h.form} onSubmit={async (event) => {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    setError(""); setPending(true);
    try {
      const { file, ...values } = Object.fromEntries(new FormData(form));
      if (file?.size || file?.name) {
        if (!file.size || file.size > 1048576 || !/\.pdf$/i.test(file.name)) throw new Error("Choose a PDF no larger than 1 MB.");
        values.pdf = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error("The file could not be read."));
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.readAsDataURL(file);
        });
      }
      if (await save(values)) form.reset();
    } catch (e) { setError(e.message); }
    finally { setPending(false); }
  }}>
    {children}
    {error && <p role="alert" className={styles.alert}>{error}</p>}
    <div><button type="submit" disabled={pending} className={styles.primary}>{pending ? "Saving…" : label}</button></div>
  </form>;
}

export function EmploymentRecord({ person, submit }) {
  const [opened, setOpened] = useState(false);
  const { data, error } = useFeed(opened ? "staffRecord=" + encodeURIComponent(person._id) : "");
  const pdf = () => submit({ action: "staffPdf", type: "joining", id: person._id });
  return <details className={styles.expandable} onToggle={(event) => setOpened(event.currentTarget.open)}>
    <summary>Employment record</summary>
    <div className={h.form}>{!data ? <Pending error={error} /> : <>
      <div className={styles.row}><strong>Current role</strong><span>{[data.designation, data.additionalDesignation].filter(Boolean).join(" · ") || "Not assigned"}</span></div>
      {data.joiningLetterName && <div><button type="button" onClick={pdf}>Download joining letter</button></div>}
      <DocumentForm key={JSON.stringify(data)} label="Save employment record" save={(values) => submit({ ...values, action: "staffDetails", id: person._id })}>
        <div className={h.fields}>
          <Field label="Date of birth" name="birthDate" type="date" required={false} defaultValue={data.birthDate} />
          <Field label="Joining date" name="joined" type="date" required={false} defaultValue={data.joined} />
          <Field label="Joining designation" name="joiningDesignation" required={false} maxLength={120} defaultValue={data.joiningDesignation} />
          <Field label="Last promotion date" name="promotionDate" type="date" required={false} defaultValue={data.promotionDate} />
        </div>
        <Field label={(data.joiningLetterName ? "Replace" : "Upload") + " joining letter (PDF, up to 1 MB)"} type="file" name="file" accept="application/pdf" required={false} />
      </DocumentForm>
    </>}</div>
  </details>;
}

export function AnnouncementComposer({ activePeople, submit, confirmAction }) {
  const [target, setTarget] = useState("everyone");
  const [chosen, select] = useState([]);
  const [query, search] = useState("");
  const selected = target === "selected";
  return <Panel title="New announcement">
    <Form action="publishAnnouncement" label="Publish and email" className={h.form} submit={(values, form) => {
      if (selected && !chosen.length) return false;
      const recipients = selected ? chosen : [];
      const who = selected ? recipients.map((id) => activePeople.find((row) => row._id === id)?.name || "Unavailable employee").join(", ") : "all active employees";
      confirmAction("Publish announcement?", "Only " + who + " will receive this notice in the workspace and by email.", "Publish and send", async () => {
        if (await submit({ ...values, audience: target, recipients })) {
          form.reset(); select([]); search(""); setTarget("everyone");
        }
      });
      return false;
    }}>
      <label>Send to<select value={target} onChange={(e) => setTarget(e.target.value)}>
        <option value="everyone">All active employees</option><option value="selected">Selected employees only</option>
      </select></label>
      {selected && <div className={h.form}>
        <label>Recipients · {chosen.length} selected<input type="search" value={query} placeholder="Find an employee" onChange={(e) => search(e.target.value)} /></label>
        <div className={h.picker}>{activePeople.filter((p) => (p.name + " " + p.email).toLowerCase().includes(query.trim().toLowerCase())).map((p) =>
          <label key={p._id}><input type="checkbox" checked={chosen.includes(p._id)} onChange={(e) => select(e.target.checked ? [...chosen, p._id] : chosen.filter((id) => id !== p._id))} />
            <span>{p.name}<small>{p.email}</small></span></label>)}</div>
        {!chosen.length && <small>Select at least one employee to send a private notice.</small>}
      </div>}
      <Field label="Subject" name="title" maxLength={140} />
      <label>Office notice<textarea name="body" required rows={6} maxLength={5000} /></label>
    </Form>
  </Panel>;
}

function PolicyEditor({ item, categories, submit, cancel }) {
  return <DocumentForm label="Save policy" save={async ({ visibility, ...values }) => {
    const saved = await submit({ ...values, action: "savePolicy", id: item?._id, revision: item?.revision, published: visibility === "publish" });
    if (saved) cancel();
    return saved;
  }}>
    <Field label="Policy title" name="title" defaultValue={item?.title} maxLength={160} />
    <div className={h.fields}>
      <Field label="Category" name="category" options={categories} defaultValue={item?.category} />
      <Field label="Visibility" name="visibility" options={[["draft", "Draft · HR only"], ["publish", "Published · all employees"]]} defaultValue={item?.published ? "publish" : "draft"} />
    </div>
    <label>Policy text<textarea name="body" rows={8} required maxLength={12000} defaultValue={item?.body} /></label>
    <Field label={(item?.fileName ? "Replace" : "Attach") + " policy PDF (optional, up to 1 MB)"} name="file" type="file" accept="application/pdf" required={false} />
    <div><button type="button" onClick={cancel}>Cancel</button></div>
  </DocumentForm>;
}

export function Policies({ access, submit }) {
  const { data, error } = useFeed("policies");
  const [category, setCategory] = useState("");
  const [edit, setEdit] = useState(null);
  if (!data) return <Pending error={error} />;
  return <>
    {access.people && edit && <Panel title={edit._id ? "Edit policy" : "New policy"}>
      <PolicyEditor key={edit._id || "new"} item={edit} categories={data.categories} submit={submit} cancel={() => setEdit(null)} />
    </Panel>}
    <Panel title="Policy library">
      <div className={styles.row}>
        <select aria-label="Policy category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>{data.categories.map((name) => <option key={name}>{name}</option>)}
        </select>
        {access.people && !edit && <button className={styles.primary} onClick={() => setEdit({})}>New policy</button>}
      </div>
      <Rows items={data.items.filter((row) => !category || row.category === category)} empty="No policies available." render={(row) => <>
        <details className={h.policy}>
          <summary><strong>{row.title}</strong><small>{row.category} · {row.published ? "Published" : "Draft"} · {new Date(row.updatedAt).toLocaleDateString("en-GB")}</small></summary>
          <p className={styles.message}>{row.body}</p>
        </details>
        <div className={styles.actions}>
          {row.fileName && <button onClick={() => submit({ action: "staffPdf", type: "policy", id: row._id })}>Download PDF</button>}
          {access.people && !edit && <button onClick={() => { setEdit(row); window.scrollTo({top:0}); }}>Edit policy</button>}
        </div>
      </>} />
    </Panel>
  </>;
}

export function Leaders() {
  const { data, error } = useFeed("leaders");
  return <Panel title="Top performers this month">
    {!data ? <Pending error={error} /> : !data.leaders.length ? <p className={styles.muted}>No tasks rated this month.</p> :
      <div className={h.metrics}>{data.leaders.map((row, i) => <div className={h.metric} key={i}>
        <small>#{i + 1} · {row.rated} rated {row.rated === 1 ? "task" : "tasks"}</small>
        <strong>{row.name}</strong><span>{row.score.toFixed(2)} / 5</span>
      </div>)}</div>}
  </Panel>;
}

export function TeamStatus({ access }) {
  const { data, error } = useFeed("teamStatus");
  const [search, setSearch] = useState("");
  const [state, setState] = useState("");
  if (!data) return <Pending error={error} />;
  const filtered = data.filter((p) => (!state || p.state === state) &&
    [p.name, p.department, p.designation].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <Panel title={access.people || access.teamReport ? "Company status today" : "My project teams today"}>
    <div className={h.fields}>
      <label>Find a teammate<input type="search" placeholder="Name, department or role" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      <label>Attendance<select value={state} onChange={(e) => setState(e.target.value)}><option value="">All statuses</option>
        {[...new Set(data.map((row) => row.state))].map((value) => <option key={value}>{value}</option>)}</select></label>
    </div>
    <Rows items={filtered} empty="No matching teammates." render={(p) => <div className={h.row}>
      <div><strong>{p.name}</strong><small>{[p.department, p.designation].filter(Boolean).join(" · ")}</small></div>
      <span className={styles.status} data-status={p.state === "Checked in" ? "Approved" : "Pending"}>{p.state}</span>
      <div className={h.numbers}><span>{p.open} open</span><span>{p.review} in review</span><span className={p.overdue ? h.warn : ""}>{p.overdue} overdue</span></div>
    </div>} />
  </Panel>;
}

export function LeaveOverview({ balances, access, activePeople, me, today, personName }) {
  const [user, setUser] = useState("");
  const choices = new Map(activePeople.map((person) => [person._id, person.name]));
  for (const row of balances) if (!choices.has(row.user)) choices.set(row.user, personName(row.user));
  const selected = access.people ? user : me.id;
  const rows = balances.filter((row) => !selected || row.user === selected);
  return <Panel title={"Leave balance · " + today.slice(0, 4)}>
    {access.people && <label>Employee<select value={user} onChange={(e) => setUser(e.target.value)}>
      <option value="">All employees</option>
      {[...choices].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>}
    <Rows items={rows} empty="No leave entitlement configured for this year." render={(item) => <div className={h.row}>
      <strong>{personName(item.user)}</strong>
      <div className={h.numbers}>
        <span><small>Total days</small>{item.entitlement / 100}</span>
        <span><small>Taken</small>{(item.used || 0) / 100}</span>
        <span><small>Remaining</small><b>{(item.entitlement - (item.used || 0)) / 100}</b></span>
      </div>
    </div>} />
  </Panel>;
}

export function MonthlyTargets({ report, current, user, canEdit, submit }) {
  const { goal, previous, completed, month, quality, delivery } = report;
  const [period, setPeriod] = useState(month < current ? current : month);
  const plan = report.plans?.find((item) => item.month === period);
  const metrics = [
    ["Completed tasks", completed, goal?.count, previous.completed, ""],
    ["Task quality", quality.score, goal?.quality, previous.quality, " / 5"],
    ["On-time delivery", delivery.percent, goal?.onTime, previous.onTime, "%"],
  ];
  const display = (value, unit) => value == null ? "Not rated" : Number(value.toFixed(2)) + unit;
  return <Panel title="Monthly targets and results">
    <p>{goal ? goal.objective : "No targets set for " + month + "."}</p>
    <div className={h.metrics}>
      {metrics.map(([name, actual, target, prior, unit]) => <div className={h.metric} key={name}>
        <small>{name}</small><strong>{actual == null && unit === "%" ? "No deadlines" : display(actual, unit)}</strong>
        {target != null && <span>Target: {display(target, unit)}{actual != null && (actual >= target ? " · Met" : " · Below target")}</span>}
        <small>{previous.month}: {prior == null ? "No data" : display(prior, unit)}</small>
      </div>)}
    </div>
    {report.plans?.filter((row) => row.month > month).map((row) =>
      <p key={row.month}><strong>{row.month}</strong> · {row.objective} · {row.count} tasks · {row.quality}/5 · {row.onTime}% on time</p>)}
    {canEdit && <details className={styles.expandable}>
      <summary>Set monthly targets</summary>
      <div className={h.form}>
        <label>Target month<input type="month" required min={current} value={period} onChange={(e) => setPeriod(e.target.value)} /></label>
        <Form key={period + JSON.stringify(plan)} action="kpiTarget" className={h.form} label="Save targets" submit={(values) => submit({ ...values, month: period, user })}>
          <label>Monthly objective<textarea name="objective" required maxLength={500} defaultValue={plan?.objective} /></label>
          <div className={h.fields}>
            <Field label="Tasks to complete" name="count" min={1} max={10000} type="number" defaultValue={plan?.count} />
            <Field label="Quality out of 5" name="quality" min={1} max={5} step="0.01" type="number" defaultValue={plan?.quality} />
            <Field label="On-time target (%)" name="onTime" min={0} max={100} type="number" defaultValue={plan?.onTime} />
          </div>
        </Form>
      </div>
    </details>}
  </Panel>;
}

export function PayBreakdown({ item, bdt }) {
  return <div className={h.pay}>{[["Basic pay",item.basic],["Additions",item.additions],["Deductions",item.deductions],["Net pay",item.net]].map(([label,value]) =>
    <div key={label}><small>{label}</small><strong>{bdt.format((value || 0) / 100)}</strong></div>)}</div>;
}

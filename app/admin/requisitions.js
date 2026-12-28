"use client";

import { useCallback, useRef, useState } from "react";
import { useLiveRefresh } from "./live-sync";
import { requisitionStatuses, pageSize } from "../operations/requisitions.mjs";
import { Panel, Form, Field, Rows } from "./workspace-forms";
import LinkedText from "./linked-text";
import styles from "./workspace.module.css";
import s from "./staff.module.css";

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" });
export default function Requisitions({ access, me, personName, busy, submit }) {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const version = useRef(0);
  const key = JSON.stringify([me.id, access.people, status, page]);
  const report = result?.key === key ? result.value : null;
  const refresh = useCallback(async () => {
    const token = ++version.current;
    try {
      const params = new URLSearchParams({ requisitions: status, page: String(page) });
      const response = await fetch("/api/admin/operations/?" + params, { cache: "no-store" });
      const value = await response.json();
      if (!response.ok) throw new Error(value.message);
      if (token !== version.current) return;
      if (page && !value.items.length) { setPage(page - 1); return; }
      setResult({ key, value }); setError("");
    } catch (failure) { if (token === version.current) setError(failure.message || "Could not load requisitions."); }
  }, [key, status, page]);
  useLiveRefresh(refresh, 6000);
  return <Panel title={access.people ? "Requisitions for review" : "My requisitions"}>
    <div role="group" aria-label="Filter requisitions" className={s.choices}>
      {["", ...requisitionStatuses].map((name) => <button key={name} type="button" aria-pressed={name === status} disabled={busy}
        onClick={() => { setPage(0); setStatus(name); setError(""); }}>{name || "All"}
        {report && <span>{name ? report.totals[name] : Object.values(report.totals).reduce((a, b) => a + b, 0)}</span>}</button>)}
    </div>
    {error && <p role="alert">{error} <button onClick={refresh}>Retry</button></p>}
    {!report ? !error && <p role="status">Loading requisitions…</p> : <>
      <Rows items={report.items} empty={status ? "No " + status.toLowerCase() + " requisitions." : "No requisitions yet."} render={(item) => <>
            <div className={styles.row}><strong>{personName(item.user)}</strong><span className={styles.status} data-status={item.status}>{item.status}</span></div>
            <time className={styles.muted} dateTime={item.createdAt}>{date.format(new Date(item.createdAt))}</time>
        <p className={s.detail}><LinkedText text={item.detail} /></p>
        {item.decision && <p className={s.detail}>Review: <LinkedText text={item.decision} /></p>}
        {access.people && item.user === me.id && item.status === "Pending" && <p>Another HR manager or administrator must review your requisition.</p>}
            {access.people && item.status === "Pending" && item.user !== me.id && <Form action="decideRequest" submit={async (values) => {
              const ok = await submit({ ...values, id: item._id });
              if (ok) await refresh();
              return ok;
            }} label="Save decision">
              <Field name="status" label="Decision" options={["Approved", "Rejected"]} /><Field name="detail" label="Review comment (optional)" required={false} maxLength={1000} />
            </Form>}
          </>} />
      {report.count > pageSize && <div className={s.navigation}>
        <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page + 1} of {Math.ceil(report.count / pageSize)}</span>
        <button disabled={(page + 1) * pageSize >= report.count} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </>}
  </Panel>;
}

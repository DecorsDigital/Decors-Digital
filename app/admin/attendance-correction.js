"use client";

import { useEffect, useState } from "react";
import { eligibleAttendanceDay } from "../operations/attendance-correction.mjs";
import { firstAttendanceCorrectionDay } from "../operations/rules.mjs";
import { Icon } from "./workspace-ui";
import styles from "./workspace.module.css";

const formatTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const displayTime = new Intl.DateTimeFormat("en-BD", {
  timeZone: "Asia/Dhaka", hour: "numeric", minute: "2-digit",
});
const timeValue = (value) => value ? formatTime.format(new Date(value)) : "";
const display = (value) => value ? displayTime.format(new Date(value)) : "Not recorded";

export function AttendanceCorrectionResult({ correction }) {
  if (!correction) return null;
  return <div className={styles.correctionResult}>
    <span className={styles.correctionPill}><Icon name="Check" /> Manual attendance saved</span>
    <span>{correction.day} · {display(correction.checkIn)} – {display(correction.checkOut)} · {correction.status}</span>
  </div>;
}

export default function AttendanceCorrectionReview({ item, admin, today, submit, busy }) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(item.start || "");
  const [loaded, setLoaded] = useState(null);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [decision, setDecision] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const validDate = eligibleAttendanceDay(day, today);
  const ready = admin && loaded?.day === day && validDate;
  const canSave = ready && checkIn && (!loaded.entry?.checkOut || checkOut) && !busy;

  useEffect(() => {
    if (!admin || !open || !validDate) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        setLoaded(null); setError("");
        const query = new URLSearchParams({ attendanceCorrection: item._id, day });
        const response = await fetch("/api/admin/operations/?" + query, { cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Could not load attendance.");
        if (controller.signal.aborted) return;
        setLoaded(result);
        setCheckIn(timeValue(result.entry?.checkIn));
        setCheckOut(timeValue(result.entry?.checkOut));
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message);
      }
    };
    void load();
    return () => controller.abort();
  }, [admin, open, day, validDate, item._id, reload]);

  return <details className={styles.correctionDetails} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary><Icon name="Attendance" /> {admin ? "Manual attendance entry" : "Review attendance correction"}<Icon name="Chevron" /></summary>
    <form className={styles.correctionForm} onSubmit={async (event) => {
      event.preventDefault();
      if (event.nativeEvent.submitter?.value === "reject") {
        await submit({ action: "decideRequest", id: item._id, status: "Rejected", detail: decision });
      } else if (canSave) {
        await submit({ action: "approveAttendanceCorrection", id: item._id, day, checkIn, checkOut, version: loaded.version, detail: decision });
      }
    }}>
      {admin ? <>
        <label>Attendance date<input type="date" aria-label="Attendance date" value={day} min={firstAttendanceCorrectionDay(today)} max={today} required readOnly={Boolean(item.start)} onChange={(event) => { setDay(event.target.value); setLoaded(null); setCheckIn(""); setCheckOut(""); }} /></label>
        {!validDate ? <p className={styles.muted}>{day ? "This date falls outside the eight-day correction window." : "Choose the date the employee missed their attendance."}</p> :
          error ? <div className={styles.row}><p role="alert">{error}</p><button type="button" onClick={() => setReload((value) => value + 1)}>Retry</button></div> :
          !ready ? <p role="status">Loading attendance record…</p> : <>
            <div className={styles.correctionRecord}><span className={styles.iconHeading}><Icon name={loaded.entry ? "Edit" : "Plus"} /><strong>{loaded.entry ? "Correct existing record" : "Create attendance record"}</strong></span>
              {loaded.entry ? <span>Recorded: {display(loaded.entry.checkIn)} – {display(loaded.entry.checkOut)}</span> : <span>No attendance recorded on this date.</span>}
              <button type="button" onClick={() => { setLoaded(null); setReload((value) => value + 1); }} title="Reload the employee's recorded times">Reload record</button>
            </div>
            <div className={styles.correctionTimes}>
              <label>Check-in (Dhaka time)<input type="time" aria-label="Check-in time" step="1" value={checkIn} required onChange={(event) => setCheckIn(event.target.value)} /></label>
              <label>Check-out (Dhaka time){!loaded.entry?.checkOut && <small className={styles.muted}>Optional if the employee has not left</small>}<input type="time" aria-label="Check-out time" step="1" value={checkOut} required={Boolean(loaded.entry?.checkOut)} onChange={(event) => setCheckOut(event.target.value)} /></label>
            </div>
          </>}
      </> : <p className={styles.muted}>An administrator must enter the check-in and check-out times to approve this request.</p>}
      <label>Review comment (optional)<textarea aria-label="Review comment" rows={2} value={decision} maxLength={1000} onChange={(event) => setDecision(event.target.value)} /></label>
      <div className={styles.correctionActions}>
        {admin && <button type="submit" className={styles.primary} disabled={!canSave}><Icon name="Check" /> Save manual entry & approve</button>}
        <button type="submit" value="reject" formNoValidate disabled={busy}>Reject request</button>
      </div>
    </form>
  </details>;
}

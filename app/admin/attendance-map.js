import { attendanceDay } from "../operations/activity.mjs";
import styles from "./workspace.module.css";

const legend = ["Fulfilled", "Late", "Absent", "Leave", "Short or open", "No record"];

export default function AttendanceMap({ today, employee, attendance, requests, policy }) {
  const end = new Date(today + "T00:00:00Z");
  const first = new Date(+end - (25 * 7 + end.getUTCDay()) * 86400000);
  const days = [];
  const entries = new Map(attendance.filter((entry) => entry.user === employee.id).map((entry) => [entry.day, entry]));
  const leave = requests.filter((item) => item.user === employee.id && item.type === "Leave" && item.status === "Approved");
  for (let time = +first; time <= +end; time += 86400000) {
    const day = new Date(time).toISOString().slice(0, 10);
    const status = attendanceDay({ day, today, entry: entries.get(day), leave: leave.some((item) => item.start <= day && item.end >= day),
      joined: employee.joined, workingDays: policy?.workingDays, targetHours: policy?.targetHours });
    days.push({ day, status });
  }
  return <>
    <p>Past 26 weeks · {policy?.targetHours || 7} hours to fulfill a day{!policy?.workingDays?.length && " · Configure working days to show absences"}</p>
    <div className={styles.heatScroll} tabIndex={0} aria-label="Attendance calendar">
      <div className={styles.heatmap}>{days.map(({ day, status }) => <span key={day} data-day={status} title={day + " · " + status} aria-label={day + ", " + status} role="img" />)}</div>
    </div>
    <div className={styles.legend}>{legend.map((status) => <span key={status}><i data-day={status} />{status}</span>)}</div>
  </>;
}

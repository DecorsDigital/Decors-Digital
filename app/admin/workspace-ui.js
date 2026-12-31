import { useEffect, useRef, useState } from "react";
import styles from "./workspace.module.css";

const icons = {
  Policies: "M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5Q16 3 12 6v15",
  Team: "M4 20v-2a6 6 0 0 1 12 0v2M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7M18 13q4 1 4 7",
  Meals: "M4 3v6a3 3 0 0 0 6 0V3 M7 3v18 M18 3c-4 2-4 8-4 10h4 M18 3v18",
  Calendar: "M4 5h16v16H4z M4 9h16 M8 3v4 M16 3v4 M8 13h2 M14 13h2 M8 17h2",
  Collaboration: "M3 12l5-5 5 3 3-3 5 5-8 8-4-2-2-3z M8 7l-3-3-4 4 3 4 M16 7l3-3 4 4-3 4",
  Flag: "M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0",
  Mention: "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0v2a2 2 0 0 0 4 0v-2a7 7 0 1 0-3 6",
  Desktop: "M3 4h18v12H3z M8 21h8 M12 16v5",
  Sound: "M4 9h4l5-4v14l-5-4H4z M16 9a4 4 0 0 1 0 6 M19 6a8 8 0 0 1 0 12",

  Edit: "M4 16v4h4l12-12-4-4L4 16z M14 6l4 4",
  Check: "m5 12 4 4L19 6",
  Back: "M20 12H4 M10 6l-6 6 6 6",
  Chevron: "m9 6 6 6-6 6",
  Preview: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  Download: "M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5",
  Grip: "M9 5h.1 M15 5h.1 M9 12h.1 M15 12h.1 M9 19h.1 M15 19h.1",
  Search: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6",
  Play: "M7 4l13 8-13 8z",
  Stop: "M6 6h12v12H6z",
  Plus: "M12 5v14 M5 12h14",
  Announcements: "M4 10v4h4l9 4V6L8 10H4z M8 14l2 5 M20 9l1-1 M20 15l1 1",
  Requisition: "M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h4",
  KPIs: "M3 4v17h18 M7 16l4-5 4 2 6-8 M15 5h6v6",
  Rating: "M12 3l2.7 5.6 6.3.8-4.6 4.5 1.1 6.3-5.5-3-5.5 3 1.1-6.3L3 9.4l6.3-.8L12 3z",
  Delete: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 10v7 M14 10v7",
  Mail: "M3 5h18v14H3z M3 6l9 7 9-7",
  Sidebar: "M3 4h18v16H3z M9 4v16 M16 9l-3 3 3 3",
  Notifications: "M18 8a6 6 0 0 0-12 0v5l-2 3h16l-2-3z M10 20h4",
  Attachment: "M8 13l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8",
  Theme: "M20 15a8 8 0 0 1-11-11 8 8 0 1 0 11 11",
  Home: "m3 10 9-7 9 7v11h-6v-7H9v7H3z",
  Overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  Attendance: "M12 7v5l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0",
  Requests: "M8 4h8 M8 3h8v4H8z M16 5h3v16H5V5h3 M8 12h8 M8 16h6",
  Projects: "M3 7V5h6l2 2h10v13H3z M3 11h18",
  Payroll: "M4 6h16v12H4z M4 10h16 M8 15h3",
  Messages: "M21 4H3v13h4v4l5-4h9z M7 9h10 M7 13h7",
  People: "M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2 M13 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M17 4a3 3 0 0 1 0 6 M21 21v-2a4 4 0 0 0-3-4",
  Settings: "M4 6h16 M4 12h16 M4 18h16 M8 4v4 M15 10v4 M10 16v4",
  Profile: "M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  Finance: "M4 20V4 M4 20h16 M8 15l4-5 3 2 5-6",
  Arrow: "M4 12h15 M14 7l5 5-5 5",
  Logout: "M10 4H4v16h6 M8 12h13 M17 8l4 4-4 4",
};

export function Icon({ name }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none"
    stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name] || icons.Overview} />
  </svg>;
}

export function Brand() {
  return <div className={styles.brand}><img src="/assets/images/logos/decors-os.webp" alt="" width="56" height="56" /><div><strong>Decor's OS</strong></div></div>;
}

export function useAuthTheme() {
  const [theme, setTheme] = useState("system");
  useEffect(() => {
    const saved = localStorage.getItem("decors-workspace-theme");
    if (saved === "light" || saved === "dark") setTheme(saved);
  }, []);
  return theme;
}

export function AuthFrame({ title, description, children }) {
  const theme = useAuthTheme();
  return <main className={styles.signin} data-theme={theme}>
    <aside className={styles.authBrand}>
      <Brand />
      <div><h2>Your team.<br />One workspace.</h2><p>Manage client work, track attendance, and find your HR tools in one place.</p></div>
    </aside>
    <section className={styles.authContent}>
      <h1>{title}</h1>
      <p>{description}</p>
      {children}
    </section>
  </main>;
}

export function WorkspaceLoader({ overlay = false, label = "Loading workspace" }) {
  return <div className={overlay ? styles.loadingOverlay : styles.loading} role="status" aria-label={label}>
    <img className={styles.loadingLogo} src="/assets/images/logos/decors-os.webp" alt="" width="144" height="144" />
  </div>;
}

export function ConfirmationDialog({ confirmation, dismiss }) {
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return <dialog ref={dialog} className={styles.confirmation} aria-labelledby="confirmation-title"
    aria-describedby="confirmation-description" onClose={() => {
      const accepted = dialog.current.returnValue === "confirm";
      dismiss();
      if (accepted) void confirmation.run();
    }}>
    <form method="dialog">
      <h2 id="confirmation-title">{confirmation.title}</h2>
      <p id="confirmation-description">{confirmation.description}</p>
      <div className={styles.actions}>
        <button value="cancel" autoFocus>Cancel</button>
        <button value="confirm" className={confirmation.danger ? styles.danger : styles.primary}>{confirmation.label}</button>
      </div>
    </form>
  </dialog>;
}

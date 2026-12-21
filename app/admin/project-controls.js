import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./workspace-ui";
import styles from "./workspace.module.css";

const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
const hue = (id) => [...String(id)].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 0);
export function AvatarStack({ ids = [], nameOf, max = 5, showNames = false }) {
  if (!ids.length) return <span className={styles.muted}>Unassigned</span>;
  const names = ids.map(nameOf);
  return <span className={styles.avatarGroup} title={names.join(", ")} aria-label={names.join(", ")}>
    <span className={styles.avatarStack} aria-hidden="true">{ids.slice(0, max).map((id) =>
      <span className={styles.personAvatar} key={id} style={{ "--person-hue": hue(id) }}>{initials(nameOf(id)) || "?"}</span>)}
      {ids.length > max && <span className={styles.personAvatar} style={{ "--person-hue": 220 }}>+{ids.length - max}</span>}
    </span>
    {showNames && <span className={styles.avatarNames}>{names.join(", ")}</span>}
  </span>;
}

export function MemberPicker({ name, label = "Assignees", options, defaultValue = [], value, onChange, placeholder = "Select people" }) {
  const [internal, setInternal] = useState(defaultValue);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const search = useRef(null);
  const uid = useId();
  const selected = value ?? internal;
  const set = (ids) => { if (value === undefined) setInternal(ids); onChange?.(ids); };
  useEffect(() => {
    const form = root.current.closest("form");
    const reset = () => { if (value === undefined) setInternal(defaultValue); setQuery(""); setOpen(false); };
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [value, defaultValue]);
  useEffect(() => {
    if (!open) return;
    const outside = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const escape = (event) => { if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); setOpen(false); root.current.querySelector("button")?.focus(); } };
    const node = root.current;
    document.addEventListener("pointerdown", outside);
    node.addEventListener("keydown", escape);
    search.current?.focus();
    return () => { document.removeEventListener("pointerdown", outside); node.removeEventListener("keydown", escape); };
  }, [open]);
  const nameOf = (id) => options.find(([value]) => value === id)?.[1] || "Former team member";
  const shown = options.filter(([, name]) => name.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className={styles.memberPicker} ref={root}>
    <span id={uid} className={styles.fieldLabel}>{label}</span>
    {name && selected.map((id) => <input key={id} type="hidden" name={name} value={id} />)}
    <button className={styles.memberTrigger} type="button" aria-labelledby={uid} aria-expanded={open} aria-controls={uid + "-list"} onClick={() => { setOpen(!open); setQuery(""); }}>
      {selected.length ? <><AvatarStack ids={selected} nameOf={nameOf} /><span>{selected.length} selected</span></> : <span>{placeholder}</span>}
      <span aria-hidden="true">⌄</span>
    </button>
    {open && <div className={styles.memberMenu} id={uid + "-list"}>
      <input ref={search} value={query} type="search" placeholder="Find a teammate" aria-label={"Search " + label.toLowerCase()} onChange={(event) => setQuery(event.target.value)} />
      <div className={styles.memberOptions}>{shown.map(([id, name]) => <label key={id} className={styles.memberOption}>
        <input type="checkbox" aria-label={name} checked={selected.includes(id)} onChange={(event) => set(event.target.checked ? [...selected, id] : selected.filter((item) => item !== id))} />
        <AvatarStack ids={[id]} nameOf={nameOf} /><span>{name}</span>
      </label>)}
      {!shown.length && <p className={styles.muted}>No matching people.</p>}</div>
      {selected.some((id) => !options.some(([option]) => option === id)) && <div className={styles.actions}>{selected.filter((id) => !options.some(([option]) => option === id)).map((id) => <button key={id} type="button" onClick={() => set(selected.filter((item) => item !== id))}>Remove former member</button>)}</div>}
      <div className={styles.row}><button type="button" onClick={() => set([])}>Clear</button><button type="button" className={styles.primary} onClick={() => setOpen(false)}>Done</button></div>
    </div>}
  </div>;
}

export function ProjectDialog({ title, close, children, wide = false }) {
  const dialog = useRef(null);
  const id = useId();
  useEffect(() => { const el = dialog.current; el.showModal(); return () => { if (el.open) el.close(); }; }, []);
  return <dialog ref={dialog} className={styles.projectDialog} data-wide={wide} aria-labelledby={id}
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header><h2 id={id}>{title}</h2><button type="button" aria-label="Close dialog" onClick={close}>×</button></header>
    <div className={styles.projectDialogBody}>{children}</div>
  </dialog>;
}

export function GlobalTaskSearch({ onOpen }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const keyboard = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !document.querySelector("dialog[open]")) {
        event.preventDefault(); setOpen(true);
      }
    };
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, []);
  useEffect(() => {
    if (!open || !query.trim()) { setResults([]); setError(""); setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true); setError(""); setResults([]);
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/admin/operations/?searchTasks=" + encodeURIComponent(query.trim()), { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Search unavailable. Please try again.");
        const rows = await response.json();
        if (!controller.signal.aborted) setResults(rows);
      } catch (err) { if (!controller.signal.aborted) setError(err.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, open]);
  const close = () => { setOpen(false); setQuery(""); };
  return <>
    <button type="button" className={styles.globalSearch} onClick={() => setOpen(true)} aria-label="Search all tasks"><Icon name="Search" /><span>Search tasks</span><kbd>Ctrl K</kbd></button>
    {open && <ProjectDialog title="Search all tasks" close={close}>
      <input type="search" autoFocus placeholder="Search by title or description" aria-label="Search all tasks" value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className={styles.searchResults} aria-live="polite">
        {error && <p role="alert">{error}</p>}
        {loading && <p>Searching…</p>}
        {!loading && !error && !results.length && <p>{query.trim() ? "No matching tasks." : "Type to find tasks across your projects."}</p>}
        {results.map((task) => <button key={task._id} type="button" onClick={() => { close(); onOpen(task.project, task._id); }}>
          <span><strong>{task.name}</strong><small>{task.projectName} · Due {task.deadline || "Not scheduled"}</small></span>
          <span className={styles.status} data-status={task.status}>{task.status}</span>
        </button>)}
      </div>
    </ProjectDialog>}
  </>;
}

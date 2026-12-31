"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./workspace-ui";
import { reactions } from "../operations/reactions.mjs";
import s from "./message-reactions.module.css";

export default function MessageReactions({ message, channel, room, refresh, own }) {
  const { mine, counts = {} } = message.reactions || {};
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const group = useRef(null);
  const toggle = useRef(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event) => { if (!group.current?.contains(event.target)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  async function save(change) {
    if (saving) return;
    setError(""); setSaving(true); setOpen(false);
    try {
      const response = await fetch("/api/admin/operations/", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: message._id, channel, room, ...change }),
      });
      if (!response.ok) throw new Error((await response.json()).message || "Could not update this message.");
      await refresh();
    } catch (failure) { setError(failure.message); }
    finally { setSaving(false); }
  }

  return <div className={s.reactions} ref={group} role="group" aria-label="Message actions"
    onKeyDown={(e) => { if (open && e.key === "Escape") { e.stopPropagation(); setOpen(false); toggle.current?.focus(); } }}>
    <button type="button" ref={toggle} title="Add reaction" aria-label="Add reaction" aria-expanded={open} disabled={saving}
      onClick={() => setOpen(!open)}>
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <path d="M20.8 11A9 9 0 1 1 13 3M8 14q4 5 8 0M9 10v.5M15 10v.5M19 2v6m-3-3h6" />
      </svg>
    </button>
    {reactions.map(([code, label, ...points]) => {
      const count = counts[code] || 0;
      if (!open && !count) return null;
      const title = (mine === code ? "Remove " : "") + label + (count ? " (" + count + ")" : "");
      return <button type="button" key={code} aria-pressed={mine === code} aria-label={title} title={title}
        disabled={saving} onClick={() => save({ action: "reactMessage", reaction: mine === code ? null : code })}>
        <span aria-hidden="true">{String.fromCodePoint(...points)}</span>{count || null}
      </button>;
    })}
    {own && !open && <button type="button" disabled={saving}
      title={message.important ? "Remove highlight" : "Mark as important for everyone in this chat"}
      aria-label={message.important ? "Remove highlight" : "Mark as important"}
      onClick={() => save({ action: "setMessageImportance", important: !message.important })}>
      <Icon name="Flag" />{message.important ? "Remove highlight" : "Mark important"}
    </button>}
    {error && <small role="alert">{error}</small>}
  </div>;
}

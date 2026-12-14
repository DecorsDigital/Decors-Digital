"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./workspace-ui";
import styles from "./workspace.module.css";

const endpoint = "/api/admin/operations/";
const timestamp = new Intl.DateTimeFormat("en-BD", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka",
});

async function load(path, signal) {
  const response = await fetch(endpoint + path, { cache: "no-store", signal });
  const body = await response.json();
  if (!response.ok) throw new Error(body.message || "Could not load this view.");
  return body;
}

function useLiveFeed(path, interval) {
  const [feed, setFeed] = useState({ path: "", rows: [], error: "" });
  const ref = useRef(null);
  const refresh = useCallback(async () => {
    ref.current?.abort();
    const controller = new AbortController();
    ref.current = controller;
    try {
      const rows = await load(path, controller.signal);
      if (!controller.signal.aborted) setFeed({ path, rows, error: "" });
    } catch (error) {
      if (!controller.signal.aborted) setFeed((old) => ({ path, rows: old.path === path ? old.rows : [], error: error.message }));
    }
  }, [path]);
  useEffect(() => {
    refresh();
    const poll = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, interval);
    return () => { clearInterval(poll); ref.current?.abort(); };
  }, [refresh, interval]);
  return { rows: feed.path === path ? feed.rows : [], error: feed.path === path ? feed.error : "",
    loading: feed.path !== path, refresh };
}

export function WorkspaceInbox({ onNavigate }) {
  const { rows, error, loading, refresh } = useLiveFeed("?inbox=1", 20000);
  const [important, setImportant] = useState(false);
  const [writeError, setWriteError] = useState("");
  const [saving, setSaving] = useState(false);
  const details = useRef(null);
  const unread = rows.filter((entry) => !entry.read).length;

  const [sound, setSound] = useState(false);
  const audio = useRef(null);
  const previous = useRef(null);
  useEffect(() => {
    if (!sound) return;
    function unlock() {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audio.current ||= new Audio();
      void audio.current.resume().catch(() => {});
    }
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, [sound]);
  useEffect(() => { setSound(localStorage.getItem("decors-inbox-sound") === "on"); return () => { audio.current?.close(); }; }, []);
  const playSound = useCallback(() => {
    const context = audio.current;
    if (!context || context.state !== "running") return;
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.frequency.value = 660;
    gain.gain.setValueAtTime(0.06, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.22);
    tone.connect(gain).connect(context.destination);
    tone.start();
    tone.stop(context.currentTime + 0.23);
  }, []);
  useEffect(() => {
    if (loading || error) return;
    const fresh = new Set(rows.map((item) => item.id));
    if (sound && previous.current && rows.some((item) => !item.read && !previous.current.has(item.id))) playSound();
    previous.current = fresh;
  }, [rows, loading, error, sound, playSound]);
  async function toggleSound() {
    if (!sound) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audio.current ||= new Audio();
      await audio.current.resume();
      playSound();
    }
    localStorage.setItem("decors-inbox-sound", sound ? "off" : "on");
    setSound(!sound);
  }

  async function mark(target) {
    setSaving(true);
    setWriteError("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "markInboxRead", target }) });
      if (!response.ok) throw new Error("Could not mark notifications as read.");
      await refresh();
    } catch (failure) {
      setWriteError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return <details ref={details} className={styles.inbox} onKeyDown={(event) => {
    if (event.key === "Escape") { details.current.open = false; details.current.querySelector("summary")?.focus(); }
  }} onToggle={(event) => { if (event.currentTarget.open) refresh(); }}>
    <summary aria-label={"Notifications" + (unread ? ", " + unread + " unread" : "")}>
      <Icon name="Notifications" /><span className={styles.toolbarText}>Notifications</span>
      {unread > 0 && <span className={styles.badge}>{unread}</span>}
    </summary>
    <section className={styles.inboxPanel} aria-label="Notification inbox">
      <div className={styles.inboxHeading}><h2>Notifications</h2><button type="button" aria-pressed={sound} onClick={() => void toggleSound().catch(() => setWriteError("Sound could not be enabled."))}>{sound ? "Sound on" : "Sound off"}</button><button disabled={!unread || saving} onClick={() => mark("all")}>Mark all read</button></div>
      <div className={styles.segment}>
        <button aria-pressed={!important} onClick={() => setImportant(false)}>All activity</button>
        <button aria-pressed={important} onClick={() => setImportant(true)}>Important</button>
      </div>
      {(error || writeError) && <p role="alert">{error || writeError}</p>}
      <div className={styles.inboxList}>
        {loading && <p role="status">Loading notifications…</p>}
        {!loading && !rows.some((item) => !important || item.important) && <p>No {important ? "important " : ""}activity yet.</p>}
        {rows.filter((item) => !important || item.important).map((item) => <button key={item.id} className={styles.inboxItem}
          data-unread={!item.read} onClick={() => {
            if (!item.read) void mark(item.id);
            details.current.open = false;
            onNavigate(item);
          }}>
          <span className={styles.inboxGlyph}><Icon name={item.tab} /></span>
          <span><strong>{item.title}</strong><small>{item.detail}</small><time dateTime={item.date}>{timestamp.format(new Date(item.date))}</time></span>
          {!item.read && <span className={styles.unreadDot} aria-label="Unread" />}
        </button>)}
      </div>
    </section>
  </details>;
}

export function Conversation({ channel, room, title, me, submit, busy, compact = false }) {
  const path = "?" + new URLSearchParams({ channel, room });
  const { rows, error, loading, refresh } = useLiveFeed(path, 10000);
  const [body, setBody] = useState("");
  const [file, setFile] = useState(null);
  const history = useRef(null);
  const fileInput = useRef(null);
  const follow = useRef(true);
  const newest = rows[0]?._id;
  useLayoutEffect(() => {
    if (follow.current && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [newest, loading]);

  async function send(event) {
    event.preventDefault();
    if (busy || (!body.trim() && !file)) return;
    if (file?.size > 1048576) { await submit({ fileError: true }); return; }
    let attachment;
    if (file?.size) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 8192) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      }
      attachment = { name: file.name.replace(/[^a-zA-Z0-9 ._()-]/g, "_"), data: btoa(binary) };
    }
    const sent = await submit({ action: "message", body, ...(attachment ? { attachment } : {}),
      ...(channel === "direct" ? { recipient: room } : { channel, room }) });
    if (sent) {
      setBody("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      follow.current = true;
      await refresh();
    }
  }

  return <section className={styles.conversation} data-compact={compact} aria-label={title}>
    <header className={styles.conversationHeader}><Icon name="Messages" /><h2>{title}</h2></header>
    {error && <p className={styles.conversationError} role="alert">{error} <button onClick={refresh}>Retry</button></p>}
    <div ref={history} className={styles.conversationHistory} tabIndex={0} aria-label="Message history"
      onScroll={(event) => { const box = event.currentTarget; follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60; }}>
      {loading && <p role="status">Loading conversation…</p>}
      {!loading && !rows.length && !error && <div className={styles.conversationEmpty}><Icon name="Messages" /><strong>No messages yet</strong><p>{compact ? "Add an update or ask a question about this task." : "Start the conversation with a message or an attachment."}</p></div>}
      {[...rows].reverse().map((message) => <article key={message._id} className={styles.chatMessage} data-own={message.sender === me.id}>
        <span className={styles.avatar} aria-hidden="true">{message.senderName?.slice(0, 1).toUpperCase() || "?"}</span>
        <div><div className={styles.chatMeta}><strong>{message.sender === me.id ? "You" : message.senderName}</strong>
          <time dateTime={message.createdAt}>{timestamp.format(new Date(message.createdAt))}</time></div>
          {message.body && <p>{message.body}</p>}
          {message.attachment && <button onClick={() => submit({ action: "downloadAttachment", id: message._id, filename: message.attachment.name })}>
            <Icon name="Attachment" />{message.attachment.name}</button>}
        </div>
      </article>)}
    </div>
    <form className={styles.composer} onSubmit={send}>
      <textarea aria-label={compact ? "Write a task comment" : "Write a message"} placeholder={compact ? "Write a comment…" : "Write a message…"}
        rows={2} maxLength={4000} value={body} onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.form.requestSubmit(); }} />
      <div className={styles.composerFooter}>
        <input ref={fileInput} type="file" hidden tabIndex={-1} accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv" onChange={(event) => setFile(event.target.files[0] || null)} />
        <button type="button" onClick={() => fileInput.current.click()} title="Attach file, up to 1 MB" aria-label="Attach file"><Icon name="Attachment" /></button>
        {file && <button type="button" className={styles.fileChip} title="Remove attachment" onClick={() => { setFile(null); fileInput.current.value = ""; }}>{file.name} ×</button>}
        <button className={styles.primary} type="submit" disabled={busy || (!body.trim() && !file)}>{compact ? "Comment" : "Send"} <Icon name="Arrow" /></button>
      </div>
    </form>
  </section>;
}

export function TaskWindow({ title, close, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);
  return <dialog className={styles.taskWindow} ref={dialog} aria-labelledby="task-window-title"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className={styles.taskWindowHeader}><h2 id="task-window-title">{title}</h2><button onClick={close} aria-label="Close task">×</button></header>
    {children}
  </dialog>;
}

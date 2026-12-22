"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./workspace-ui";
import { notifyWorkspaceChanged, useLiveRefresh } from "./live-sync";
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

function useLiveFeed(path, interval, onRead) {
  const [feed, setFeed] = useState({ path: "", rows: [], error: "" });
  const ref = useRef(null);
  const refresh = useCallback(async () => {
    ref.current?.abort();
    const controller = new AbortController();
    ref.current = controller;
    try {
      const rows = await load(path, controller.signal);
      if (!controller.signal.aborted) { setFeed({ path, rows, error: "" }); if (onRead) void onRead().catch(() => {}); }
    } catch (error) {
      if (!controller.signal.aborted) setFeed((old) => ({ path, rows: old.path === path ? old.rows : [], error: error.message }));
    }
  }, [path, onRead]);
  useLiveRefresh(refresh, interval);
  useEffect(() => () => ref.current?.abort(), [path]);
  return { rows: feed.path === path ? feed.rows : [], error: feed.path === path ? feed.error : "",
    loading: feed.path !== path, refresh };
}

export function WorkspaceInbox({ onNavigate, activeThread }) {
  const { rows, error, loading, refresh } = useLiveFeed("?inbox=1", 5000);
  const [open, setOpen] = useState(false);
  const [important, setImportant] = useState(false);
  const [writeError, setWriteError] = useState("");
  const [saving, setSaving] = useState(false);
  const [popups, setPopups] = useState([]);
  const root = useRef(null);
  const button = useRef(null);
  const notified = useRef(null);
  const unread = rows.filter((entry) => !entry.read).length;

  useEffect(() => {
    if (!open) return;
    const outside = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const escape = (event) => {
      if (event.key === "Escape") { setOpen(false); button.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const [sound, setSound] = useState(false);
  const audio = useRef(null);
  const unlockAudio = useCallback(async () => {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error("Audio is not supported.");
    if (!audio.current || audio.current.state === "closed") audio.current = new Audio();
    if (audio.current.state !== "running") await audio.current.resume();
    return audio.current;
  }, []);
  const playSound = useCallback(async () => {
    const context = audio.current;
    if (!context || context.state !== "running") return;
    const tone = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    tone.type = "sine";
    tone.frequency.setValueAtTime(660, now);
    tone.frequency.setValueAtTime(880, now + 0.12);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    tone.connect(gain).connect(context.destination);
    tone.start(now);
    tone.stop(now + 0.34);
    tone.onended = () => { tone.disconnect(); gain.disconnect(); };
  }, []);
  useEffect(() => {
    setSound(localStorage.getItem("decors-inbox-sound") === "on");
    return () => {
      const context = audio.current;
      audio.current = null;
      if (context && context.state !== "closed") void context.close().catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!sound) return;
    const unlock = () => void unlockAudio().catch(() => {});
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [sound, unlockAudio]);

  useEffect(() => {
    if (loading || error) return;
    const previous = notified.current;
    const ids = rows.map((item) => item.id);
    // Bootstrap without announcing old unread activity; retain previously
    // observed IDs so polling or mark-as-read never replay the sound.
    const incoming = previous ? rows.filter((item) => !item.read && !previous.has(item.id)) : [];
    notified.current = new Set([...(previous || []), ...ids].slice(-500));
    const freshMessages = incoming.filter((item) => item.tab === "Messages" && item.subject !== activeThread);
    if (freshMessages.length) {
      const now = Date.now();
      setPopups((old) => [...freshMessages.map((item) => ({ ...item, expires: now + 10000 })), ...old].slice(0, 3));
    }
    if (incoming.some((item) => item.tab !== "Messages")) notifyWorkspaceChanged();
    if (sound && incoming.some((item) => item.tab !== "Messages" || item.subject !== activeThread)) void playSound().catch(() => {});
  }, [rows, loading, error, sound, playSound, activeThread]);

  useEffect(() => {
    if (!popups.length) return;
    const timeout = setTimeout(() => setPopups((old) => old.filter((item) => item.expires > Date.now())), Math.max(10, Math.min(...popups.map((item) => item.expires)) - Date.now()));
    return () => clearTimeout(timeout);
  }, [popups]);
  async function toggleSound() {
    setWriteError("");
    if (!sound) {
      await unlockAudio();
      await playSound();
    }
    localStorage.setItem("decors-inbox-sound", sound ? "off" : "on");
    setSound(!sound);
  }

  async function mark(target) {
    if (saving) return;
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
  function openItem(item) {
    if (!item.read) void mark(item.id);
    setPopups((old) => old.filter((popup) => popup.id !== item.id));
    setOpen(false);
    onNavigate(item);
  }

  return <>
    <div ref={root} className={styles.inbox}>
      <button ref={button} type="button" className={styles.inboxTrigger} aria-expanded={open}
        aria-controls={open ? "workspace-notifications" : undefined}
        aria-label={"Notifications" + (unread ? ", " + unread + " unread" : "")}
        onClick={() => { setOpen((wasOpen) => !wasOpen); if (!open) void refresh(); }}>
        <Icon name="Notifications" /><span className={styles.toolbarText}>Notifications</span>
        {unread > 0 && <span className={styles.badge}>{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && <section id="workspace-notifications" className={styles.inboxPanel} aria-label="Notification inbox">
        <div className={styles.inboxHeading}><h2>Notifications</h2><button type="button" aria-pressed={sound} onClick={() => void toggleSound().catch(() => setWriteError("Sound could not be enabled."))}>{sound ? "Sound on" : "Sound off"}</button>
          {sound && <button type="button" onClick={() => void unlockAudio().then(playSound).catch(() => setWriteError("Sound could not be played."))}>Test</button>}
          <button disabled={!unread || saving} onClick={() => mark("all")}>Mark all read</button></div>
        <div className={styles.segment}>
          <button aria-pressed={!important} onClick={() => setImportant(false)}>All activity</button>
          <button aria-pressed={important} onClick={() => setImportant(true)}>Important</button>
        </div>
        {(error || writeError) && <p role="alert">{error || writeError}</p>}
        <div className={styles.inboxList}>
          {loading && <p role="status">Loading notifications…</p>}
          {!loading && !rows.some((item) => !important || item.important) && <p>No {important ? "important " : ""}activity yet.</p>}
          {rows.filter((item) => !important || item.important).map((item) => <button key={item.id} className={styles.inboxItem}
            data-unread={!item.read} onClick={() => openItem(item)}>
            <span className={styles.inboxGlyph}><Icon name={item.tab} /></span>
            <span><strong>{item.title}</strong><small>{item.detail}</small><time dateTime={item.date}>{timestamp.format(new Date(item.date))}</time></span>
            {!item.read && <span className={styles.unreadDot} aria-label="Unread" />}
          </button>)}
        </div>
      </section>}
    </div>
    <aside className={styles.messagePopups} aria-label="New messages" aria-live="polite">
      {popups.map((item) => <div className={styles.messagePopup} key={item.id}>
        <button className={styles.messagePopupMain} onClick={() => openItem(item)}>
          <span className={styles.inboxGlyph}><Icon name="Messages" /></span>
          <span><strong>{item.title}</strong><small>{item.detail}</small><span className={styles.popupAction}>Open conversation</span></span>
        </button>
        <button className={styles.popupClose} aria-label="Dismiss message" onClick={() => setPopups((old) => old.filter((popup) => popup.id !== item.id))}>×</button>
      </div>)}
    </aside>
  </>;
}

export function Conversation({ channel, room, title, me, submit, busy, compact = false, popup = false, onRead }) {
  const path = "?" + new URLSearchParams({ channel, room });
  const { rows, error, loading, refresh } = useLiveFeed(path, 4000, onRead);
  const [body, setBody] = useState("");
  const [file, setFile] = useState(null);
  const history = useRef(null);
  const fileInput = useRef(null);
  const follow = useRef(true);
  const sending = useRef(false);
  const newest = rows[0]?._id;
  useLayoutEffect(() => {
    if (follow.current && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [newest, loading]);

  async function send(event) {
    event.preventDefault();
    if (busy || sending.current || (!body.trim() && !file)) return;
    if (file?.size > 1048576) { await submit({ fileError: true }); return; }
    sending.current = true;
    try {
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
      notifyWorkspaceChanged();
    }
    } finally { sending.current = false; }
  }

  return <section className={styles.conversation} data-compact={compact} data-popup={popup} aria-label={title}>
    {!popup && <header className={styles.conversationHeader}><Icon name="Messages" /><h2>{title}</h2></header>}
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
          {message.attachment && <div className={styles.attachmentCard}>
            <button type="button" className={styles.attachmentPreview} title={"Preview " + message.attachment.name} onClick={() => submit({ action: "downloadAttachment", id: message._id, filename: message.attachment.name, preview: true })}>
              <Icon name="Attachment" /><span>{message.attachment.name}<small>Preview file</small></span><Icon name="Preview" />
            </button>
            <button type="button" title={"Download " + message.attachment.name} aria-label={"Download " + message.attachment.name}
              onClick={() => submit({ action: "downloadAttachment", id: message._id, filename: message.attachment.name })}><Icon name="Download" /></button>
          </div>}
        </div>
      </article>)}
    </div>
    <form className={styles.composer} onSubmit={send}>
      <textarea aria-label={compact ? "Write a task comment" : "Write a message"} placeholder={compact ? "Write a comment…" : "Write a message…"}
        rows={2} maxLength={4000} value={body} onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          if (!event.repeat && !busy && !sending.current && (body.trim() || file)) event.currentTarget.form?.requestSubmit();
        }} />
      <div className={styles.composerFooter}>
        <input ref={fileInput} type="file" hidden tabIndex={-1} accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv" onChange={(event) => setFile(event.target.files[0] || null)} />
        <button type="button" onClick={() => fileInput.current.click()} title="Attach file, up to 1 MB" aria-label="Attach file"><Icon name="Attachment" /></button>
        {file && <button type="button" className={styles.fileChip} title="Remove attachment" onClick={() => { setFile(null); fileInput.current.value = ""; }}>{file.name} ×</button>}
        <button className={styles.primary} type="submit" disabled={busy || (!body.trim() && !file)}>{compact ? "Comment" : "Send"} <Icon name="Arrow" /></button>
      </div>
      <small className={styles.composerHint}>Enter to send · Shift+Enter for a new line</small>
    </form>
  </section>;
}

export function TaskWindow({ title, projectTitle, close, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);
  return <dialog className={styles.taskWindow} ref={dialog} aria-labelledby="task-window-title"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className={styles.taskWindowHeader}>
      <div className={styles.taskWindowHeading}>
        <nav className={styles.breadcrumb} aria-label="Task breadcrumb"><button type="button" className={styles.backButton} onClick={close} aria-label="Back to project"><Icon name="Back" /></button><button type="button" onClick={close}>Projects</button><Icon name="Chevron" /><button type="button" onClick={close} title={projectTitle}>{projectTitle}</button><Icon name="Chevron" /><span aria-current="page">Task details</span></nav>
        <h2 id="task-window-title">{title}</h2>
      </div>
      <button onClick={close} aria-label="Close task">×</button>
    </header>
    {children}
  </dialog>;
}


export function PdfPreview({ document: file, close }) {
  const dialog = useRef(null);
  const [url, setUrl] = useState(null);
  const [plainText, setPlainText] = useState("");
  const mime = file.blob.type.split(";")[0];
  const image = ["image/png", "image/jpeg", "image/webp"].includes(mime);
  const pdf = mime === "application/pdf";
  const isText = mime === "text/plain";
  useEffect(() => {
    let active = true;
    if (isText) file.blob.text().then((value) => { if (active) setPlainText(value); });
    const localUrl = URL.createObjectURL(file.blob);
    setUrl(localUrl);
    const element = dialog.current;
    element.showModal();
    return () => {
      active = false;
      if (element.open) element.close();
      URL.revokeObjectURL(localUrl);
    };
  }, [file, isText]);
  return <dialog ref={dialog} className={styles.pdfPreview} aria-labelledby="pdf-preview-title"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className={styles.pdfPreviewHeader}>
      <div><h2 id="pdf-preview-title">{file.title || "File"} preview</h2><small>{file.filename}</small></div>
      <div className={styles.actions}>
        {url && <>{pdf && <a href={url} target="_blank" rel="noopener noreferrer">Open PDF</a>}<a href={url} download={file.filename}><Icon name="Download" /> Download</a></>}
        <button onClick={close} aria-label="Close preview">×</button>
      </div>
    </header>
    {!url ? <p role="status">Preparing preview…</p> : pdf ?
      <iframe title={(file.title || "File") + " PDF preview"} src={url} /> : image ?
      <div className={styles.imagePreview}><img src={url} alt={file.filename} /></div> : isText ?
      <pre className={styles.textPreview}>{plainText}</pre> : <div className={styles.imagePreview}><p>Preview unavailable. Download this file to view it.</p></div>}
  </dialog>;
}

"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import MessageReactions from "./message-reactions";
import { Icon } from "./workspace-ui";
import { showDesktopAlert, withDeadline } from "./desktop-alerts.mjs";
import LinkedText from "./linked-text";
import staff from "./staff.module.css";
import { tones, preferredTone, playAlert } from "./notification-sound.mjs";
import { desktopPreference, readPreference, writePreference, prepareWorkspacePush, enableWorkspacePush, testWorkspacePush, disableWorkspacePush } from "./push-client.mjs";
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

function useLiveFeed(path, interval, onRead, background = false) {
  const [feed, setFeed] = useState({ path: "", rows: [], error: "" });
  const ref = useRef(null);
  const refresh = useCallback(async () => {
    if (onRead && !document.hasFocus()) return;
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
  useLiveRefresh(refresh, interval, true, background);
  useEffect(() => () => ref.current?.abort(), [path]);
  return { rows: feed.path === path ? feed.rows : [], error: feed.path === path ? feed.error : "",
    loading: feed.path !== path, refresh };
}

export function WorkspaceInbox({ onNavigate, activeThread, userId }) {
  const { rows, error, loading, refresh } = useLiveFeed("?inbox=1", 5000, undefined, true);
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
  const [tone, setTone] = useState(() => preferredTone(userId).id);
  const audio = useRef(null);
  const unlockAudio = useCallback(async () => {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error("Audio is not supported.");
    if (!audio.current || audio.current.state === "closed") audio.current = new Audio();
    if (audio.current.state !== "running") await audio.current.resume();
    return audio.current;
  }, []);
  const playSound = useCallback(async (choice = tone) => {
    const context = audio.current;
    if (!context || context.state === "closed") return;
    if (context.state !== "running") {
      try { await withDeadline(context.resume(), 1200, "Audio needs a browser interaction."); }
      catch { return; }
    }
    if (context.state !== "running") return;
    playAlert(context, preferredTone(userId, choice));
  }, [tone, userId]);
  async function previewTone(choice) {
    setWriteError("");
    try {
      await withDeadline(unlockAudio(), 1500, "Click Test to allow audio.");
      await playSound(choice);
    } catch (error) { setWriteError("Could not play sound. " + error.message); }
  }
  const [desktop, setDesktop] = useState("unsupported");
  const [desktopFeedback, setDesktopFeedback] = useState("");
  const [testingDesktop, setTestingDesktop] = useState(false);
  const [pushStatus, setPushStatus] = useState("off");
  const pushEndpoint = useRef("");
  const pushEnrollment = useRef(null);
  const receivedPushIds = useRef(new Set());
  const testPushReceived = useRef(false);
  const pushWait = useRef(new Map());
  const enrollPush = useCallback(async function enroll() {
    if (pushEnrollment.current) return pushEnrollment.current;
    setPushStatus("connecting");
    const run = enableWorkspacePush(userId).then((value) => {
      pushEndpoint.current = value;
      setPushStatus("connected");
      return value;
    }).catch((error) => {
      pushEndpoint.current = "";
      setPushStatus("fallback");
      setDesktopFeedback("Background push not connected: " + error.message + " Local alerts remain available.");
      return "";
    }).finally(() => { pushEnrollment.current = null; });
    pushEnrollment.current = run;
    return run;
  }, [userId]);
  const registration = useRef(null);
  const desktopEnabled = useRef(false);
  const desktopPending = useRef(new Map());
  const desktopDelivering = useRef(false);
  const announceDesktop = useCallback(async (item, test = false) => {
    if (!("Notification" in window) || !window.isSecureContext) throw new Error("Desktop notifications require a supported browser and a secure connection.");
    // Native notifications intentionally contain no message body or confidential information.
    const title = test ? "Decor's OS notifications" : "Decor's OS";
    const body = test ? "Desktop notifications are working."
      : item.tab !== "Messages" ? "You have a new workspace notification."
      : item.highlighted ? "You have a new important message."
      : item.important ? "You have a new mention."
      : item.subject?.startsWith("direct:") ? "You have a new direct message." : "You have a new message.";
    const options = { body, icon: "/assets/images/logos/decors-os.webp", tag: test ? "decors-notification-test" : "decors:" + item.id, silent: false, data: { id: item.id } };
    const getRegistration = async () => {
      if (!("serviceWorker" in navigator)) throw new Error("Persistent notifications are unsupported.");
      if (!registration.current) registration.current = navigator.serviceWorker.register("/decors-notifications.js?v=2", { scope: "/admin/" });
      const reg = await registration.current;
      return reg.active ? reg : await navigator.serviceWorker.ready;
    };
    try {
      return await showDesktopAlert({ title, options, NotificationClass: window.Notification, getRegistration,
        onClick: () => { window.focus(); window.dispatchEvent(new CustomEvent("decors-notification-click", { detail: item.id })); } });
    } catch (error) {
      registration.current = null;
      throw error;
    }
  }, []);
  async function testDesktopAlert() {
    if (testingDesktop) return;
    setTestingDesktop(true);
    setWriteError("");
    setDesktopFeedback("");
    try {
      const playTest = async () => {
        if (sound) {
          try { await withDeadline(unlockAudio(), 1500, "Audio needs an interaction."); await playSound(); } catch { /* OS can still play its own alert sound. */ }
        }
      };
      testPushReceived.current = false;
      const soundTest = playTest();
      const subscription = pushEndpoint.current || await enrollPush();
      if (subscription) {
        await Promise.all([testWorkspacePush(subscription), soundTest]);
        if (!testPushReceived.current) setDesktopFeedback("Server accepted the push test. Waiting for the desktop banner.");
      } else {
        await Promise.all([announceDesktop({ id: "test" }, true), soundTest]);
        setDesktopFeedback("Local alert sent. Background push is not connected. Check browser permissions and try Enable push.");
      }
    } catch (error) {
      setWriteError("Test alert failed: " + error.message);
      throw error;
    } finally { setTestingDesktop(false); }
  }
  async function toggleDesktop() {
    setWriteError("");
    setDesktopFeedback("");
    if (!("Notification" in window) || !window.isSecureContext) { setDesktop("unsupported"); return; }
    if (desktopEnabled.current) {
      desktopPreference(userId, false); desktopEnabled.current = false; desktopPending.current.clear(); pushWait.current.clear(); setDesktop("off");
      pushEndpoint.current = ""; setPushStatus("off");
      await disableWorkspacePush();
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== "granted") { setDesktop(permission === "denied" ? "blocked" : "off"); return; }
    desktopPreference(userId, true);
    desktopEnabled.current = true; setDesktop("on");
    await testDesktopAlert();
  }
  useEffect(() => {
    const sync = () => {
      if (!("Notification" in window) || !window.isSecureContext) { setDesktop("unsupported"); return; }
      const enabled = Notification.permission === "granted" && desktopPreference(userId);
      desktopEnabled.current = enabled;
      setDesktop(Notification.permission === "denied" ? "blocked" : enabled ? "on" : "off");
      if (enabled) {
        // Sign-out removes the device subscription. Rebind after login or a network
        // interruption without re-prompting for permission or firing a test alert.
        if (!pushEndpoint.current && !pushEnrollment.current && navigator.onLine !== false) void enrollPush();
      } else {
        pushEndpoint.current = "";
        setPushStatus("off");
        const owner = readPreference("decors-push-owner");
        if (owner && (owner !== userId || Notification.permission !== "granted")) void disableWorkspacePush();
      }
    };
    prepareWorkspacePush();
    sync();
    const events = ["focus", "online", "storage"];
    events.forEach((name) => window.addEventListener(name, sync));
    const retry = setInterval(() => { if (desktopEnabled.current && !pushEndpoint.current) sync(); }, 60000);
    return () => { clearInterval(retry); events.forEach((name) => window.removeEventListener(name, sync)); };
  }, [enrollPush, userId]);
  useEffect(() => {
    setTone(preferredTone(userId, readPreference("decors-tone:" + userId)).id);
    setSound(readPreference("decors-inbox-sound:" + userId, readPreference("decors-inbox-sound")) === "on");
    return () => {
      const context = audio.current;
      audio.current = null;
      if (context && context.state !== "closed") void context.close().catch(() => {});
    };
  }, [userId]);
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
    const foreground = document.visibilityState === "visible" && document.hasFocus();
    const relevant = incoming.filter((item) => !foreground || item.tab !== "Messages" || item.subject !== activeThread);
    const freshMessages = relevant.filter((item) => item.tab === "Messages");
    if (freshMessages.length) {
      const now = Date.now();
      setPopups((old) => [...freshMessages.map((item) => ({ ...item, expires: now + 10000 })), ...old].slice(0, 3));
    }
    if (incoming.some((item) => item.tab !== "Messages")) notifyWorkspaceChanged();
    if (sound && relevant.length) void playSound().catch(() => {});
    // Retain failed background notifications for retry on the next inbox poll.
    // Do not record an event as delivered until the browser actually accepts it.
    if (foreground || !desktopEnabled.current) {
      desktopPending.current.clear(); pushWait.current.clear();
    } else {
      for (const item of relevant) {
        if (receivedPushIds.current.has(item.id)) continue;
        desktopPending.current.set(item.id, item);
        // Give server push time to arrive before a polling fallback displays a duplicate.
        if (pushEndpoint.current) pushWait.current.set(item.id, Date.now() + 8000);
      }
      for (const [itemId] of desktopPending.current) {
        if (receivedPushIds.current.has(itemId) || rows.some((item) => item.id === itemId && item.read)) {
          desktopPending.current.delete(itemId); pushWait.current.delete(itemId);
        }
      }
      const pending = desktopPending.current;
      if (pending.size && !desktopDelivering.current) {
        desktopDelivering.current = true;
        const key = "decors-native-notified:" + userId;
        const deliver = async () => {
          let seen = [];
          try { seen = JSON.parse(localStorage.getItem(key) || "[]"); if (!Array.isArray(seen)) seen = []; } catch {}
          for (const item of [...pending.values()].slice(0, 5)) {
            if (!desktopEnabled.current || (document.visibilityState === "visible" && document.hasFocus())) break;
            if (seen.includes(item.id) || receivedPushIds.current.has(item.id)) { pending.delete(item.id); pushWait.current.delete(item.id); continue; }
            if ((pushWait.current.get(item.id) || 0) > Date.now()) continue;
            try {
              await announceDesktop(item);
              pending.delete(item.id); pushWait.current.delete(item.id);
              seen = [...seen, item.id].slice(-250);
              try { localStorage.setItem(key, JSON.stringify(seen)); } catch {}
              setDesktopFeedback((old) => old.startsWith("Desktop delivery failed") ? "" : old);
            } catch (failure) {
              setDesktopFeedback("Desktop delivery failed: " + failure.message + " Retrying while this workspace stays open.");
              break;
            }
          }
        };
        void (async () => {
          try {
            if (navigator.locks) await navigator.locks.request(key, { ifAvailable: true }, (lock) => lock ? deliver() : undefined);
            else await deliver();
          } catch {
            // A cross-tab lock may not be available in some browser contexts.
            await deliver().catch(() => {});
          } finally { desktopDelivering.current = false; }
        })();
      }
    }
  }, [rows, loading, error, sound, playSound, activeThread, announceDesktop, userId]);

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
    writePreference("decors-inbox-sound:" + userId, sound ? "off" : "on");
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

  const openNotificationRef = useRef(null);
  openNotificationRef.current = (id) => {
    const item = rows.find((entry) => entry.id === id);
    if (item) openItem(item);
    else if (id !== "test") { setOpen(true); void refresh(); }
  };
  useEffect(() => {
    const workerClick = (event) => {
      if (event.data?.type === "decors-notification-click") openNotificationRef.current(event.data.id);
      if (event.data?.type === "decors-notification-received" && event.data.id) {
        const notificationId = event.data.id;
        if (event.data.test) {
          testPushReceived.current = true;
          setDesktopFeedback("Server push received by your browser. If the banner is hidden, check your system notification settings.");
          return;
        }
        receivedPushIds.current = new Set([...receivedPushIds.current, notificationId].slice(-500));
        desktopPending.current.delete(notificationId); pushWait.current.delete(notificationId);
        try {
          const key = "decors-native-notified:" + userId;
          const old = JSON.parse(localStorage.getItem(key) || "[]");
          localStorage.setItem(key, JSON.stringify([...new Set([...(Array.isArray(old) ? old : []), notificationId])].slice(-250)));
        } catch {}
        notifyWorkspaceChanged();
      }
    };
    const nativeClick = (event) => openNotificationRef.current(event.detail);
    navigator.serviceWorker?.addEventListener("message", workerClick);
    window.addEventListener("decors-notification-click", nativeClick);
    return () => { navigator.serviceWorker?.removeEventListener("message", workerClick); window.removeEventListener("decors-notification-click", nativeClick); };
  }, [userId]);
  useEffect(() => {
    if (loading) return;
    const url = new URL(window.location.href);
    const id = url.searchParams.get("notification");
    if (id) { url.searchParams.delete("notification"); window.history.replaceState(null, "", url); openNotificationRef.current(id); }
  }, [loading]);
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

          <button disabled={!unread || saving} onClick={() => mark("all")}>Mark all read</button></div>
        <div className={staff.soundPicker}>
          <label>Alert sound<select value={tone} onChange={(event) => {
            const value = event.target.value;
            setTone(value);
            if (!writePreference("decors-tone:" + userId, value)) setDesktopFeedback("Allow site storage to save this sound.");
            void previewTone(value);
          }}>{tones.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <button type="button" onClick={() => void previewTone(tone)}>Preview sound</button>
        </div>
        <div className={styles.desktopControls}>
          <div><Icon name="Desktop" /><span><strong>Desktop alerts</strong><small>{desktop === "blocked" ? "Blocked in browser settings" : desktop === "unsupported" ? "Unavailable in this browser" : desktop === "on" ? (pushStatus === "connected" ? "Background push connected" : pushStatus === "connecting" ? "Connecting background push…" : "Local alerts only") : "Get alerts outside the workspace"}</small></span></div>
          <button type="button" disabled={testingDesktop || desktop === "blocked" || desktop === "unsupported"} aria-pressed={desktop === "on"} onClick={() => void toggleDesktop().catch((failure) => setWriteError("Desktop alert could not be enabled: " + failure.message))}>{desktop === "on" ? "Turn off" : "Enable"}</button>
          {desktop === "on" && pushStatus === "fallback" && <button type="button" onClick={() => void enrollPush()}>Enable push</button>}
          {desktop === "on" && <button type="button" disabled={testingDesktop || pushStatus === "connecting"} onClick={() => void testDesktopAlert().catch(() => {})}>{testingDesktop ? "Testing…" : "Test alert"}</button>}
        </div>
        {desktopFeedback && <p role="status" className={styles.desktopFeedback}>{desktopFeedback}</p>}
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

function renderMentionText(message) {
  const names = [...new Set([...(message.mentions?.all ? ["all"] : []), ...(message.mentions?.recipients || []).map((person) => person.name)])].sort((a, b) => b.length - a.length);
  if (!names.length) return <LinkedText text={message.body} />;
  const escaped = names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp("(^|\\s)(@(?:" + escaped.join("|") + "))(?=$|\\s|[.,!?;:])", "gi");
  const parts = [];
  let last = 0;
  for (const match of message.body.matchAll(pattern)) {
    const start = match.index + match[1].length;
    parts.push(<LinkedText key={"body:" + last} text={message.body.slice(last, start)} />, <mark key={start} className={styles.mentionText}>{match[2]}</mark>);
    last = start + match[2].length;
  }
  parts.push(<LinkedText key={"body:" + last} text={message.body.slice(last)} />);
  return parts;
}

export function Conversation({ channel, room, title, me, submit, busy, compact = false, popup = false, onRead }) {
  const [importantOnly, setImportantOnly] = useState(false);
  const [important, setImportant] = useState(false);
  const path = "?" + new URLSearchParams({ channel, room }) + (importantOnly ? "&important=1" : "");
  const { rows, error, loading, refresh } = useLiveFeed(path, 4000, importantOnly ? undefined : onRead);
  const [body, setBody] = useState("");
  const [file, setFile] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [mentionIds, setMentionIds] = useState([]);
  const [mentionQuery, setMentionQuery] = useState(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const composerInput = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    load("?" + new URLSearchParams({ mentionCandidates: "1", channel, room }), controller.signal)
      .then((people) => { if (!controller.signal.aborted && Array.isArray(people)) setCandidates(people); }).catch(() => {});
    return () => controller.abort();
  }, [channel, room]);
  const options = mentionQuery ? [
    ...(channel === "direct" ? [] : [{ _id: "all", name: "all", description: "Mention everyone in this conversation" }]),
    ...candidates,
  ].filter((person) => person.name.toLowerCase().includes(mentionQuery.query.toLowerCase())).slice(0, 8) : [];
  function updateMention(value, caret) {
    const match = value.slice(0, caret).match(/(?:^|\s)@([^@\n]{0,65})$/);
    setMentionQuery(match ? { start: caret - match[1].length - 1, end: caret, query: match[1] } : null);
    setMentionIndex(0);
  }
  function selectMention(person) {
    if (!mentionQuery) return;
    const inserted = "@" + person.name + " ";
    const next = body.slice(0, mentionQuery.start) + inserted + body.slice(mentionQuery.end);
    const caret = mentionQuery.start + inserted.length;
    setBody(next); setMentionQuery(null);
    if (person._id !== "all") setMentionIds((old) => [...new Set([...old, person._id])]);
    requestAnimationFrame(() => { composerInput.current?.focus(); composerInput.current?.setSelectionRange(caret, caret); });
  }
  function beginMention() {
    const caret = composerInput.current?.selectionStart ?? body.length;
    const insertion = caret > 0 && !/\s/.test(body[caret - 1]) ? " @" : "@";
    const next = body.slice(0, caret) + insertion + body.slice(caret);
    const pos = caret + insertion.length;
    setBody(next); updateMention(next, pos);
    requestAnimationFrame(() => { composerInput.current?.focus(); composerInput.current?.setSelectionRange(pos, pos); });
  }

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
    const sent = await submit({ action: "message", body, mentionIds, important, ...(attachment ? { attachment } : {}),
      ...(channel === "direct" ? { recipient: room } : { channel, room }) });
    // Return to the full thread so ordinary replies are never hidden after sending.
    if (sent) {
      setBody(""); setMentionIds([]); setMentionQuery(null);
      setImportant(false); setImportantOnly(false);
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      follow.current = true;
      if (!importantOnly) await refresh();
      notifyWorkspaceChanged();
    }
    } finally { sending.current = false; }
  }

  return <section className={styles.conversation} data-compact={compact} data-popup={popup} aria-label={title}>
    <header className={styles.conversationHeader}>
      {!popup && <><Icon name="Messages" /><h2>{title}</h2></>}
      {popup && <strong>{importantOnly ? "Important messages" : "All messages"}</strong>}
      <button type="button" className={styles.importanceToggle} aria-pressed={importantOnly}
        aria-label={importantOnly ? "Show all messages" : "Show only important messages"}
        title={importantOnly ? "Show all messages" : "Show only important messages"}
        onClick={() => { follow.current = true; setImportantOnly(!importantOnly); }}>
        <Icon name="Flag" />{importantOnly ? "Show all" : "Important"}
      </button>
    </header>
    {error && <p className={styles.conversationError} role="alert">{error} <button onClick={refresh}>Retry</button></p>}
    <div ref={history} className={styles.conversationHistory} tabIndex={0} aria-label="Message history"
      onScroll={(event) => { const box = event.currentTarget; follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60; }}>
      {loading && <p role="status">Loading conversation…</p>}
      {!loading && !rows.length && !error && <div className={styles.conversationEmpty}>
        <Icon name={importantOnly ? "Flag" : "Messages"} />
        <strong>{importantOnly ? "No important messages yet" : "No messages yet"}</strong>
        <p>{importantOnly ? "Mark your message as important to highlight it for everyone here."
          : compact ? "Add an update or ask a question about this task." : "Start the conversation with a message or an attachment."}</p>
      </div>}
      {[...rows].reverse().map((message) => <article key={message._id} className={styles.chatMessage} data-own={message.sender === me.id} data-important={message.important === true}>
        <span className={styles.avatar} aria-hidden="true">{message.senderName?.slice(0, 1).toUpperCase() || "?"}</span>
        <div><div className={styles.chatMeta}><strong>{message.sender === me.id ? "You" : message.senderName}</strong>
          {message.important === true && <span className={styles.importantLabel}><Icon name="Flag" />Important</span>}
          <time dateTime={message.createdAt}>{timestamp.format(new Date(message.createdAt))}</time></div>
          {message.body && <p>{renderMentionText(message)}</p>}
          {message.attachment && <div className={styles.attachmentCard}>
            <button type="button" className={styles.attachmentPreview} title={"Preview " + message.attachment.name} onClick={() => submit({ action: "downloadAttachment", id: message._id, filename: message.attachment.name, preview: true })}>
              <Icon name="Attachment" /><span>{message.attachment.name}<small>Preview file</small></span><Icon name="Preview" />
            </button>
            <button type="button" title={"Download " + message.attachment.name} aria-label={"Download " + message.attachment.name}
              onClick={() => submit({ action: "downloadAttachment", id: message._id, filename: message.attachment.name })}><Icon name="Download" /></button>
          </div>}
          <MessageReactions message={message} own={message.sender === me.id} channel={channel} room={room} refresh={refresh} />
        </div>
      </article>)}
    </div>
    <form className={styles.composer} data-important={important} onSubmit={send}>
      <div className={styles.mentionComposer}>
      {options.length > 0 && <div className={styles.mentionPicker} role="listbox" aria-label="Mention teammates">{options.map((person, index) => <button key={person._id} type="button" role="option" aria-selected={index === mentionIndex} onPointerDown={(event) => event.preventDefault()} onClick={() => selectMention(person)}><span className={styles.avatar}>{person._id === "all" ? <Icon name="People" /> : person.name.slice(0, 1).toUpperCase()}</span><span><strong>{person._id === "all" ? "@all" : person.name}</strong>{person.description && <small>{person.description}</small>}</span></button>)}</div>}
      <textarea ref={composerInput} aria-label={compact ? "Write a task comment" : "Write a message"} placeholder={compact ? "Write a comment…" : "Write a message…"}
        rows={2} maxLength={4000} value={body} onChange={(event) => { setBody(event.target.value); updateMention(event.target.value, event.target.selectionStart); }} onBlur={() => setMentionQuery(null)}
        onKeyDown={(event) => {
          if (options.length) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setMentionIndex((index) => (index + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length); return; }
            if (event.key === "Escape") { event.preventDefault(); setMentionQuery(null); return; }
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); selectMention(options[mentionIndex] || options[0]); return; }
          }
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          if (!event.repeat && !busy && !sending.current && (body.trim() || file)) event.currentTarget.form?.requestSubmit();
        }} /></div>
      <div className={styles.composerFooter}>
        <input ref={fileInput} type="file" hidden tabIndex={-1} accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv" onChange={(event) => setFile(event.target.files[0] || null)} />
        <button type="button" onClick={beginMention} title="Mention a teammate" aria-label="Mention a teammate"><Icon name="Mention" /></button>
        <button type="button" onClick={() => fileInput.current.click()} title="Attach file, up to 1 MB" aria-label="Attach file"><Icon name="Attachment" /></button>
        <button type="button" className={styles.importanceToggle} aria-pressed={important} disabled={busy}
          aria-label="Mark outgoing message as important" title="Highlight this message for everyone in this conversation"
          onClick={() => setImportant(!important)}><Icon name="Flag" />Important</button>
        {file && <button type="button" className={styles.fileChip} title="Remove attachment" onClick={() => { setFile(null); fileInput.current.value = ""; }}>{file.name} ×</button>}
        <button className={styles.primary} type="submit" disabled={busy || (!body.trim() && !file)}>{compact ? "Comment" : "Send"} <Icon name="Arrow" /></button>
      </div>
      <small className={styles.composerHint}>Enter to send · Shift+Enter for a new line · @ to mention</small>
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

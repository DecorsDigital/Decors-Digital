import { withDeadline } from "./desktop-alerts.mjs";

const endpoint = "/api/admin/operations/";
const workerUrl = "/decors-notifications.js?v=2";
const timeout = 10000;

// A sign-out disconnects the physical subscription, not this account's preference.
// A different user on a shared browser must never inherit another person's opt-in.
export function desktopPreference(userId, value) {
  const key = "decors-desktop-notifications:" + userId;
  try {
    const storage = window.localStorage;
    if (value !== undefined) storage.setItem(key, value ? "on" : "off");
    let current = storage.getItem(key);
    if (!current && storage.getItem("decors-desktop-notifications") === "on") {
      const owner = storage.getItem("decors-push-owner");
      if (owner === userId) {
        current = "on";
        storage.setItem(key, current);
      }
      if (!owner || owner === userId) storage.removeItem("decors-desktop-notifications");
    }
    return current === "on";
  } catch { return Boolean(value); }
}

export function readPreference(key, fallback = "") {
  try { return window.localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
export function writePreference(key, value) {
  try { window.localStorage.setItem(key, value); return true; } catch { return false; }
}
let registrationPromise;
let publicKeyPromise;

const supported = () => typeof window !== "undefined" && window.isSecureContext && "Notification" in window &&
  "serviceWorker" in navigator && "PushManager" in window;

async function fetchJSON(url, options) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Push service request failed.");
  return data;
}
const post = (action, data = {}) => fetchJSON(endpoint, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...data }),
});
const deadline = (promise) => withDeadline(promise, timeout, "The browser push setup timed out.");

async function registration() {
  if (!supported()) throw new Error("Background push is unavailable in this browser.");
  if (!registrationPromise) registrationPromise = deadline((async () => {
    const reg = await navigator.serviceWorker.register(workerUrl, { scope: "/admin/" });
    const expected = new URL(workerUrl, location.origin).href;
    // An old notification-only worker might still be active immediately after
    // deployment. Do not subscribe/test until the push-capable worker activates.
    for (let attempt = 0; attempt < 45; attempt++) {
      if (reg.active?.scriptURL === expected && reg.active.state === "activated") return reg;
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
    throw new Error("The updated notification service worker could not activate.");
  })()).catch((error) => { registrationPromise = null; throw error; });
  return registrationPromise;
}
async function getPublicKey() {
  if (!publicKeyPromise) publicKeyPromise = deadline(fetchJSON(endpoint + "?pushKey=1").then((data) => {
    if (typeof data.publicKey !== "string" || !/^[A-Za-z0-9_-]{87}$/.test(data.publicKey)) throw new Error("Invalid push signing key.");
    return data.publicKey;
  })).catch((error) => { publicKeyPromise = null; throw error; });
  return publicKeyPromise;
}
function keyBytes(key) {
  const padded = key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - key.length % 4) % 4);
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

// Preload service-worker readiness and the public key to preserve the user's
// actual click as the activation for subscription in browsers that require it.
export function prepareWorkspacePush() {
  if (!supported()) return;
  void registration().catch(() => {});
  void getPublicKey().catch(() => {});
}
export async function enableWorkspacePush(userId) {
  if (!supported() || Notification.permission !== "granted") throw new Error("Allow browser notifications before enabling background push.");
  const [reg, key] = await Promise.all([registration(), getPublicKey()]);
  const applicationServerKey = keyBytes(key);
  let subscription = await deadline(reg.pushManager.getSubscription());
  if (subscription?.options?.applicationServerKey) {
    const oldKey = new Uint8Array(subscription.options.applicationServerKey);
    if (oldKey.length !== applicationServerKey.length || !oldKey.every((byte, index) => byte === applicationServerKey[index])) {
      await deadline(subscription.unsubscribe());
      subscription = null;
    }
  }
  if (!subscription) subscription = await deadline(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey }));
  await deadline(post("subscribePush", { subscription: subscription.toJSON() }));
  try { localStorage.setItem("decors-push-owner", userId); } catch {}
  return subscription.endpoint;
}

export async function testWorkspacePush(subscriptionEndpoint) {
  return deadline(post("testPush", { endpoint: subscriptionEndpoint }));
}
export async function disableWorkspacePush() {
  try {
    if (!("serviceWorker" in navigator)) return;
    const reg = await deadline(navigator.serviceWorker.getRegistration("/admin/"));
    const subscription = await reg?.pushManager?.getSubscription();
    if (subscription) {
      try { await withDeadline(post("unsubscribePush", { endpoint: subscription.endpoint }), 3500, "Unsubscribe request timed out."); } catch {}
      await withDeadline(subscription.unsubscribe(), 3500, "Unsubscribe timed out.").catch(() => {});
    }
  } catch {} finally {
    try { localStorage.removeItem("decors-push-owner"); } catch {}
  }
}

import { createHash } from "node:crypto";
import webpush from "web-push";

const CONTACT = "mailto:hr@decorsdigital.com";
const MAX_DEVICES_PER_USER = 12;
const allowedPushHost = (host) => host === "fcm.googleapis.com" ||
  host === "updates.push.services.mozilla.com" || host.endsWith(".push.services.mozilla.com") ||
  host === "web.push.apple.com" || host.endsWith(".push.apple.com") ||
  host.endsWith(".notify.windows.com");

// Subscriptions come from the browser, but never trust a caller-controlled
// endpoint to address arbitrary hosts or an internal/private service.
export function normalizePushSubscription(input) {
  if (!input || typeof input.endpoint !== "string" || input.endpoint.length > 4096) return null;
  let endpoint;
  try { endpoint = new URL(input.endpoint); } catch { return null; }
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.hash || endpoint.port ||
      !allowedPushHost(endpoint.hostname)) return null;
  const p256dh = input.keys?.p256dh, auth = input.keys?.auth;
  if (typeof p256dh !== "string" || typeof auth !== "string" || !/^[A-Za-z0-9_-]{87}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(auth)) return null;
  const publicKey = Buffer.from(p256dh, "base64url");
  if (publicKey.length !== 65 || publicKey[0] !== 4 || Buffer.from(auth, "base64url").length !== 16) return null;
  return { endpoint: endpoint.href, keys: { p256dh, auth } };
}
export const subscriptionId = (endpoint) => createHash("sha256").update(endpoint).digest("hex");

export async function pushKeys(db) {
  const collection = db.collection("ops_push_config");
  const existing = await collection.findOne({ _id: "vapid" });
  if (existing?.publicKey && existing?.privateKey) return existing;
  const generated = webpush.generateVAPIDKeys();
  try {
    await collection.updateOne({ _id: "vapid" }, { $setOnInsert: generated }, { upsert: true });
  } catch (error) { if (error.code !== 11000) throw error; }
  const saved = await collection.findOne({ _id: "vapid" });
  if (!saved?.publicKey || !saved?.privateKey) throw new Error("Push signing keys are unavailable.");
  return saved;
}

export async function subscribeWorkspacePush(actor, subscription) {
  const normalized = normalizePushSubscription(subscription);
  if (!normalized) return false;
  const now = new Date();
  const expiry = new Date(Math.min(actor.sessionExpiry || +now + 86400000, +now + 30 * 86400000));
  if (expiry <= now) return false;
  const collection = actor.db.collection("ops_push_subscriptions");
  const device = subscriptionId(normalized.endpoint);
  // A browser subscription belongs to exactly one current signed-in account.
  await collection.updateOne({ _id: device }, { $set: {
    user: actor.id, subscription: normalized, expiresAt: expiry, updatedAt: now,
  } }, { upsert: true });
  const overflow = await collection.find({ user: actor.id }).sort({ updatedAt: -1, _id: 1 }).skip(MAX_DEVICES_PER_USER).project({ _id: 1 }).toArray();
  if (overflow.length) await collection.deleteMany({ user: actor.id, _id: { $in: overflow.map((item) => item._id) } });
  return true;
}

export async function unsubscribeWorkspacePush(actor, endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 4096) return;
  await actor.db.collection("ops_push_subscriptions").deleteOne({ _id: subscriptionId(endpoint), user: actor.id });
}

export function pushPayload(id, kind = "workspace") {
  if (typeof id !== "string" || id.length > 200 || !/^[A-Za-z0-9:_-]+$/.test(id)) throw new Error("Invalid notification ID.");
  return JSON.stringify({ id, kind: ["direct", "message", "test"].includes(kind) ? kind : "workspace" });
}

// Only the notification ID and broad category leave the server. The inbox
// itself remains authenticated and is the source of all private message data.
export async function deliverWorkspacePush(db, recipients, event, options = {}) {
  const users = [...new Set(recipients.filter((id) => typeof id === "string" && id))];
  if (!users.length) return { accepted: 0, attempted: 0 };
  const collection = db.collection("ops_push_subscriptions");
  const filter = { user: { $in: users }, expiresAt: { $gt: new Date() },
    ...(options.endpoint ? { _id: subscriptionId(options.endpoint) } : {}) };
  const subscriptions = await collection.find(filter).limit(300).toArray();
  if (!subscriptions.length) return { accepted: 0, attempted: 0 };
  const keys = await pushKeys(db);
  const payload = pushPayload(event.id, event.kind);
  const send = options.send || ((subscription, body, config) => webpush.sendNotification(subscription, body, config));
  const config = { vapidDetails: { subject: CONTACT, publicKey: keys.publicKey, privateKey: keys.privateKey },
    TTL: 120, urgency: "high", timeout: 3500 };
  const results = await Promise.all(subscriptions.map(async (row) => {
    const subscription = normalizePushSubscription(row.subscription);
    if (!subscription) return false;
    try { await send(subscription, payload, config); return true; }
    catch (error) {
      if ([404, 410].includes(error.statusCode)) await collection.deleteOne({ _id: row._id, user: row.user }).catch(() => {});
      return false;
    }
  }));
  return { accepted: results.filter(Boolean).length, attempted: results.length };
}

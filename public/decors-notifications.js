// Notification-only service worker: never intercept fetch or cache private data.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let payload = {};
    try { payload = event.data?.json() || {}; } catch {}
    const id = typeof payload.id === "string" && /^[A-Za-z0-9:_-]{1,200}$/.test(payload.id) ? payload.id : "";
    if (!id) return;
    const test = payload.kind === "test";
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const workspace = windows.filter((client) => {
      const url = new URL(client.url);
      return url.origin === self.location.origin && /^\/admin\/?$/.test(url.pathname);
    });
    const foreground = workspace.some((client) => client.focused && client.visibilityState === "visible");
    const tag = test ? "decors-notification-test" : "decors:" + id;
    const existing = await self.registration.getNotifications({ tag });
    if (!existing.length || test) await self.registration.showNotification(test ? "Decor's OS test" : "Decor's OS", {
      body: test ? "Server push notifications are working." : payload.kind === "direct" ? "You have a new direct message." : payload.kind === "message" ? "You have a new message." : "You have a new workspace notification.",
      icon: "/assets/images/logos/decors-os.webp", tag, silent: !test && foreground, data: { id },
    });
    for (const client of workspace) client.postMessage({ type: "decors-notification-received", id, test });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const id = event.notification.data?.id;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const workspace = windows.find((client) => {
      const url = new URL(client.url);
      return url.origin === self.location.origin && /^\/admin\/?$/.test(url.pathname);
    });
    if (workspace) {
      await workspace.focus();
      workspace.postMessage({ type: "decors-notification-click", id });
    } else {
      const url = new URL("/admin/", self.location.origin);
      if (id && id !== "test") url.searchParams.set("notification", id);
      await self.clients.openWindow(url.href);
    }
  })());
});

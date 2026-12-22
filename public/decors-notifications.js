// Notification-only service worker. No fetch interception or private data caching.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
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
      if (id) url.searchParams.set("notification", id);
      await self.clients.openWindow(url.href);
    }
  })());
});

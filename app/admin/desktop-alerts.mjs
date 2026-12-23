// Native desktop alert delivery with a bounded persistent-notification fallback.
export function withDeadline(promise, ms, message) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    Promise.resolve(promise).then(
      (result) => { clearTimeout(timer); resolve(result); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

export async function showDesktopAlert({ title, options, NotificationClass, getRegistration, onClick, timeoutMs = 3500, acknowledgementMs = 900 }) {
  if (NotificationClass?.permission !== "granted") throw new Error("Allow notifications for this website in your browser settings.");
  // Desktop Notification is independent of service-worker registration. Some
  // platforms only support persistent notifications, so keep a bounded fallback.
  try {
    const notice = new NotificationClass(title, options);
    notice.onclick = () => { notice.close(); onClick?.(); };
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, acknowledgementMs);
      notice.onshow = () => { clearTimeout(timer); resolve(); };
      notice.onerror = () => { clearTimeout(timer); reject(new Error("The browser could not display the notification.")); };
    });
    return "native";
  } catch {
    // Notification() can be unavailable even with permission granted.
    const reg = await withDeadline(Promise.resolve().then(getRegistration), timeoutMs, "Notification service worker did not become ready.");
    if (!reg?.showNotification) throw new Error("Desktop notifications are unavailable in this browser.");
    await withDeadline(reg.showNotification(title, options), timeoutMs, "The notification service did not respond.");
    return "service-worker";
  }
}

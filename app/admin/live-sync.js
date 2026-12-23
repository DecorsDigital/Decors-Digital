"use client";

import { useEffect } from "react";

export const LIVE_REFRESH = "decors:workspace-refresh";
export function notifyWorkspaceChanged() {
  window.dispatchEvent(new Event(LIVE_REFRESH));
}

// A short, visibility-aware refresh loop also works with Hostinger's Node proxy.
// Skip overlapping requests, refresh immediately on focus and local mutations,
// and retain the last successful view during transient connection problems.
export function useLiveRefresh(refresh, interval = 5000, enabled = true, background = false) {
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let running = false;
    let queued = false;
    async function tick(force = false) {
      if (!active || (!background && document.visibilityState === "hidden")) return;
      if (running) { queued ||= force; return; }
      running = true;
      try { await refresh(); } catch { /* next tick retries */ }
      finally {
        running = false;
        if (queued && active) { queued = false; void tick(); }
      }
    }
    const refreshNow = () => void tick(true);
    const timer = setInterval(() => void tick(), interval);
    document.addEventListener("visibilitychange", refreshNow);
    window.addEventListener("focus", refreshNow);
    if (background) window.addEventListener("blur", refreshNow);
    window.addEventListener(LIVE_REFRESH, refreshNow);
    void tick();
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshNow);
      window.removeEventListener("focus", refreshNow);
      if (background) window.removeEventListener("blur", refreshNow);
      window.removeEventListener(LIVE_REFRESH, refreshNow);
    };
  }, [refresh, interval, enabled, background]);
}

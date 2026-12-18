/**
 * Keeps the current page when a phone app shell reloads the site behind your back.
 *
 * Some Android app wrappers (installed apps / WebViews) rebuild their screen when the phone
 * rotates, and the rebuilt screen opens the start page ("/") instead of the page you were on.
 * While the site runs as an installed app we note the page every couple of seconds; if the
 * site then opens at "/" moments later, we put you back where you were.
 */
import { useEffect } from "react";
import { isStandalone } from "./push";

const KEY = "otg_last_route";
const WINDOW_MS = 15_000; // a rotation reload lands well inside this
const SKIP = /^\/(login|change-password|staff-privacy)\b/;

const inAppShell = () => {
  try {
    return isStandalone() || /;\s*wv\)|OTGroupApp/.test(navigator.userAgent);
  } catch {
    return false;
  }
};

function save() {
  const path = location.pathname + location.search;
  if (SKIP.test(location.pathname)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ path, t: Date.now() }));
  } catch {
    /* storage full or blocked — nothing to restore later */
  }
}

/** Runs once at startup, before the router reads the address. */
export function restoreRoute() {
  if (typeof window === "undefined" || !inAppShell()) return;
  if (location.pathname !== "/" || location.search) return;
  try {
    const last = JSON.parse(localStorage.getItem(KEY) ?? "null") as { path?: string; t?: number } | null;
    if (!last?.path || last.path === "/" || !last.path.startsWith("/") || SKIP.test(last.path)) return;
    if (!last.t || Date.now() - last.t > WINDOW_MS) return;
    history.replaceState(history.state, "", last.path + location.hash);
  } catch {
    /* bad entry — start at home */
  }
}

/** Notes the current page while the app is on screen. */
export function useRememberRoute(location: string) {
  useEffect(() => {
    if (inAppShell()) save();
  }, [location]);
  useEffect(() => {
    if (!inAppShell()) return;
    const tick = () => document.visibilityState === "visible" && save();
    const id = window.setInterval(tick, 2000);
    const hide = () => save();
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("orientationchange", hide);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("orientationchange", hide);
    };
  }, []);
}

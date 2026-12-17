import { useEffect, useState } from "react";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

function readStoredPreference(): ThemePreference {
  try {
    const val = localStorage.getItem("color-scheme");
    if (val === "light" || val === "dark") return val;
  } catch {
    // ignore storage errors
  }
  return "system";
}

function getSystemTheme(): ResolvedTheme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function syncMeta(pref: ThemePreference): void {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", pref === "system" ? "light dark" : pref);
  }
}

export function useTheme() {
  const [preference, setPreference] = useState<ThemePreference>(() => readStoredPreference());
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => getSystemTheme());

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = () => setSystemTheme(mq.matches ? "dark" : "light");
    mq.addEventListener("change", onSystemChange);

    const onStorage = (e: StorageEvent) => {
      if (e.key === "color-scheme") {
        const next = readStoredPreference();
        setPreference(next);
        syncMeta(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      mq.removeEventListener("change", onSystemChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const resolvedTheme: ResolvedTheme = preference === "system" ? systemTheme : preference;

  const setThemePreference = (next: ThemePreference) => {
    setPreference(next);
    syncMeta(next);
    try {
      if (next === "system") {
        localStorage.removeItem("color-scheme");
      } else {
        localStorage.setItem("color-scheme", next);
      }
    } catch {
      // ignore storage errors
    }
  };

  // Two-state quick toggle per Modern Web Guidance: remove stored override if target matches system
  const toggleTheme = () => {
    const target: ResolvedTheme = resolvedTheme === "dark" ? "light" : "dark";
    if (target === systemTheme) {
      setThemePreference("system");
    } else {
      setThemePreference(target);
    }
  };

  return { preference, resolvedTheme, systemTheme, setThemePreference, toggleTheme };
}

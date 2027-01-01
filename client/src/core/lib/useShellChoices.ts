import { useCallback, useEffect, useState } from "react";
import { useMediaQuery } from "./useMediaQuery.ts";

const THEME_KEY = "orgme.theme";
/** OrgMe once wrote `light` here on its own, so only `dark` was a choice. */
const OLD_THEME_KEY = "orgme-theme";
const COLLAPSED_KEY = "orgme-nav-collapsed";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // A browser may block the storage.
    return null;
  }
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Without storage, the choice holds until the page closes.
  }
}

const rememberedTheme = () =>
  read(THEME_KEY) ?? (read(OLD_THEME_KEY) === "dark" ? "dark" : null);

/** Dark or light: the owner's choice, and without one the setting of the system (ADR-0026 decision 5). */
export function useTheme() {
  const [choice, setChoice] = useState(rememberedTheme);
  const systemIsDark = useMediaQuery("(prefers-color-scheme: dark)");
  const isDark = choice ? choice === "dark" : systemIsDark;

  useEffect(() => {
    document.documentElement.setAttribute(
      "data-theme",
      isDark ? "dark" : "light",
    );
  }, [isDark]);

  const toggle = useCallback(() => {
    const next = isDark ? "light" : "dark";
    remember(THEME_KEY, next);
    setChoice(next);
  }, [isDark]);
  return { isDark, toggle };
}

/** Whether the sidebar shows icons only. */
export function useCollapsedNav() {
  const [collapsed, setCollapsed] = useState(
    () => read(COLLAPSED_KEY) === "true",
  );
  const toggle = useCallback(() => {
    remember(COLLAPSED_KEY, String(!collapsed));
    setCollapsed(!collapsed);
  }, [collapsed]);
  return { collapsed, toggle };
}

import { useEffect, useRef } from "react";
import { Outlet } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AssistantPanel } from "../../ai/components/AssistantPanel.tsx";
import { AssistantPanelProvider } from "../../ai/lib/assistantPanel.tsx";
import { subsystemNavGroups } from "../../subsystems/lib/navGroups.ts";
import { useDailyReminder } from "../../calendar/lib/useDailyReminder.ts";
import { useSubsystems } from "../../subsystems/lib/useSubsystems.ts";
import { api } from "../lib/api.ts";
import { useLanguage } from "../lib/language.ts";
import { useNavDrawer } from "../lib/useNavDrawer.ts";
import { useCollapsedNav } from "../lib/useShellChoices.ts";
import { CaptureBar, type CaptureBarHandle } from "./CaptureBar.tsx";
import { ShellHeader } from "./ShellHeader.tsx";
import { ShellNav } from "./ShellNav.tsx";
import { WriteErrorAlerts } from "./WriteErrorAlerts.tsx";

/** Cmd+K: search. Cmd+J: new entry. Cmd+\: sidebar. Escape: closes the drawer. */
function useShellKeys(actions: {
  search: () => void;
  capture: () => void;
  navigation: () => void;
  /** Null while no drawer is open. */
  closeDrawer: (() => void) | null;
}) {
  useEffect(() => {
    const { search, capture, navigation, closeDrawer } = actions;
    const byKey: Partial<Record<string, () => void>> = {
      k: search,
      j: capture,
      "\\": navigation,
    };
    function onKeyDown(e: KeyboardEvent) {
      const action =
        e.key === "Escape"
          ? closeDrawer
          : e.metaKey || e.ctrlKey
            ? byKey[e.key]
            : null;
      if (!action) return;
      e.preventDefault();
      action();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });
}

function Shell() {
  const language = useLanguage();
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: api.settings.get,
  });
  useDailyReminder();
  const { data: subsystemList } = useSubsystems();
  const navRef = useRef<HTMLElement>(null);
  const drawerButtonRef = useRef<HTMLButtonElement>(null);
  const drawer = useNavDrawer(navRef, drawerButtonRef);
  const nav = useCollapsedNav();
  const searchRef = useRef<HTMLInputElement>(null);
  const captureRef = useRef<CaptureBarHandle>(null);

  useShellKeys({
    search: () => {
      searchRef.current?.focus();
      searchRef.current?.select();
    },
    capture: () => captureRef.current?.focus(),
    navigation: drawer.isPhone ? drawer.toggle : nav.toggle,
    closeDrawer: drawer.open ? drawer.close : null,
  });

  return (
    <div className="shell">
      {drawer.open && (
        <div
          className="shell-scrim"
          aria-hidden="true"
          onClick={drawer.close}
        />
      )}
      <ShellNav
        navRef={navRef}
        drawer={drawer}
        collapsed={nav.collapsed}
        onCollapse={nav.toggle}
        subsystemGroups={subsystemNavGroups(
          subsystemList?.subsystems ?? [],
          language,
        )}
        needsSetup={settings !== undefined && !settings.meName}
      />
      <div className="shell-column">
        <ShellHeader
          drawer={drawer}
          drawerButtonRef={drawerButtonRef}
          searchRef={searchRef}
        />
        <main className="shell-content">
          <Outlet />
        </main>
        <CaptureBar ref={captureRef} />
      </div>
      <AssistantPanel />
      {/* One place for each failed write. */}
      <WriteErrorAlerts />
    </div>
  );
}

/** The frame of OrgMe: the sidebar, the header, the page, the capture bar, and the assistant. */
export function Layout() {
  return (
    <AssistantPanelProvider>
      <Shell />
    </AssistantPanelProvider>
  );
}

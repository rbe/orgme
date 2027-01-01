import type { Ref } from "react";
import { NavLink } from "react-router-dom";
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  ListChecks,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  ScrollText,
  Settings,
  Sun,
  Trash2,
  Users,
} from "lucide-react";
import type { SubsystemNavGroup } from "@rbe/orgme-contract";
import { SignOutLink } from "../../access/SignOutLink.tsx";
import { SubsystemNav } from "../../subsystems/components/SubsystemNav.tsx";
import { trapTabKey } from "../lib/focusTrap.ts";
import { useTexts } from "../lib/language.ts";
import { SHELL_TEXTS, type ShellText } from "../lib/shellTexts.ts";
import type { NavDrawer } from "../lib/useNavDrawer.ts";
import { LanguageButton } from "./LanguageButton.tsx";

const PAGES: readonly { to: string; Icon: typeof Sun; label: ShellText }[] = [
  { to: "/today", Icon: Sun, label: "today" },
  { to: "/todos", Icon: ListChecks, label: "todos" },
  { to: "/notes", Icon: BookOpen, label: "notes" },
  { to: "/calendar", Icon: CalendarDays, label: "calendar" },
  { to: "/timeline", Icon: ScrollText, label: "timeline" },
  { to: "/entities", Icon: Users, label: "entities" },
  { to: "/invoices", Icon: ReceiptText, label: "invoices" },
  { to: "/recycle", Icon: Trash2, label: "recycle" },
  { to: "/settings", Icon: Settings, label: "settings" },
];

const GROUP_ID = "shell-nav-group-orgme";

/** The pages of OrgMe. The heading shows only beside the group of a subsystem (ADR-0026 decision 6). */
function OrgmePages({
  collapsed,
  hasHeading,
}: {
  collapsed: boolean;
  hasHeading: boolean;
}) {
  const t = useTexts(SHELL_TEXTS);
  return (
    <div
      role={hasHeading ? "group" : undefined}
      aria-labelledby={hasHeading ? GROUP_ID : undefined}
      className="ui-navgroup"
    >
      {hasHeading && <h2 id={GROUP_ID}>OrgMe</h2>}
      {PAGES.map(({ to, Icon, label }) => (
        <NavLink
          key={to}
          to={to}
          end={to !== "/settings"}
          title={collapsed ? t(label) : undefined}
          aria-label={t(label)}
          className="ui-nav"
        >
          <Icon size={16} aria-hidden="true" />
          <span className="shell-nav-label">{t(label)}</span>
        </NavLink>
      ))}
    </div>
  );
}

function CollapseButton({
  collapsed,
  onClick,
}: {
  collapsed: boolean;
  onClick: () => void;
}) {
  const t = useTexts(SHELL_TEXTS);
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const name = t(collapsed ? "expand" : "collapse");
  return (
    <button
      type="button"
      className="ui-nav shell-nav-collapse"
      onClick={onClick}
      aria-label={name}
      title={`${name} (Cmd+\\)`}
    >
      <Icon size={16} aria-hidden="true" />
      <span className="shell-nav-label">{t("collapseShort")}</span>
    </button>
  );
}

interface ShellNavProps {
  navRef: Ref<HTMLElement>;
  drawer: NavDrawer;
  collapsed: boolean;
  onCollapse: () => void;
  subsystemGroups: readonly SubsystemNavGroup[];
  needsSetup: boolean;
}

/**
 * The sidebar: a bar beside the page, icons only when collapsed, and on a
 * phone a drawer over the page. A closed drawer is inert, so nothing in it
 * takes the focus.
 */
export function ShellNav({
  navRef,
  drawer,
  collapsed: isCollapsed,
  onCollapse,
  subsystemGroups,
  needsSetup,
}: ShellNavProps) {
  const t = useTexts(SHELL_TEXTS);
  const { isPhone, open } = drawer;
  // The drawer has room for the names.
  const collapsed = isCollapsed && !isPhone;
  return (
    <nav
      id="shell-nav"
      ref={navRef}
      aria-label={t("navigation")}
      className={[
        "design-view shell-nav",
        collapsed && "shell-nav--collapsed",
        open && "shell-nav--open",
      ]
        .filter(Boolean)
        .join(" ")}
      tabIndex={-1}
      inert={isPhone && !open}
      onKeyDown={(e) => {
        if (open) trapTabKey(e, e.currentTarget);
      }}
    >
      <div className="ui-brand shell-brand">
        <span className="shell-brand-mark" aria-hidden="true">
          O
        </span>
        <span className="shell-nav-label">OrgMe</span>
      </div>

      {needsSetup && (
        <NavLink
          to="/settings"
          title={t("setupHint")}
          aria-label={t("setupHint")}
          className="shell-setup"
        >
          <AlertTriangle size={16} aria-hidden="true" />
          <span className="shell-nav-label">{t("setup")}</span>
        </NavLink>
      )}

      <OrgmePages
        collapsed={collapsed}
        hasHeading={subsystemGroups.length > 0}
      />
      <SubsystemNav groups={subsystemGroups} collapsed={collapsed} />

      <div className="ui-sidebar-foot">
        <SignOutLink collapsed={collapsed} />
        {isPhone ? (
          <LanguageButton />
        ) : (
          <CollapseButton collapsed={collapsed} onClick={onCollapse} />
        )}
      </div>
    </nav>
  );
}

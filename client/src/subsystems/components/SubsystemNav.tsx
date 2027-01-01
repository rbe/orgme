import { NavLink } from "react-router-dom";
import { Boxes } from "lucide-react";
import type { SubsystemNavGroup } from "@rbe/orgme-contract";

interface SubsystemNavProps {
  groups: readonly SubsystemNavGroup[];
  /** The rail shows icons only, so each link names its group in `title`. */
  collapsed: boolean;
}

/**
 * The sidebar groups of the listed subsystems, below the OrgMe group
 * (ADR-0026 decision 6). The markup and classes are the ones of the OrgMe
 * bar, so the rail, the drawer, and the focus trap treat them like any link.
 */
export function SubsystemNav({ groups, collapsed }: SubsystemNavProps) {
  return groups.map((group) => {
    const titleId = `${group.id}-title`;
    return (
      <div
        key={group.id}
        role="group"
        aria-labelledby={titleId}
        className="ui-navgroup"
      >
        <h2 id={titleId}>{group.title}</h2>
        {group.items.map((item) => {
          const name = `${group.title}: ${item.label}`;
          return (
            <NavLink
              key={item.id}
              to={item.href}
              // The first page of a package ends with "/". Without `end`, it
              // would show as the active page on each page of the package.
              end={item.href.endsWith("/")}
              title={collapsed ? name : undefined}
              aria-label={name}
              className="ui-nav"
            >
              <Boxes size={16} aria-hidden="true" />
              <span className="shell-nav-label">{item.label}</span>
            </NavLink>
          );
        })}
      </div>
    );
  });
}

import type { ReactNode } from "react";

/** The frame of a view of OrgMe: the ground, the margins, and the plain elements (ADR-0026 decision 9). */
export function DesignView({ children }: { children: ReactNode }) {
  return <div className="design-view design-view--page">{children}</div>;
}

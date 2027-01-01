import { useEffect, useLayoutEffect, useRef } from "react";

/** `inert` does not stop the keyboard listeners of OrgMe on `document`. */
function keepKeysFromApp(event: KeyboardEvent): void {
  event.stopPropagation();
}

/**
 * While the sign-in page covers an open OrgMe, it has the focus, and no
 * shortcut or Escape reaches OrgMe behind it. Then the focus goes back.
 */
export function useCoveredApp(covered: boolean) {
  const page = useRef<HTMLElement>(null);
  const before = useRef<Element | null>(null);

  useLayoutEffect(() => {
    if (covered) {
      before.current = document.activeElement;
      page.current?.focus();
    } else if (before.current instanceof HTMLElement) {
      before.current.focus();
      before.current = null;
    }
  }, [covered]);

  useEffect(() => {
    if (!covered) return;
    window.addEventListener("keydown", keepKeysFromApp, true);
    return () => window.removeEventListener("keydown", keepKeysFromApp, true);
  }, [covered]);

  return page;
}

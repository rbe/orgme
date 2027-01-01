import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useLocation } from "react-router-dom";
import { getFocusable } from "./focusTrap.ts";
import { useMediaQuery } from "./useMediaQuery.ts";

/**
 * The phone breakpoint of `orgme-layout.css`. Below it the sidebar is a drawer
 * over the page. That changes the behaviour (focus, Escape, inert) and not
 * only the look, so the code has to know the width too.
 */
const PHONE = "(max-width: 700px)";

export type NavDrawer = ReturnType<typeof useNavDrawer>;

/** The sidebar as a drawer on a phone. It closes with each change of the page. */
export function useNavDrawer(
  navRef: RefObject<HTMLElement | null>,
  toggleRef: RefObject<HTMLElement | null>,
) {
  const isPhone = useMediaQuery(PHONE);
  const { pathname } = useLocation();
  // The page over which the drawer opened: another page closes it.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const wasOpen = useRef(false);
  const open = isPhone && openedOn === pathname;

  // Neither the way back to that page nor a phone turned twice opens it again.
  if (openedOn !== null && !open) setOpenedOn(null);

  const close = useCallback(() => setOpenedOn(null), []);
  const toggle = useCallback(
    () => setOpenedOn(open ? null : pathname),
    [open, pathname],
  );

  // The focus moves into the open drawer, and back to its button after it closes.
  useEffect(() => {
    if (!isPhone) {
      wasOpen.current = false;
      return;
    }
    if (open) {
      const nav = navRef.current;
      if (nav) (getFocusable(nav)[0] ?? nav).focus();
    } else if (wasOpen.current) {
      toggleRef.current?.focus();
    }
    wasOpen.current = open;
  }, [open, isPhone, navRef, toggleRef]);

  return { isPhone, open, close, toggle };
}

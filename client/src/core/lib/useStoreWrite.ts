import { useEffect, useRef } from "react";
import { reportWriteError } from "./writeErrors.ts";

/**
 * The write of a form without a save button. It rejects, so the form shows the
 * failure. A form that is gone shows nothing, so then the page does.
 */
export function useStoreWrite<T>(write: (value: T) => Promise<unknown>) {
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
    };
  }, []);
  return async (value: T): Promise<void> => {
    try {
      await write(value);
    } catch (error) {
      if (isGone.current) reportWriteError((error as Error).message);
      throw error;
    }
  };
}

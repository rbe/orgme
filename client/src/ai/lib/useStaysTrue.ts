import { useState } from "react";

/**
 * True from the first render in which `now` is true. The AI service can stop
 * answering for a moment. A view that was shown then stays mounted, because
 * unmounting it would end a running answer or drop what the owner typed.
 */
export function useStaysTrue(now: boolean): boolean {
  const [seen, setSeen] = useState(now);
  if (now && !seen) setSeen(true);
  return seen || now;
}

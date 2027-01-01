/**
 * True when a LangGraph run stopped at its `recursionLimit`, i.e. after
 * `maxIterations` tool rounds without a final answer. Not a failure of the AI:
 * the caller answers its own copy and logs nothing. Matched by name, because a
 * bundled copy of LangGraph has its own error class.
 */
export function isGraphRecursionError(err: unknown): boolean {
  return err instanceof Error && err.name === "GraphRecursionError";
}

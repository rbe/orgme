import { useState } from "react";
import { v4 as uuidv4 } from "uuid";
import type { MCPServerConfig } from "../../core/lib/api.ts";

/** One MCP server on the page: what the owner typed, and what is stored. */
export interface McpServerRow {
  id: string;
  draft: MCPServerConfig;
  /** Null for a new server that is not stored yet. */
  stored: MCPServerConfig | null;
}

type IsComplete = (server: MCPServerConfig) => boolean;

/**
 * What goes to the server for a row. A server that lacks a value would fail in
 * every answer of the assistant, so it is stored only when it is complete. Until then
 * the stored version stays, and the owner can still switch it off.
 */
function serverToStore(
  { draft, stored }: McpServerRow,
  isComplete: IsComplete,
): MCPServerConfig | null {
  // Two spaces while typing give an empty argument, which no program wants.
  if (isComplete(draft)) return { ...draft, args: draft.args?.filter(Boolean) };
  return stored && { ...stored, enabled: stored.enabled && draft.enabled };
}

/**
 * The MCP servers of Einstellungen as rows. `edit` changes what the page
 * shows, and `commit` stores it: at once for a switch, and for a text when the
 * owner leaves the field, so that no half-typed key is stored.
 */
export function useMcpServerRows(
  servers: MCPServerConfig[] | undefined,
  isComplete: IsComplete,
  save: (servers: MCPServerConfig[]) => void,
) {
  const [rows, setRows] = useState<McpServerRow[]>([]);
  // From the first change on, the page knows more than the server, which
  // answers with masked keys.
  const [touched, setTouched] = useState(false);
  const [shown, setShown] = useState<MCPServerConfig[]>();

  if (!touched && servers && servers !== shown) {
    setShown(servers);
    setRows(
      servers.map((server, i) => ({
        id: `stored-${i}`,
        draft: server,
        stored: server,
      })),
    );
  }

  function edit(next: McpServerRow[]) {
    setTouched(true);
    setRows(next);
  }

  function commit(next: McpServerRow[] = rows) {
    const after = next.map((row) => ({
      ...row,
      stored: serverToStore(row, isComplete),
    }));
    const listOf = (all: McpServerRow[]) =>
      all.flatMap(({ stored }) => (stored ? [stored] : []));
    const changed =
      JSON.stringify(listOf(after)) !== JSON.stringify(listOf(rows));
    if (next !== rows || changed) edit(after);
    if (changed) save(listOf(after));
  }

  const withDraft = (id: string, draft: MCPServerConfig) =>
    rows.map((row) => (row.id === id ? { ...row, draft } : row));

  return {
    rows,
    edit: (id: string, draft: MCPServerConfig) => edit(withDraft(id, draft)),
    change: (id: string, draft: MCPServerConfig) =>
      commit(withDraft(id, draft)),
    add: (draft: MCPServerConfig) =>
      commit([...rows, { id: uuidv4(), draft, stored: null }]),
    remove: (id: string) => commit(rows.filter((row) => row.id !== id)),
    commitTyped: () => commit(),
  };
}

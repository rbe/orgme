import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { getStore } from "../core/store.ts";
import { isDateKey } from "../../../shared/src/kernel/dateKey.ts";

const MAX_TASK_ROWS = 50;

const dateKeySchema = z
  .string()
  .max(10)
  .refine(isDateKey, "Date as YYYY-MM-DD")
  .describe("Date as YYYY-MM-DD");

/**
 * Journal LangChain tools — passed as `additionalTools` to buildReactAgent.
 * Returns a fresh set of tool instances (each closes over the live store singleton).
 */
export function createJournalTools() {
  const store = getStore();

  const searchEntries = tool(
    async ({ query, type }) => {
      const results = store.searchEntries(query, type);
      return JSON.stringify(
        results.slice(0, 10).map((r) => ({
          id: r.id,
          date: r.date,
          type: r.type,
          status: r.status,
          content: r.content.slice(0, 300),
          snippet: r.snippet,
        })),
      );
    },
    {
      name: "search_entries",
      description:
        "Full-text search across OrgMe notes, tasks, and events. Returns up to 10 results with snippets.",
      schema: z.object({
        query: z.string().describe("Text to search for"),
        type: z
          .enum(["note", "task", "event"])
          .optional()
          .describe("Narrow to a specific entry type"),
      }),
    },
  );

  const getRecentEntries = tool(
    async ({ limit = 10, type, status }) => {
      const results = store.queryEntries({ type, status, limit });
      return JSON.stringify(
        results.map((r) => ({
          id: r.id,
          date: r.date,
          type: r.type,
          status: r.status,
          content: r.content.slice(0, 300),
        })),
      );
    },
    {
      name: "get_recent_entries",
      description:
        "Retrieve the most recent entries, optionally filtered by type or task status.",
      schema: z.object({
        limit: z.number().int().min(1).max(50).optional().default(10),
        type: z.enum(["note", "task", "event"]).optional(),
        status: z.enum(["open", "ongoing", "finished"]).optional(),
      }),
    },
  );

  const listEntities = tool(
    async ({ type, query }) => {
      const results = store.queryEntities({ type, q: query, deleted: 0 });
      return JSON.stringify(
        results.map((r) => ({ id: r.id, type: r.type, name: r.name })),
      );
    },
    {
      name: "list_entities",
      description:
        "List people (@mentions) and topics (#tags) tracked in OrgMe.",
      schema: z.object({
        type: z
          .enum(["person", "topic"])
          .optional()
          .describe("Filter by entity type"),
        query: z.string().optional().describe("Filter by name (partial match)"),
      }),
    },
  );

  const getEntryById = tool(
    async ({ id }) => {
      const entry = store.getEntry(id);
      if (!entry) return JSON.stringify({ error: `Entry ${id} not found` });
      return JSON.stringify({
        id: entry.id,
        date: entry.date,
        type: entry.type,
        status: entry.status,
        priority: entry.priority,
        deadline: entry.deadline,
        repeat: entry.repeat,
        content: entry.content,
      });
    },
    {
      name: "get_entry",
      description:
        "Retrieve the full content and metadata of a specific entry by its ID.",
      schema: z.object({
        id: z.string().describe("Entry UUID"),
      }),
    },
  );

  const listTasks = tool(
    async ({ status, deadlineFrom, deadlineTo }) => {
      const rows = store
        .queryEntries({ type: "task", deleted: 0 })
        .filter((r) => (status ? r.status === status : r.status !== "finished"))
        .filter((r) => {
          if (!deadlineFrom && !deadlineTo) return true;
          if (!r.deadline) return false;
          if (deadlineFrom && r.deadline < deadlineFrom) return false;
          if (deadlineTo && r.deadline > deadlineTo) return false;
          return true;
        });
      return JSON.stringify(
        rows.slice(0, MAX_TASK_ROWS).map((r) => ({
          id: r.id,
          date: r.date,
          status: r.status,
          priority: r.priority,
          deadline: r.deadline,
          repeat: r.repeat,
          content: r.content.slice(0, 300),
        })),
      );
    },
    {
      name: "list_tasks",
      description:
        "List tasks, newest first, at most 50. Without a status, every task that is not finished. Optionally only those with a deadline in a date range. `repeat` is the interval of a repeating task: 1m is every month, 2w every two weeks.",
      schema: z.object({
        status: z.enum(["open", "ongoing", "finished"]).optional(),
        deadlineFrom: dateKeySchema.optional(),
        deadlineTo: dateKeySchema.optional(),
      }),
    },
  );

  return [
    searchEntries,
    getRecentEntries,
    listEntities,
    getEntryById,
    listTasks,
  ];
}

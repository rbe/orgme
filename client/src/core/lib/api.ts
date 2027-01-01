import { storeRequest } from "./storeRequest.ts";

const BASE = "/api";

async function req<T>(
  method: string,
  url: string,
  body?: unknown,
  signal?: AbortSignal,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal,
    ...init,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? res.statusText);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

/** Writes a change of a form that stores each change at once. */
function store<T>(url: string, body: unknown): Promise<T> {
  return req<T>(
    "PUT",
    url,
    body,
    undefined,
    storeRequest(JSON.stringify(body)),
  );
}

/** Build a query string, omitting keys with undefined/null values */
function qs(params?: Record<string, unknown>): string {
  if (!params) return "";
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null),
  ) as Record<string, string>;
  const s = new URLSearchParams(clean).toString();
  return s ? `?${s}` : "";
}

// ── Re-export shared types ────────────────────────────────────────────────────

export type {
  EntityType,
  EntryType,
  Priority,
  Complexity,
  TaskStatus,
  Entity,
  EntityCounts,
  CountedEntity,
  Entry,
  AppSettings,
  CalendarEvent,
  SubsystemList,
  SubsystemSearchHit,
  SubsystemSearchResult,
  SubsystemStatus,
  SubsystemPersonsResult,
  SubsystemSendResult,
  SubsystemTimelineItem,
  SubsystemTimelineResult,
} from "../../../../shared/src/kernel/types.ts";

import type { AiServiceSettings } from "../../ai/lib/aiServiceSettings.ts";
import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";
import type {
  EntityType,
  EntryType,
  Priority,
  Complexity,
  TaskStatus,
  CountedEntity,
  Entity,
  Entry,
  AppSettings,
  CalendarEvent,
  SubsystemList,
  SubsystemPersonsResult,
  SubsystemSearchResult,
  SubsystemSendResult,
  SubsystemTimelineResult,
} from "../../../../shared/src/kernel/types.ts";

// ── AI types ─────────────────────────────────────────────────────────────────

/**
 * A subsystem tool that reaches the internet and waits for the owner's
 * answer in the dialog of the assistant (W-39). Mirrors `ConfirmAction` of
 * `lib/ai-agent-client/types.ts`.
 */
export interface ConfirmAction {
  /** The id for `POST /api/ai/actions/:id/confirm` and `.../cancel`. */
  id: string;
  subsystem: string;
  /** The answer waits for the dialog and goes on with the result of the tool. */
  inAnswer?: boolean;
  /** The name of the tool in the assistant, such as `reelbox_download`. */
  tool: string;
  description: string;
  args: Record<string, unknown>;
  /** The hosts of the web addresses in the arguments. */
  hosts: string[];
}

export interface AgentStreamEvent {
  type:
    | "token"
    | "thinking"
    | "tool_start"
    | "tool_end"
    | "confirm"
    | "confirm_expired"
    | "done"
    | "error";
  action?: ConfirmAction;
  content?: string;
  tool?: string;
  input?: Record<string, unknown>;
  output?: string;
  message?: string;
}

/**
 * One message of a stored agent thread: a question, or one answer with the
 * tool calls of its turn. Tool outputs are cut to 400 characters.
 */
export interface AgentTranscriptMessage {
  role: "user" | "assistant";
  content: string;
  toolCalls?: {
    tool: string;
    input: Record<string, unknown>;
    output?: string;
  }[];
}

/**
 * Open a streaming SSE connection to /api/ai/agent.
 * `messages` is the new turn only — the thread (`threadId`) already holds the
 * conversation on the server, which appends what it receives.
 * `onEvent` is called for every parsed event; the returned function cancels the stream.
 */
export function streamAgent(
  body: {
    messages: { role: "user" | "assistant"; content: string }[];
    threadId?: string;
    systemPrompt?: string;
  },
  onEvent: (event: AgentStreamEvent) => void,
): () => void {
  const controller = new AbortController();

  fetch("/api/ai/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: controller.signal,
  })
    .then(async (res) => {
      if (!res.ok || !res.body) {
        const err = (await res
          .json()
          .catch(() => ({ error: res.statusText }))) as { error?: string };
        onEvent({ type: "error", message: err.error ?? res.statusText });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      // The server ends each run with `done` or `error`. A stream that breaks
      // off without one would leave the chat busy.
      let ended = false;
      const deliver = (event: AgentStreamEvent) => {
        ended ||= event.type === "done" || event.type === "error";
        onEvent(event);
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            deliver(JSON.parse(line.slice(6)) as AgentStreamEvent);
          } catch {
            /* skip malformed */
          }
        }
      }
      if (!ended && !controller.signal.aborted)
        onEvent({
          type: "error",
          message: "Die Antwort ist vor ihrem Ende abgebrochen.",
        });
    })
    .catch((err: unknown) => {
      if ((err as { name?: string }).name !== "AbortError") {
        onEvent({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });

  return () => controller.abort();
}

// ── API ───────────────────────────────────────────────────────────────────────

/** `POST /api/entries` answers the entry and whether the AI set its type. */
export type CreatedEntry = Entry & { detectedByAi: boolean };

/** The answer of `POST /api/entries` when the AI read a request for the assistant: nothing was saved. */
export interface CaptureRequest {
  request: true;
}

export type OpenedEntry = Pick<Entry, "content" | "date" | "time" | "duration">;

export const api = {
  /** The listed subsystems with their state (ADR-0025 decision 9). */
  subsystems: {
    list: () => req<SubsystemList>("GET", "/subsystems"),
    /** The hits of the subsystems whose health says `"search": true` (rule 13 of rbe/orgme-contract). */
    search: (q: string) =>
      req<SubsystemSearchResult>("GET", `/subsystems/search${qs({ q })}`),
    /** The records of the days `from` to `to` of the subsystems whose health says `"timeline": true` (rule 14). */
    timeline: (from: string, to: string) =>
      req<SubsystemTimelineResult>(
        "GET",
        `/subsystems/timeline${qs({ from, to })}`,
      ),
    /** The persons of the subsystems that link to the person `id` of OrgMe (rule 19). */
    persons: (id: string) =>
      req<SubsystemPersonsResult>("GET", `/subsystems/persons${qs({ id })}`),
    /** Hands the records `paths` of `from` to `to` (rules 15 and 16). Only a button of the owner calls it. */
    send: (from: string, to: string, paths: string[]) =>
      req<SubsystemSendResult>("POST", "/subsystems/send", {
        from,
        to,
        paths,
      }),
  },

  settings: {
    get: () => req<AppSettings>("GET", "/settings"),
    update: (data: Partial<Omit<AppSettings, "dataDir">>) =>
      req<AppSettings>("POST", "/settings", data),
  },

  // ── Entities ────────────────────────────────────────────────────────────────
  entities: {
    list: (params?: { type?: EntityType; q?: string; deleted?: "0" | "1" }) =>
      req<Entity[]>("GET", `/entities${qs(params as any)}`),
    get: (id: string) => req<CountedEntity>("GET", `/entities/${id}`),
    create: (name: string, type: EntityType) =>
      req<Entity>("POST", "/entities", { name, type }),
    /** Patch semantics: an omitted field leaves the stored value untouched. */
    update: (id: string, data: { name?: string; type?: EntityType }) =>
      store<Entity>(`/entities/${id}`, data),
    delete: (id: string) => req<{ ok: boolean }>("DELETE", `/entities/${id}`),
    restore: (id: string) =>
      req<{ ok: boolean }>("POST", `/entities/${id}/restore`),
    purge: (id: string) =>
      req<{ ok: boolean }>("POST", `/entities/${id}/purge`),
  },

  // ── Entries ─────────────────────────────────────────────────────────────────
  entries: {
    list: (params?: {
      date?: string;
      deadline?: string;
      /** Not finished, and due on this day or before. */
      dueUntil?: string;
      /** Not finished, and with a follow-up on this day or before. */
      followUpUntil?: string;
      entityId?: string;
      type?: EntryType;
      status?: TaskStatus;
      priority?: Priority;
      complexity?: Complexity;
      deleted?: "0" | "1";
      limit?: number;
      offset?: number;
      /** Limits only the finished tasks: the newest ones stay. */
      finishedLimit?: number;
    }) => req<Entry[]>("GET", `/entries${qs(params as any)}`),

    get: (id: string) => req<Entry>("GET", `/entries/${id}`),

    /** `signal` aborts the request: the capture bar's „Stopp“ (ADR-0007 decision 11). */
    create: (
      data: {
        content: string;
        type?: EntryType;
        date?: string;
        time?: string;
        priority?: Priority;
        complexity?: Complexity;
        deadline?: string;
        follow_up?: string;
        repeat?: string;
        assigneeIds?: string[];
        mentionIds?: string[];
        /** Let the AI pick the type when `type` is left out (ADR-0007 decision 10). */
        classify?: boolean;
      },
      signal?: AbortSignal,
    ) => req<CreatedEntry | CaptureRequest>("POST", "/entries", data, signal),

    update: (
      id: string,
      data: {
        status?: TaskStatus;
        priority?: Priority | "";
        complexity?: Complexity | "";
        deadline?: string;
        follow_up?: string;
        /** `""` ends the repetition. */
        repeat?: string;
        content?: string;
        type?: EntryType;
        date?: string;
        /** `HH:MM` */
        time?: string;
        /** The length of an event, as `90m` or `2d`; `""` clears it. */
        duration?: string;
        /** What the editor opened with. `409` when the entry has changed since. */
        opened?: OpenedEntry;
      },
    ) => req<Entry>("PUT", `/entries/${id}`, data),

    /** One write of an open editor, which says itself when it failed. */
    store: (
      id: string,
      data: Partial<OpenedEntry> & { type?: EntryType; opened: OpenedEntry },
    ) => store<Entry>(`/entries/${id}`, data),

    delete: (id: string) => req<{ ok: boolean }>("DELETE", `/entries/${id}`),
    restore: (id: string) =>
      req<{ ok: boolean }>("POST", `/entries/${id}/restore`),
    purge: (id: string) => req<{ ok: boolean }>("POST", `/entries/${id}/purge`),
  },

  // ── Search ──────────────────────────────────────────────────────────────────
  search: (q: string, type?: EntryType) =>
    req<(Entry & { snippet: string })[]>("GET", `/search${qs({ q, type })}`),

  // ── Calendar ─────────────────────────────────────────────────────────────────
  calendar: (month: string) =>
    req<CalendarEvent[]>("GET", `/calendar?month=${month}`),

  // ── Recycle ──────────────────────────────────────────────────────────────────
  recycle: () =>
    req<{ entries: Entry[]; entities: Entity[] }>("GET", "/recycle"),

  // ── AI ───────────────────────────────────────────────────────────────────────
  ai: {
    /** Whether OrgMe has an AI, and who receives what goes to it. */
    status: () => req<AiState>("GET", "/ai/status"),
    /** Where the other tools of the assistant come from. Null: the list did not load. */
    tools: () => req<{ sources: string[] | null }>("GET", "/ai/tools"),
    /** The settings of the AI service, through the OrgMe server (ADR-0007 decision 9). */
    serviceSettings: () =>
      req<AiServiceSettings>("GET", "/ai/service/settings"),
    saveServiceSettings: (settings: AiServiceSettings) =>
      req<AiServiceSettings>("PUT", "/ai/service/settings", settings),
    serviceModels: (question: {
      place: string;
      provider: string;
      baseUrl: string;
    }) =>
      req<{ models: string[] }>(
        "POST",
        "/ai/service/settings/models",
        question,
      ),
    /** Whether the thread is stored, and its earlier turns for the transcript. */
    checkThread: (threadId: string) =>
      req<{ exists: boolean; messages: AgentTranscriptMessage[] }>(
        "GET",
        `/ai/agent/thread/${encodeURIComponent(threadId)}`,
      ),
    deleteThread: (threadId: string) =>
      req<{ ok: boolean }>(
        "DELETE",
        `/ai/agent/thread/${encodeURIComponent(threadId)}`,
      ),
    /** Runs the tool of a pending action after the owner's „Ausführen“. */
    confirmAction: (id: string) =>
      req<{ ok: boolean; text: string }>(
        "POST",
        `/ai/actions/${encodeURIComponent(id)}/confirm`,
      ),
    /** Drops a pending action; nothing is sent. Answers 204. */
    cancelAction: (id: string) =>
      req<void>("POST", `/ai/actions/${encodeURIComponent(id)}/cancel`),
    // Streaming agent: use streamAgent() directly (not through req)
  },
};

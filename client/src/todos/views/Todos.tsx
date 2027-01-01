import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { Circle, Diamond } from "lucide-react";
import { ChipGroup, EmptyState, ErrorState, PageHead } from "@rbe/orgme-ui";
import {
  api,
  type Complexity,
  type Entry,
  type Priority,
  type TaskStatus,
} from "../../core/lib/api.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useTexts } from "../../core/lib/language.ts";
import { EntryCard } from "../../journal/components/EntryCard.tsx";
import { EntryModal } from "../../journal/components/EntryModal.tsx";
import { todayStr } from "../../../../shared/src/journal/journalDates.ts";
import { LANES, TodoLane } from "../components/TodoLane.tsx";
import { sortTodos } from "../lib/todoOrder.ts";
import { TODO_TEXTS } from "../lib/todoTexts.ts";

/** Each open task is on the board. Only the finished ones have a limit. */
const FINISHED_LIMIT = 500;

function TodoCounts({ tasks }: { tasks: Entry[] }) {
  const t = useTexts(TODO_TEXTS);
  const today = todayStr();
  const open = tasks.filter((task) => task.status !== "finished");
  const overdue = open.filter((task) => task.deadline && task.deadline < today);
  return (
    <>
      {t("openCount", { count: open.length })}
      {overdue.length > 0 && (
        <>
          {" · "}
          <span className="todo-overdue">
            {t("overdueCount", { count: overdue.length })}
          </span>
        </>
      )}
    </>
  );
}

/** The icon is the one that shows this level on a card. */
function LevelFilter({
  icon,
  label,
  value,
  onChange,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useTexts(TODO_TEXTS);
  return (
    <div className="todo-filter">
      {icon}
      <ChipGroup
        label={label}
        allLabel={t("all")}
        options={[
          { value: "high", label: t("high") },
          { value: "medium", label: t("medium") },
          { value: "low", label: t("low") },
        ]}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

function TodoBoard({
  tasks,
  onOpen,
}: {
  tasks: Entry[];
  onOpen: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );
  const moveMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TaskStatus }) =>
      api.entries.update(id, { status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["todos"] });
      qc.invalidateQueries({ queryKey: ["entries"] });
      qc.invalidateQueries({ queryKey: ["calendar"] });
    },
  });
  const dragged = tasks.find((task) => task.id === draggedId);

  function dropTask({ active, over }: DragEndEvent) {
    setDraggedId(null);
    const task = tasks.find(({ id }) => id === active.id);
    if (!over || !task || task.status === over.id) return;
    moveMutation.mutate({ id: task.id, status: over.id as TaskStatus });
  }

  return (
    <DndContext
      sensors={sensors}
      onDragStart={({ active }) => setDraggedId(String(active.id))}
      onDragCancel={() => setDraggedId(null)}
      onDragEnd={dropTask}
    >
      <div className="todo-board">
        {LANES.map((lane) => (
          <TodoLane
            key={lane}
            lane={lane}
            tasks={sortTodos(tasks.filter((task) => task.status === lane))}
            limit={lane === "finished" ? FINISHED_LIMIT : undefined}
            onOpen={onOpen}
            onMove={(id, status) => moveMutation.mutate({ id, status })}
          />
        ))}
      </div>
      <DragOverlay>
        {dragged && (
          <div className="todo-dragged">
            <EntryCard entry={dragged} compact showDate />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

function TodoPage() {
  const t = useTexts(TODO_TEXTS);
  const [priority, setPriority] = useState<Priority | "">("");
  const [complexity, setComplexity] = useState<Complexity | "">("");
  const [openedId, setOpenedId] = useState<string | null>(null);

  const {
    data: tasks,
    isLoading,
    isPlaceholderData,
    refetch,
  } = useQuery({
    queryKey: ["todos", priority, complexity],
    queryFn: () =>
      api.entries.list({
        type: "task",
        priority: priority || undefined,
        complexity: complexity || undefined,
        finishedLimit: FINISHED_LIMIT,
      }),
    placeholderData: (prev) => prev,
    refetchInterval: 30_000,
  });
  const opened = tasks?.find((task) => task.id === openedId);
  // A task that left the list closes its dialog for good. Without this, the
  // dialog would open again when a later list has the task.
  if (openedId && tasks && !isPlaceholderData && !opened) setOpenedId(null);

  // The dialog gives the focus back to the card. A card that left its lane
  // cannot take it, so the page does.
  const page = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (
      wasOpen.current &&
      !openedId &&
      document.activeElement === document.body
    )
      page.current?.focus();
    wasOpen.current = openedId !== null;
  }, [openedId]);

  const waitsForTasks = isLoading || (isPlaceholderData && !tasks?.length);

  return (
    <div ref={page} tabIndex={-1} className="todo-page design-view-fill">
      <PageHead
        title={t("title")}
        sub={tasks && <TodoCounts tasks={tasks} />}
      />
      <div className="todo-filters">
        <LevelFilter
          icon={<Circle size={12} fill="currentColor" aria-hidden="true" />}
          label={t("priority")}
          value={priority}
          onChange={(value) => setPriority(value as Priority | "")}
        />
        <LevelFilter
          icon={<Diamond size={12} fill="currentColor" aria-hidden="true" />}
          label={t("complexity")}
          value={complexity}
          onChange={(value) => setComplexity(value as Complexity | "")}
        />
      </div>

      {waitsForTasks ? (
        <p role="status">{t("loading")}</p>
      ) : !tasks ? (
        <ErrorState retryLabel={t("reload")} onRetry={() => void refetch()}>
          {t("listFailed")}
        </ErrorState>
      ) : tasks.length === 0 ? (
        <EmptyState>
          {t(priority || complexity ? "noHits" : "empty")}
        </EmptyState>
      ) : (
        <TodoBoard tasks={tasks} onOpen={setOpenedId} />
      )}

      {opened && (
        <EntryModal entry={opened} onClose={() => setOpenedId(null)} />
      )}
    </div>
  );
}

/** „Aufgaben“: the tasks in three lanes, one for each status. */
export function Todos() {
  return (
    <DesignView>
      <TodoPage />
    </DesignView>
  );
}

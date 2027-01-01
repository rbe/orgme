import { useId } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import type { Entry, TaskStatus } from "../../core/lib/api.ts";
import { useTexts } from "../../core/lib/language.ts";
import { EntryCard } from "../../journal/components/EntryCard.tsx";
import { TODO_TEXTS } from "../lib/todoTexts.ts";

export const LANES: readonly TaskStatus[] = ["open", "ongoing", "finished"];

function excerpt(content: string): string {
  const cleaned = content.replace(/^[-*]?\s*\[[ xX]?\]\s*/, "").trim();
  return cleaned.length > 40 ? cleaned.slice(0, 40) + "…" : cleaned;
}

/** Moves a task without a drag. A keyboard has only this way. */
function LaneSelect({
  task,
  onMove,
}: {
  task: Entry;
  onMove: (status: TaskStatus) => void;
}) {
  const t = useTexts(TODO_TEXTS);
  return (
    <label className="todo-move">
      <span>{t("lane")}</span>
      <select
        value={task.status}
        onChange={(e) => onMove(e.target.value as TaskStatus)}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={t("changeLane", { task: excerpt(task.content) })}
      >
        {LANES.map((lane) => (
          <option key={lane} value={lane}>
            {t(lane)}
          </option>
        ))}
      </select>
    </label>
  );
}

function DraggableTodo({
  task,
  onOpen,
  onMove,
}: {
  task: Entry;
  onOpen: () => void;
  onMove: (status: TaskStatus) => void;
}) {
  // `attributes` stays out: it makes the card a button that a keyboard reaches
  // and cannot use, because only the pointer sensor is on.
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: task.id });
  return (
    <li
      ref={setNodeRef}
      className={isDragging ? "todo-card todo-card--dragging" : "todo-card"}
      {...listeners}
    >
      <EntryCard entry={task} compact showDate onExpand={onOpen} />
      <LaneSelect task={task} onMove={onMove} />
    </li>
  );
}

export function TodoLane({
  lane,
  tasks,
  limit,
  onOpen,
  onMove,
}: {
  lane: TaskStatus;
  tasks: Entry[];
  /** The most tasks that the server answers for this lane. */
  limit?: number;
  onOpen: (id: string) => void;
  onMove: (id: string, status: TaskStatus) => void;
}) {
  const t = useTexts(TODO_TEXTS);
  const titleId = useId();
  const { setNodeRef, isOver } = useDroppable({ id: lane });
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={titleId}
      className={`todo-lane todo-lane--${lane}${isOver ? " todo-lane--over" : ""}`}
    >
      <header className="todo-lane-head">
        <h2 id={titleId}>{t(lane)}</h2>
        <span className="todo-lane-count">{tasks.length}</span>
      </header>
      {tasks.length === limit && (
        <p className="todo-lane-limit">{t("newestOnly", { count: limit })}</p>
      )}
      {tasks.length === 0 ? (
        <p className="todo-lane-empty">
          {t(isOver ? "dropHere" : "laneEmpty")}
        </p>
      ) : (
        <ul className="todo-lane-cards">
          {tasks.map((task) => (
            <DraggableTodo
              key={task.id}
              task={task}
              onOpen={() => onOpen(task.id)}
              onMove={(status) => onMove(task.id, status)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

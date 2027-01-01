import { useNavigate } from "react-router-dom";
import type { Entity, EntityType } from "../../core/lib/api.ts";

interface Props {
  entity: Pick<Entity, "id" | "name" | "type">;
  prefix?: string;
}

const SIGIL: Record<EntityType, string> = {
  person: "@",
  topic: "#",
};

const TYPE_CLASS: Record<EntityType, string> = {
  person: "ebadge ebadge--person",
  topic: "ebadge ebadge--topic",
};

export function EntityBadge({ entity, prefix }: Props) {
  const navigate = useNavigate();
  const sigil = prefix ?? SIGIL[entity.type] ?? "#";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        navigate(`/entity/${entity.id}`);
      }}
      className={TYPE_CLASS[entity.type] ?? "ebadge ebadge--topic"}
    >
      {sigil}
      {entity.name}
    </button>
  );
}

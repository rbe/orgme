import { Router } from "express";
import { getStore } from "../core/store.ts";
import { getSettings } from "../settings/settings.ts";
import { updateEntityFile, writeEntityFile } from "../journal/markdown.ts";
import { indexEntityFile } from "../journal/indexer.ts";
import type { CountedEntity } from "../../../shared/src/kernel/types.ts";
import { v4 as uuidv4 } from "uuid";
import fs from "fs";
import path from "path";

export const entitiesRouter = Router();

/**
 * The row is gone between the client's last read and this write. Shared by
 * every write path (`PUT` / `DELETE` / `purge` / `restore`): each is a
 * `useMutation`, so the global `MutationCache.onError` renders the body even
 * where the view passes no `onError` of its own. German per ADR-0004 decision 4. Only `GET /api/entities/:id` stays English:
 * `EntityDetail.tsx` reads it through `useQuery` and discards the error.
 */
const ENTITY_GONE =
  "Person oder Thema nicht gefunden — vermutlich zwischenzeitlich gelöscht";

// GET /api/entities?type=person&q=alice&deleted=0
entitiesRouter.get("/", (req, res) => {
  const { type, q, deleted } = req.query as Record<string, string>;
  const rows = getStore().queryEntities({
    type: type || undefined,
    q: q || undefined,
    deleted: deleted === "1" ? 1 : 0,
  });
  res.json(rows);
});

// GET /api/entities/:id
entitiesRouter.get("/:id", (req, res) => {
  const store = getStore();
  const entity = store.getEntity(req.params.id);
  if (!entity) return res.status(404).json({ error: "Not found" });
  const counted: CountedEntity = {
    ...entity,
    counts: store.countEntriesOf(entity.id),
  };
  return res.json(counted);
});

// POST /api/entities
entitiesRouter.post("/", (req, res) => {
  const store = getStore();
  const settings = getSettings();
  const { name, type } = req.body as { name: string; type: string };

  if (!name || !type)
    return res.status(400).json({ error: "Name und Typ sind erforderlich" });

  const exists = store.findEntityByNameType(name, type);
  if (exists)
    return res.status(409).json({
      error: `"${name}" existiert bereits — bitte einen anderen Namen wählen`,
      entity: exists,
    });

  const id = uuidv4();
  const now = new Date().toISOString();
  const filePath = path.join(settings.dataDir, "entities", `${id}.md`);

  writeEntityFile(filePath, {
    id,
    type: type as any,
    name,
    created: now,
  });
  indexEntityFile(filePath);
  store.save();

  return res.status(201).json(store.getEntity(id));
});

// PUT /api/entities/:id
entitiesRouter.put("/:id", (req, res) => {
  const store = getStore();
  const entity = store.getEntity(req.params.id);
  if (!entity) return res.status(404).json({ error: ENTITY_GONE });

  const { name, type } = req.body as { name?: string; type?: string };
  const newName = name ?? entity.name;
  const newType = type ?? entity.type;
  const now = new Date().toISOString();

  // Merged into the file, not regenerated from the index row: the body and
  // any key the app does not model (`aliases:` …) stay (ORGME-MARKDOWN-ROUNDTRIP).
  const written = updateEntityFile(entity.file_path, {
    type: newType as any,
    name: newName,
  });
  if (!written) return res.status(404).json({ error: ENTITY_GONE });
  store.updateEntity(entity.id, {
    name: newName,
    type: newType as any,
    updated_at: now,
  });
  store.save();

  return res.json(store.getEntity(entity.id));
});

// DELETE /api/entities/:id — soft delete
entitiesRouter.delete("/:id", (req, res) => {
  const store = getStore();
  const entity = store.getEntity(req.params.id);
  if (!entity) return res.status(404).json({ error: ENTITY_GONE });

  const now = new Date().toISOString();
  // Only the flag changes; it used to drop the body and every key the app
  // does not model.
  if (!updateEntityFile(entity.file_path, { deleted: true }))
    return res.status(404).json({ error: ENTITY_GONE });
  store.updateEntity(entity.id, { deleted: 1, updated_at: now });
  store.save();
  return res.json({ ok: true });
});

// POST /api/entities/:id/purge — permanent hard delete
entitiesRouter.post("/:id/purge", (req, res) => {
  const store = getStore();
  const entity = store.getEntity(req.params.id);
  if (!entity) return res.status(404).json({ error: ENTITY_GONE });

  if (fs.existsSync(entity.file_path)) fs.unlinkSync(entity.file_path);
  store.purgeEntity(entity.id);
  store.save();
  return res.json({ ok: true });
});

// POST /api/entities/:id/restore
entitiesRouter.post("/:id/restore", (req, res) => {
  const store = getStore();
  const entity = store.getEntity(req.params.id);
  if (!entity) return res.status(404).json({ error: ENTITY_GONE });

  const now = new Date().toISOString();
  if (!updateEntityFile(entity.file_path, { deleted: false }))
    return res.status(404).json({ error: ENTITY_GONE });
  store.updateEntity(entity.id, { deleted: 0, updated_at: now });
  store.save();
  return res.json({ ok: true });
});

import { Router } from "express";
import { getStore } from "../core/store.ts";

export const searchRouter = Router();

searchRouter.get("/", (req, res) => {
  const { q, type } = req.query as { q?: string; type?: string };
  if (!q) return res.json([]);

  const store = getStore();
  const results = store.searchEntries(q, type);
  return res.json(store.withEntities(results));
});

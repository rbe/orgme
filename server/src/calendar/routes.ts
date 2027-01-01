import { Router } from "express";
import { getStore } from "../core/store.ts";
import { isMonthKey } from "../../../shared/src/kernel/dateKey.ts";

export const calendarRouter = Router();

calendarRouter.get("/", (req, res) => {
  const { month } = req.query as { month?: string };
  if (!isMonthKey(month)) {
    return res.status(400).json({ error: "month param required (YYYY-MM)" });
  }

  const store = getStore();
  const rows = store.queryCalendar(month);

  return res.json(store.withEntities(rows));
});

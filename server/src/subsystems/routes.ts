/**
 * `/api/subsystems`: the list of subsystems with their state, the search in
 * the subsystems (rule 13 of rbe/orgme-contract), their timeline (rule 14),
 * the persons that link to a person of OrgMe (rule 19),
 * the hand-over of records between two subsystems (rules 15 and 16), and the
 * forwarding route
 * (ADR-0025 decisions 4 and 9).
 */

import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { MAX_PERSON_ID } from "@rbe/orgme-contract";
import type {
  SubsystemList,
  SubsystemSendRequest,
} from "../../../shared/src/subsystems/subsystemTypes.ts";
import { checkSubsystems } from "./subsystemHealth.ts";
import { forwardToSubsystem } from "./subsystemForward.ts";
import { readSubsystemList } from "./subsystemList.ts";
import { linkedPersonsOfSubsystems } from "./subsystemPersons.ts";
import { searchSubsystems } from "./subsystemSearch.ts";
import { timelineOfSubsystems } from "./subsystemTimeline.ts";
import { MAX_SEND_PATHS, SendRefused, sendRecords } from "./subsystemSend.ts";
import { isDateKey } from "../../../shared/src/kernel/dateKey.ts";

/** The router of `/api/subsystems` for the data root `dataRoot`. */
export function createSubsystemsRouter(dataRoot: string): express.Router {
  const router = express.Router();

  router.get("/", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const list = readSubsystemList(dataRoot);
      const body: SubsystemList = {
        subsystems: await checkSubsystems(dataRoot, list),
      };
      res.json(body);
    } catch (e) {
      next(e);
    }
  });

  router.get(
    "/search",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
        if (q === "") {
          res.status(400).json({ error: "Der Suchtext q fehlt" });
          return;
        }
        const list = readSubsystemList(dataRoot);
        res.json(await searchSubsystems(dataRoot, list, q));
      } catch (e) {
        next(e);
      }
    },
  );

  router.get(
    "/timeline",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const from = typeof req.query.from === "string" ? req.query.from : "";
        const to = typeof req.query.to === "string" ? req.query.to : "";
        if (!isDateKey(from) || !isDateKey(to) || from > to) {
          res.status(400).json({
            error:
              "from und to müssen Tage als JJJJ-MM-TT sein, from nicht nach to",
          });
          return;
        }
        const list = readSubsystemList(dataRoot);
        res.json(await timelineOfSubsystems(dataRoot, list, from, to));
      } catch (e) {
        next(e);
      }
    },
  );

  router.get(
    "/persons",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = typeof req.query.id === "string" ? req.query.id : "";
        if (id === "" || id.length > MAX_PERSON_ID) {
          res.status(400).json({ error: "Die id der Person fehlt" });
          return;
        }
        const list = readSubsystemList(dataRoot);
        res.json(await linkedPersonsOfSubsystems(dataRoot, list, id));
      } catch (e) {
        next(e);
      }
    },
  );

  router.post(
    "/send",
    express.json(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const send = sendRequestOf(req.body);
        if (typeof send === "string") {
          res.status(400).json({ error: send });
          return;
        }
        const list = readSubsystemList(dataRoot);
        res.json(
          await sendRecords(dataRoot, list, send.from, send.to, send.paths),
        );
      } catch (e) {
        if (e instanceof SendRefused) {
          res.status(e.status).json({ error: e.message });
          return;
        }
        next(e);
      }
    },
  );

  router.all(
    "/:name/*",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const name = String(req.params.name);
        const entry = readSubsystemList(dataRoot).find((e) => e.name === name);
        if (!entry) {
          res.status(404).json({
            error: `Das Subsystem ${name} steht nicht in subsystems.json`,
          });
          return;
        }
        const pathAndQuery = req.url.slice(
          `/${encodeURIComponent(name)}`.length,
        );
        await forwardToSubsystem(dataRoot, entry, pathAndQuery, req, res);
      } catch (e) {
        next(e);
      }
    },
  );

  return router;
}

/** The checked body of `POST /api/subsystems/send`, or a German text for `400`. */
export function sendRequestOf(body: unknown): SubsystemSendRequest | string {
  const { from, to, paths } = (body ?? {}) as Record<string, unknown>;
  if (typeof from !== "string" || typeof to !== "string" || from === to)
    return "from und to müssen zwei verschiedene Subsysteme nennen";
  if (
    !Array.isArray(paths) ||
    paths.length === 0 ||
    paths.length > MAX_SEND_PATHS ||
    !paths.every((p) => typeof p === "string" && p !== "")
  )
    return `paths muss 1 bis ${MAX_SEND_PATHS} Pfade nennen`;
  return { from, to, paths: paths as string[] };
}

import path from "node:path";
import { isJsonObject, writeJsonFile } from "../core/dataFile.ts";
import { SELLERS_SETTING } from "../invoices/invoiceSellers.ts";
import { SUBSYSTEM_LIST_FILE } from "../subsystems/subsystemList.ts";
import { prepareDemoFolders, type DemoFolders } from "./demoFolder.ts";
import { DEMO_SELLERS } from "./demoInvoiceSellers.ts";
import { writeDemoJournal } from "./demoJournal.ts";
import { DEMO_ENTITIES } from "./demoWorld.ts";

/** Every subsystem. `make run` leaves out one whose image is not built. */
const SUBSYSTEMS = [
  { name: "dashboard" },
  { name: "ernaehrung" },
  { name: "erechnung" },
  { name: "finance" },
  { name: "odisee26", url: "https://127.0.0.1:8080/odisee" },
  { name: "reelbox" },
  { name: "emailtodisk" },
];

function writeSettings(dataRoot: string): void {
  const { id, name } = DEMO_ENTITIES.alex;
  writeJsonFile(
    path.join(dataRoot, "settings.json"),
    {
      meId: id,
      meName: name,
      [SELLERS_SETTING]: JSON.stringify(DEMO_SELLERS),
    },
    isJsonObject,
  );
  writeJsonFile(
    path.join(dataRoot, SUBSYSTEM_LIST_FILE),
    { subsystems: SUBSYSTEMS },
    isJsonObject,
  );
}

/**
 * Write the invented data of OrgMe around `today` into the demo folder `dir`.
 * No AI provider and no key is set, so nothing leaves the machine.
 */
export function writeDemoData(dir: string, today: string): DemoFolders {
  const folders = prepareDemoFolders(dir);
  writeSettings(folders.dataRoot);
  writeDemoJournal(folders.dataRoot, today);
  return folders;
}

/**
 * The demo folder: the only place where the demo data may be written
 * (ADR-0006, consequences: data for a test never touches the owner's data).
 *
 * The folder carries a marker file. A folder that has files but no marker
 * belongs to somebody else and is refused, so a wrong `DEMO_DIR` cannot
 * delete the data root of the owner. The subsystems read and write
 * the same marker.
 */

import fs from "node:fs";
import path from "node:path";

export const DEMO_MARKER_FILE = ".demo-data";

const MARKER_TEXT =
  "Erfundene Testdaten von `make demo-data`. Der Ordner wird bei jedem Lauf neu geschrieben.\n";

/** The two parts of the demo folder that OrgMe writes. */
export interface DemoFolders {
  /** A complete data root for `make run`. */
  dataRoot: string;
  /** Files to import by hand, by program. */
  toImport: string;
}

export class NotADemoFolderError extends Error {
  constructor(dir: string) {
    super(
      `${dir} ist nicht leer und kein Ordner mit Testdaten (${DEMO_MARKER_FILE} fehlt). Es wurde nichts geändert.`,
    );
    this.name = "NotADemoFolderError";
  }
}

function assertDemoFolder(dir: string): void {
  if (!fs.existsSync(dir) || fs.readdirSync(dir).length === 0) return;
  if (!fs.existsSync(path.join(dir, DEMO_MARKER_FILE)))
    throw new NotADemoFolderError(dir);
}

/** Mark `dir` as the demo folder and empty both of its parts. */
export function prepareDemoFolders(dir: string): DemoFolders {
  assertDemoFolder(dir);
  const folders: DemoFolders = {
    dataRoot: path.join(dir, "orgme"),
    toImport: path.join(dir, "to-import"),
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, DEMO_MARKER_FILE), MARKER_TEXT);
  for (const part of Object.values(folders)) {
    fs.rmSync(part, { recursive: true, force: true });
    fs.mkdirSync(part, { recursive: true });
  }
  return folders;
}

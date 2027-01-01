/**
 * Writes the demo data for `make demo-data`: `tsx demoDataMain.ts <folder>`.
 * A folder that is not a demo folder ends with status 1 and stays unchanged.
 */

import { localDateKey } from "../../../shared/src/kernel/dateKey.ts";
import { writeDemoData } from "./demoData.ts";
import { NotADemoFolderError } from "./demoFolder.ts";

const dir = process.argv[2];
if (!dir) {
  process.stderr.write("demo-data: der Ordner fehlt.\n");
  process.exit(1);
}
try {
  writeDemoData(dir, localDateKey());
} catch (e) {
  if (!(e instanceof NotADemoFolderError)) throw e;
  process.stderr.write(`demo-data: ${e.message}\n`);
  process.exit(1);
}

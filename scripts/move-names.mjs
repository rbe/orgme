/**
 * Moves the stored data of three subsystems to their new names (ADR-0025
 * decision 16). `make move-names` runs it through `scripts/move-names.sh`.
 *
 *     node move-names.mjs [--apply] KIND=FOLDER ...
 *
 * KIND is `data-root` (a data root of OrgMe), `ai-settings` (the settings
 * folder of the AI service), `ai-state` (the folder with one data folder of
 * the AI service for each pod), or `launcher` (the folder with one data folder
 * for each launcher). Without `--apply` it prints the steps and changes nothing.
 *
 * It looks at every step before the first one. If one is not possible, it
 * changes nothing. It renames folders and deletes nothing, and it keeps a copy
 * of each file that it changes. A second run finds nothing to do.
 */
import fs from "node:fs";
import path from "node:path";

const NEW_NAMES = new Map([
  ["dashboard", "bookmarks"],
  ["ernaehrung", "foodie"],
  ["odisee26", "odisee"],
]);

/** The ending of the copy of a file that this program changes. */
const COPY_ENDING = ".before-names";

/** The ending of a file that is not complete yet. Only this program writes it. */
const DRAFT_ENDING = ".names-draft";

/** A step that cannot run. The message has no content of a file, because a file can hold keys. */
class NotPossible extends Error {}

function newName(name) {
  return NEW_NAMES.get(name) ?? name;
}

function exists(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;
}

// ─── Folders ──────────────────────────────────────────────────────────────────

function renameStep(from, to) {
  if (exists(to))
    throw new NotPossible(
      `${to} exists, and ${from} too. Look at both. Keep one under the new name, and give the other one a different name.`,
    );
  return {
    text: `rename ${from} to ${to}`,
    run: () => fs.renameSync(from, to),
  };
}

/** One step for each folder in `folder` that has an old name, with `ending` behind the name. */
function folderSteps(folder, ending = "") {
  return [...NEW_NAMES]
    .map((names) => names.map((name) => path.join(folder, name + ending)))
    .filter(([from]) => exists(from))
    .map(([from, to]) => renameStep(from, to));
}

// ─── Files ────────────────────────────────────────────────────────────────────

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    const reason = error.code ?? "it is not valid JSON";
    throw new NotPossible(`${file} cannot be read: ${reason}.`);
  }
}

/**
 * Lets `fill` write a draft beside the files and then gives it the name `file`.
 * So a stop in the middle leaves no half file, only a draft that the next run replaces.
 */
function writeWhole(file, draft, fill) {
  fs.rmSync(draft, { force: true });
  fill(draft);
  fs.renameSync(draft, file);
}

function isRegularFile(file) {
  return fs.lstatSync(file).isFile();
}

function haveSameBytes(one, other) {
  return fs.readFileSync(one).equals(fs.readFileSync(other));
}

/** The step that changes `file` with `change`, or no step when nothing in it has an old name. */
function fileSteps(file, change) {
  if (!exists(file)) return [];
  if (!isRegularFile(file))
    throw new NotPossible(
      `${file} is a link or a folder. Put the file itself there.`,
    );
  const before = readJson(file);
  const after = change(before, file);
  if (JSON.stringify(after) === JSON.stringify(before)) return [];
  const copy = file + COPY_ENDING;
  const isCopied = exists(copy) && haveSameBytes(copy, file);
  if (exists(copy) && !isCopied)
    throw new NotPossible(
      `${copy} exists, and ${file} still has old names. Give the copy a different name.`,
    );
  return [
    {
      text: `change the names in ${file} and keep the old file as ${copy}`,
      run: () => {
        const draft = file + DRAFT_ENDING;
        const mode = fs.statSync(file).mode & 0o777;
        if (!isCopied)
          writeWhole(copy, draft, () => fs.copyFileSync(file, draft));
        writeWhole(file, draft, () =>
          fs.writeFileSync(draft, `${JSON.stringify(after, null, 2)}\n`, {
            mode,
          }),
        );
      },
    },
  ];
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertEachNameOnce(names, file) {
  if (new Set(names).size !== names.length)
    throw new NotPossible(
      `${file} has an old and a new name of the same subsystem. Delete one of them in the file.`,
    );
}

/** `switches` is an object with one entry for each subsystem name. */
function renameKeys(switches, file) {
  if (!isObject(switches)) return switches;
  const entries = Object.entries(switches).map(([name, value]) => [
    newName(name),
    value,
  ]);
  assertEachNameOnce(
    entries.map(([name]) => name),
    file,
  );
  return Object.fromEntries(entries);
}

function renameListed(content, file) {
  if (!Array.isArray(content?.subsystems)) return content;
  const subsystems = content.subsystems.map((entry) =>
    isObject(entry) ? { ...entry, name: newName(entry.name) } : entry,
  );
  assertEachNameOnce(
    subsystems.map((entry) => entry?.name),
    file,
  );
  return { ...content, subsystems };
}

/** OrgMe stores the tool switches as JSON text in its settings. */
function renameToolSwitches(settings, file) {
  const stored = settings?.aiSubsystemTools;
  if (stored === undefined) return settings;
  if (typeof stored !== "string")
    return { ...settings, aiSubsystemTools: renameKeys(stored, file) };
  let switches;
  try {
    switches = JSON.parse(stored);
  } catch {
    throw new NotPossible(`aiSubsystemTools in ${file} is not valid JSON.`);
  }
  const renamed = JSON.stringify(renameKeys(switches, file));
  return renamed === JSON.stringify(switches)
    ? settings
    : { ...settings, aiSubsystemTools: renamed };
}

function renameCloudSwitches(settings, file) {
  if (!isObject(settings?.cloudApps)) return settings;
  return { ...settings, cloudApps: renameKeys(settings.cloudApps, file) };
}

// ─── Places ───────────────────────────────────────────────────────────────────

function podFolders(folder) {
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(folder, entry.name));
}

/** The steps of each kind of folder. Each one is a function, so that the problems of all are found. */
const PLACES = {
  "data-root": (root) => [
    () => folderSteps(root),
    () => fileSteps(path.join(root, "subsystems.json"), renameListed),
    () => fileSteps(path.join(root, "settings.json"), renameToolSwitches),
  ],
  "ai-settings": (folder) => [
    () => fileSteps(path.join(folder, "settings.json"), renameCloudSwitches),
  ],
  // The client folders come before the folder of the pod that holds them.
  "ai-state": (folder) => [
    ...podFolders(folder).map(
      (pod) => () => folderSteps(path.join(pod, "clients")),
    ),
    () => folderSteps(folder, "-pod"),
  ],
  launcher: (folder) => [() => folderSteps(folder)],
};

function planOf(places) {
  const plan = { steps: [], problems: [] };
  for (const { kind, folder } of places)
    for (const look of PLACES[kind](folder)) {
      try {
        plan.steps.push(...look());
      } catch (error) {
        if (!(error instanceof NotPossible)) throw error;
        plan.problems.push(error.message);
      }
    }
  return plan;
}

function placeOf(argument) {
  const [kind, ...rest] = argument.split("=");
  if (!Object.hasOwn(PLACES, kind) || rest.length === 0)
    throw new Error(`move-names: ${argument} is not KIND=FOLDER`);
  return { kind, folder: rest.join("=") };
}

function runSteps(steps) {
  for (const step of steps) {
    try {
      step.run();
    } catch (error) {
      console.error(
        `move-names: stopped. Could not ${step.text} (${error.code ?? error.message}). The lines above are done. Correct the cause and run the command again.`,
      );
      return 1;
    }
    console.log(`done: ${step.text}`);
  }
  console.log("move-names: the data has the new names.");
  return 0;
}

function main(args) {
  const apply = args.includes("--apply");
  const places = args.filter((arg) => arg !== "--apply").map(placeOf);
  const { steps, problems } = planOf(places);
  for (const { folder } of places) console.log(`looked in ${folder}`);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`problem: ${problem}`);
    console.error("move-names: nothing was changed.");
    return 1;
  }
  if (steps.length === 0) {
    console.log("move-names: nothing to do. No data has an old name.");
    return 0;
  }
  if (apply) return runSteps(steps);
  for (const step of steps) console.log(`would ${step.text}`);
  console.log(
    "move-names: nothing was changed. Make a backup, then run make move-names APPLY=1.",
  );
  return 0;
}

process.exitCode = main(process.argv.slice(2));

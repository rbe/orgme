// id: ADR-0006
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";

/**
 * `POST /api/settings` and the @me entity file (ORGME-MARKDOWN-ROUNDTRIP).
 *
 * The client sends `meName` with every settings save, and the route used to
 * regenerate `entities/{meId}.md` each time: the owner's notes and colour were
 * gone and `created` was reset by any save — changing the AI model included.
 */
async function startSettingsServer(root: string) {
  vi.resetModules();
  fs.mkdirSync(path.join(root, "entities"), { recursive: true });
  const { initStore } = await import("../core/store.ts");
  initStore(root);
  const { settingsRouter } = await import("./routes.ts");

  const app = express();
  app.use(express.json());
  app.use("/api/settings", settingsRouter);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe("settings saves and the @me entity file", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-settings-"));
    ({ server, baseUrl } = await startSettingsServer(tmpDir));
  });

  afterEach(() => {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const save = async (body: Record<string, unknown>) =>
    (await fetch(`${baseUrl}/api/settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).then((r) => r.json())) as { meId: string; meName: string };

  it("creates the file on the first save, then never regenerates it", async () => {
    const { readEntityFile } = await import("../journal/markdown.ts");
    const { meId } = await save({ meName: "Alex" });
    const file = path.join(tmpDir, "entities", `${meId}.md`);
    const { created } = readEntityFile(file);
    expect(created).toBeTruthy();

    // The owner adds notes and a colour in an editor.
    const edited = `---\nid: ${meId}\ntype: person\nname: Alex\ncreated: '${created}'\ncolor: '#336699'\n---\n# Alex\n\nEigene Notizen.\n`;
    fs.writeFileSync(file, edited);

    // An unrelated save — the client always sends meName along.
    await save({ meName: "Alex", aiThinking: true });
    expect(fs.readFileSync(file, "utf8")).toBe(edited);

    // A rename changes the name and the generated heading line, nothing else.
    await save({ meName: "Alex B." });
    const e = readEntityFile(file);
    expect(e.name).toBe("Alex B.");
    expect(e).toMatchObject({ color: "#336699" });
    expect(e.body).toBe("# Alex B.\n\nEigene Notizen.");
    expect(e.created).toBe(created);
  });
});

// ── The stored API key (ORGME-AI-KEY-SCOPE) ──────────────────────────────────
//
// The key never leaves the server, so the settings view could not tell
// whether one was stored, and a blank field means "keep it": there was no
// way to remove a key at all.

describe("the stored API key", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-settings-key-"));
    ({ server, baseUrl } = await startSettingsServer(tmpDir));
  });

  afterEach(() => {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const save = (body: Record<string, unknown>) =>
    fetch(`${baseUrl}/api/settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).then((r) => r.json() as Promise<Record<string, unknown>>);

  it("takes and shows no provider, model, address, or key of an AI", async () => {
    const answer = await save({
      aiProvider: "anthropic",
      aiModel: "claude-x",
      aiBaseUrl: "http://localhost:1",
      aiApiKey: "invented-key",
      aiCompatApiKey: "invented-key",
    });
    const read = await fetch(`${baseUrl}/api/settings`).then((r) => r.json());
    const { getStore } = await import("../core/store.ts");
    for (const name of [
      "aiProvider",
      "aiModel",
      "aiBaseUrl",
      "aiApiKey",
      "aiCompatApiKey",
    ]) {
      expect(answer).not.toHaveProperty(name);
      expect(read).not.toHaveProperty(name);
      expect(getStore().getSetting(name)).toBeUndefined();
    }
  });
});

// id: ADR-2027-01-01-rs6
// id: ADR-0025
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { ICLOUD, icloudFetch } from "./icloudFetch.ts";

const login = { appleId: "test@example.org", password: "abcd" };
const servers: http.Server[] = [];

async function startServer(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return `127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

describe("the hosts of iCloud", () => {
  it.each([
    "https://caldav.icloud.com/",
    "https://p42-caldav.icloud.com/123/",
    "https://icloud.com/",
  ])("takes %s", (url) => {
    expect(ICLOUD.allows(new URL(url))).toBe(true);
  });

  it.each([
    "http://caldav.icloud.com/",
    "https://caldav.icloud.com:8443/",
    "https://icloud.com.example.org/",
    "https://evil-icloud.com/",
    "https://example.org/icloud.com",
  ])("refuses %s", (url) => {
    expect(ICLOUD.allows(new URL(url))).toBe(false);
  });
});

describe("a large answer", () => {
  it("ends at the limit, also without a length in its head", async () => {
    const own = await startServer((_req, res) => {
      res.write("x".repeat(600));
      res.end("x".repeat(600));
    });
    const server = { url: `http://${own}/`, allows: () => true };
    await expect(icloudFetch(login, server, 1000)(server.url)).rejects.toThrow(
      "zu groß",
    );
  });
});

describe("a redirect", () => {
  it("never takes the password to another host", async () => {
    const seen: string[] = [];
    const foreign = await startServer((req, res) => {
      seen.push(req.headers.authorization ?? "");
      res.end();
    });
    const own = await startServer((_req, res) => {
      res.writeHead(302, { location: `http://${foreign}/` }).end();
    });
    const server = {
      url: `http://${own}/`,
      allows: (url: URL) => url.host === own,
    };
    await expect(icloudFetch(login, server)(server.url)).rejects.toThrow(
      "fremde Adresse",
    );
    expect(seen).toEqual([]);
  });

  it("goes on with the same request within iCloud", async () => {
    const seen: string[] = [];
    const own = await startServer((req, res) => {
      seen.push(`${req.method} ${req.url}`);
      if (req.url === "/") res.writeHead(301, { location: "/neu" });
      res.end();
    });
    const server = { url: `http://${own}/`, allows: () => true };
    await icloudFetch(login, server)(server.url, { method: "PROPFIND" });
    expect(seen).toEqual(["PROPFIND /", "PROPFIND /neu"]);
  });
});

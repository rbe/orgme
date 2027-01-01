// id: ADR-0025
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  isSubsystemListFile,
  loopbackAddress,
  subsystemBase,
  subsystemListProblem,
  readSubsystemList,
} from "./subsystemList.ts";
import { readSubsystemToken } from "./subsystemToken.ts";

describe("subsystems.json and the token file", () => {
  let dataRoot: string;

  beforeEach(() => {
    dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-subsystem-list-"));
  });

  afterEach(() => {
    fs.rmSync(dataRoot, { recursive: true, force: true });
  });

  it("gives a listed subsystem without url the fixed port of the contract on 127.0.0.1", () => {
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify({
        subsystems: [{ name: "dashboard" }, { name: "emailtodisk" }],
      }),
    );
    expect(readSubsystemList(dataRoot)).toEqual([
      { name: "dashboard", origin: "https://127.0.0.1:4173" },
      { name: "emailtodisk", origin: "https://127.0.0.1:8447" },
    ]);
  });

  it("refuses a name that is listed twice", () => {
    expect(
      isSubsystemListFile({
        subsystems: [{ name: "reelbox" }, { name: "reelbox" }],
      }),
    ).toBe(false);
  });

  it("accepts only an https address on a loopback host without user, query, or dot segment", () => {
    expect(loopbackAddress("https://localhost:8080")).toEqual({
      origin: "https://localhost:8080",
      path: "",
    });
    expect(loopbackAddress("https://[::1]:8080/")).toEqual({
      origin: "https://[::1]:8080",
      path: "",
    });
    expect(loopbackAddress("https://127.0.0.1:8080/odisee/")).toEqual({
      origin: "https://127.0.0.1:8080",
      path: "/odisee",
    });
    expect(loopbackAddress("http://127.0.0.1:8080")).toBeNull();
    expect(loopbackAddress("https://10.0.0.2:8080")).toBeNull();
    expect(loopbackAddress("https://127.0.0.1:8080/a?x=1")).toBeNull();
    expect(loopbackAddress("https://127.0.0.1:8080/a#x")).toBeNull();
    expect(loopbackAddress("https://127.0.0.1:8080/a%2Fb")).toBeNull();
    expect(loopbackAddress("https://user:pw@127.0.0.1:8080")).toBeNull();
    expect(loopbackAddress("not a url")).toBeNull();
  });

  it("keeps the path of a url, so odisee26 answers below /odisee", () => {
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify({
        subsystems: [
          { name: "odisee26", url: "https://127.0.0.1:8080/odisee" },
        ],
      }),
    );
    const [entry] = readSubsystemList(dataRoot);
    expect(entry).toEqual({
      name: "odisee26",
      origin: "https://127.0.0.1:8080",
      path: "/odisee",
    });
    expect(subsystemBase(entry)).toBe("https://127.0.0.1:8080/odisee");
  });

  it("names the entry and the reason when a url is not https on a loopback host", () => {
    const file = path.join(dataRoot, "subsystems.json");
    fs.writeFileSync(
      file,
      JSON.stringify({
        subsystems: [
          { name: "dashboard" },
          { name: "odisee26", url: "http://localhost:8080/odisee" },
        ],
      }),
    );
    expect(() => readSubsystemList(dataRoot)).toThrow(
      /hat einen unerwarteten Inhalt \(Eintrag 2 \(odisee26\): url muss mit https:\/\/ beginnen/,
    );
    expect(fs.readFileSync(file, "utf8")).toContain("http://localhost");
  });

  it("names an unknown name and a name listed twice", () => {
    expect(subsystemListProblem({ subsystems: [{ name: "odisee" }] })).toMatch(
      /^Eintrag 1: Name „odisee“ ist kein bekanntes Subsystem/,
    );
    expect(
      subsystemListProblem({
        subsystems: [{ name: "reelbox" }, { name: "reelbox" }],
      }),
    ).toBe("Subsystem „reelbox“ steht mehr als einmal in der Liste");
    expect(subsystemListProblem({})).toBe("die Liste „subsystems“ fehlt");
  });

  it("reads the token without the line feed, and no token when the file does not exist", () => {
    expect(readSubsystemToken(dataRoot, "dashboard")).toBeNull();
    fs.mkdirSync(path.join(dataRoot, "dashboard"));
    fs.writeFileSync(path.join(dataRoot, "dashboard", "token"), "c0ffee\n", {
      mode: 0o600,
    });
    expect(readSubsystemToken(dataRoot, "dashboard")).toBe("c0ffee");
  });
});

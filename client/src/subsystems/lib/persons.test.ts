// id: ADR-0025
import { afterEach, describe, expect, it, vi } from "vitest";
import { persons } from "./persons.ts";

// Decision 15: a page gets the id, the name, and the page of each person of
// OrgMe, and nothing else of them.

afterEach(() => vi.unstubAllGlobals());

describe("persons", () => {
  it("answers the id, the name, and the page of each person that is not deleted", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify([
            {
              id: "p1",
              type: "person",
              name: "Mia",
              deleted: 0,
              file_path: "/data/entities/p1.md",
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(await persons()).toEqual([
      { id: "p1", name: "Mia", href: "/entity/p1" },
    ]);
    // Without `deleted=1`, the route answers only entities that are not deleted.
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toBe("/api/entities?type=person");
  });
});

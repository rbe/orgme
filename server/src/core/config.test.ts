// id: ADR-0004
// id: ADR-0018
import { describe, expect, it } from "vitest";
import { httpsEnabled, resolveBindHost } from "./config.ts";

describe("resolveBindHost", () => {
  it("defaults to loopback", () => {
    expect(resolveBindHost(["node", "server"], {})).toBe("127.0.0.1");
  });

  it("reads ORGME_HOST", () => {
    expect(resolveBindHost(["node", "server"], { ORGME_HOST: "0.0.0.0" })).toBe(
      "0.0.0.0",
    );
  });

  it("lets --host win over ORGME_HOST", () => {
    expect(
      resolveBindHost(["node", "server", "--host", "127.0.0.1"], {
        ORGME_HOST: "0.0.0.0",
      }),
    ).toBe("127.0.0.1");
  });

  it("accepts --host=0.0.0.0", () => {
    expect(resolveBindHost(["node", "server", "--host=0.0.0.0"], {})).toBe(
      "0.0.0.0",
    );
  });
});

describe("httpsEnabled", () => {
  it("stays off unless asked", () => {
    expect(httpsEnabled(["node", "server"], {})).toBe(false);
  });

  it("turns on for ORGME_HTTPS=1 or --https", () => {
    expect(httpsEnabled(["node", "server"], { ORGME_HTTPS: "1" })).toBe(true);
    expect(httpsEnabled(["node", "server"], { ORGME_HTTPS: "true" })).toBe(
      true,
    );
    expect(httpsEnabled(["node", "server", "--https"], {})).toBe(true);
  });
});

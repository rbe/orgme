/**
 * Prints a sign-in link: `sign-in-link.cjs <address of OrgMe in the browser>`.
 * The program cannot know the address, because Podman chooses the port of the
 * host. The address is the first argument. `make run`, `make sign-in`, `make dev`, and the launcher call it. The
 * data root is the one of the server: `--data-dir`, else `ORGME_DATADIR`.
 */

import { resolveOrgMeDataDir } from "../core/orgMeBootstrapRoot.ts";
import { AccessTokenError } from "./accessTokens.ts";
import { signInLink } from "./signInLink.ts";

const DEFAULT_ADDRESS = "https://127.0.0.1:8444";

function printSignInLink(): void {
  const address = process.argv[2] ?? DEFAULT_ADDRESS;
  const link = signInLink(resolveOrgMeDataDir(), address, Date.now());
  process.stdout.write(
    `Sign in to OrgMe with this link. It is valid for 10 minutes:\n${link}\n`,
  );
}

try {
  printSignInLink();
} catch (err) {
  const code = (err as NodeJS.ErrnoException).code ?? "unknown error";
  const reason =
    err instanceof AccessTokenError
      ? err.message
      : `No link. Check the address and the folder orgme in the data root (${code}).`;
  process.stderr.write(`sign-in: ${reason}\n`);
  process.exitCode = 1;
}

import { DEFAULT_HTTP_PORT } from "../../../shared/src/kernel/httpConstants.ts";

/** The HTTP port of the OrgMe server. */
export const PORT = Number(process.env.PORT) || DEFAULT_HTTP_PORT;

function flagValue(argv: readonly string[], name: string): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === name) {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) return next;
      return undefined;
    }
    if (arg?.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return undefined;
}

/**
 * Bind address. Default `127.0.0.1` (dev server).
 * `--host` wins over `ORGME_HOST`. The container image sets `0.0.0.0`
 * so a port published on `127.0.0.1` can reach the process (ADR-0018).
 */
export function resolveBindHost(
  argv: readonly string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const fromArg = flagValue(argv, "--host")?.trim();
  if (fromArg) return fromArg;
  const fromEnv = env.ORGME_HOST?.trim();
  if (fromEnv) return fromEnv;
  return "127.0.0.1";
}

/** Self-signed HTTPS when `--https` is set or `ORGME_HTTPS` is `1` / `true`. */
export function httpsEnabled(
  argv: readonly string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (argv.includes("--https")) return true;
  const value = env.ORGME_HTTPS?.trim().toLowerCase();
  return value === "1" || value === "true";
}

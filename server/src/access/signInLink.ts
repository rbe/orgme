import { SIGN_IN_FRAGMENT } from "../../../shared/src/access/accessTypes.ts";
import { ensureAccessToken } from "./accessTokens.ts";
import { signCode } from "./signedCode.ts";

/**
 * The link that signs a browser in for 10 minutes from `now`. The code is
 * behind the `#`, so the browser does not send it with the address.
 */
export function signInLink(
  dataRoot: string,
  address: string,
  now: number,
): string {
  const url = new URL("/", address);
  const token = ensureAccessToken(dataRoot, "token");
  url.hash = `${SIGN_IN_FRAGMENT}${signCode(token, "link", now)}`;
  return url.href;
}

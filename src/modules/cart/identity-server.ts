import { cookies } from "next/headers";
import { opaqueToken } from "@/lib/secure-tokens";
import { CART_IDENTITY_COOKIE } from "./identity-signal";

/** An Auth.js response changed (or failed): clients must reread authority.
 * Contains no customer/cart ID, credential, scope, revision or quantity. */
export async function signalCartIdentityResponse() {
  (await cookies()).set(CART_IDENTITY_COOKIE, opaqueToken(), {
    httpOnly: false,
    sameSite: "lax",
    secure: (process.env.APP_URL ?? "").startsWith("https:"),
    path: "/",
    maxAge: 30 * 86400,
  });
}

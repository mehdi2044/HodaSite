import { NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  readScopedCartBadge,
  InvalidBadgeScope,
} from "@/modules/cart/badge-read";

export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

/** Cookie/session-authorized, read-only; independent from the RSC action queue. */
export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const snapshot = await readScopedCartBadge({
      locale: query.get("locale"),
      market: query.get("market"),
    });
    return NextResponse.json(snapshot, { headers });
  } catch (error) {
    if (error instanceof ZodError || error instanceof InvalidBadgeScope)
      return NextResponse.json(
        { error: "INVALID_SCOPE" },
        { status: 400, headers },
      );
    console.error("[cart-badge] authorized read unavailable", error);
    return NextResponse.json(
      { error: "UNAVAILABLE" },
      { status: 503, headers },
    );
  }
}

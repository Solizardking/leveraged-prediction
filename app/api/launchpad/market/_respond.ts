import { NextResponse } from "next/server";
import { GtError } from "@/app/lib/launchpad/server/geckoterminal";

/** Shared responder: upstream failures surface honestly as 502, never faked. */
export async function respond<T>(fn: () => Promise<T>) {
  try {
    const data = await fn();
    return NextResponse.json({ source: "geckoterminal", data });
  } catch (e) {
    if (e instanceof GtError) {
      return NextResponse.json(
        { error: "geckoterminal upstream error", upstreamStatus: e.status, detail: e.message },
        { status: 502 },
      );
    }
    return NextResponse.json(
      { error: "geckoterminal request failed", detail: e instanceof Error ? e.message : String(e) },
      { status: 502 },
    );
  }
}

export const badRequest = (msg: string) => NextResponse.json({ error: msg }, { status: 400 });

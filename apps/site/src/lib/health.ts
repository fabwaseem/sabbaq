const DRAINING = "__sabbaqDraining";

type DrainGlobal = typeof globalThis & { [DRAINING]?: boolean };

export function isDraining(): boolean {
  return (globalThis as DrainGlobal)[DRAINING] === true;
}

/** Cheap process probe. No I/O. `SHUTDOWN_PROBE=1` may hold a test request open. */
export async function healthResponse(request?: Request): Promise<Response> {
  const draining = isDraining();
  if (process.env.SHUTDOWN_PROBE === "1" && request) {
    const hold = Number(new URL(request.url).searchParams.get("hold") ?? "0");
    if (Number.isFinite(hold) && hold > 0 && hold <= 4_000) {
      await new Promise((resolve) => setTimeout(resolve, hold));
    }
  }
  return Response.json(
    { status: draining ? "draining" : "ok" },
    { status: draining ? 503 : 200, headers: { "cache-control": "no-store" } },
  );
}

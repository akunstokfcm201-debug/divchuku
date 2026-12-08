import { getLiveRooms } from "@/lib/scraper.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TTL = 20_000;
const cache = globalThis.__divchu_cache || (globalThis.__divchu_cache = new Map());
const inflight = globalThis.__divchu_inflight || (globalThis.__divchu_inflight = new Map());

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const limit = Math.min(10, Math.max(1, parseInt(searchParams.get("limit") || "5", 10) || 5));
  const rawChannel = searchParams.get("channel") || "cr1";
  const channel = /^[a-z0-9]{1,8}$/i.test(rawChannel) ? rawChannel : "cr1";
  const key = `${channel}:${limit}`;

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) {
    return Response.json({ ...hit.data, cached: true, fetchedAt: hit.at });
  }

  // satu scrape per key pada satu waktu; request lain ikut menunggu hasilnya
  let job = inflight.get(key);
  if (!job) {
    job = getLiveRooms({ limit, channel }).finally(() => inflight.delete(key));
    inflight.set(key, job);
  }

  try {
    const data = await job;
    const at = Date.now();
    cache.set(key, { at, data });
    return Response.json({ ...data, cached: false, fetchedAt: at });
  } catch (err) {
    if (hit) return Response.json({ ...hit.data, cached: true, stale: true, fetchedAt: hit.at });
    return Response.json({ error: String(err?.message || err) }, { status: 502 });
  }
}

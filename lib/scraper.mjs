import crypto from "node:crypto";
import puppeteer from "puppeteer-core";
import chromium from "@sparticuz/chromium";

const BASE = "https://dichvu321.com/live/";
const TIKTOK = "https://www.tiktok.com/@";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const solvePow = (c, binding, bits) => {
  const prefix = `${c}|${binding}|`;
  const need = Number(bits) || 17;
  for (let n = 0; n < 2e8; n++) {
    const digest = crypto.createHash("sha256").update(prefix + n).digest();
    let zero = 0;
    for (const byte of digest) {
      if (byte === 0) { zero += 8; continue; }
      zero += Math.clz32(byte) - 24;
      break;
    }
    if (zero >= need) return n;
  }
  throw new Error("pow gagal");
};

const launchBrowser = async () => {
  if (process.env.CHROME_PATH) {
    return puppeteer.launch({
      executablePath: process.env.CHROME_PATH,
      headless: "new",
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-blink-features=AutomationControlled"],
    });
  }
  return puppeteer.launch({
    args: [...chromium.args, "--disable-blink-features=AutomationControlled"],
    executablePath: await chromium.executablePath(),
    headless: "shell",
  });
};

const openPage = async (base, timeout) => {
  const browser = await launchBrowser();
  const page = await browser.newPage();
  // pengganti puppeteer-extra-stealth (plugin itu rusak saat di-bundle di serverless)
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    Object.defineProperty(navigator, "languages", { get: () => ["id-ID", "id", "en-US", "en"] });
    window.chrome = window.chrome || { runtime: {} };
  });
  await page.setRequestInterception(true);
  page.on("request", (req) => (/\/live\/live\.mjs/.test(req.url()) ? req.abort() : req.continue()));
  for (let i = 1; i <= 3; i++) {
    await page.goto(base, { waitUntil: "domcontentloaded", timeout });
    await sleep(2000);
    const cfg = await page.evaluate(() => {
      const el = document.getElementById("live-config");
      if (!el) return null;
      const c = JSON.parse(el.textContent);
      return { csrf: c.csrf, binding: c.humanBinding };
    });
    if (cfg) return { browser, page, cfg };
  }
  await browser.close();
  throw new Error("halaman diblokir (WAF/devtools wall)");
};

const join = async (page, csrf, tab, token) =>
  page.evaluate(
    async (csrf, tab, token) => {
      const r = await fetch("/live/session.php?step=join", {
        method: "POST",
        headers: { "content-type": "application/json", "x-live-csrf": csrf },
        body: JSON.stringify({ tab, proto: 3, human_token: token }),
      });
      return { status: r.status, data: await r.json() };
    },
    csrf,
    tab,
    token,
  );

export async function getLiveRooms({ limit = 5, channel = "cr1", delayMs = 900, timeout = 40000, attempts = 1, base = BASE } = {}) {
  let lastError = null;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await scrapeLiveRooms({ limit, channel, delayMs, timeout, base });
    } catch (err) {
      lastError = err;
      if (i < attempts) await sleep(2500);
    }
  }
  throw lastError;
}

async function scrapeLiveRooms({ limit, channel, delayMs, timeout, base }) {
  const { browser, page, cfg } = await openPage(base, timeout);
  try {
    const tab = crypto.randomBytes(16).toString("hex");
    let res = await join(page, cfg.csrf, tab, "");
    if (res.status === 403 && res.data?.pow) {
      const { c, ts, bits, sig } = res.data.pow;
      res = await join(page, cfg.csrf, tab, { c, ts, bits, sig, n: solvePow(c, cfg.binding, bits) });
    }
    if (res.status !== 200 || !res.data?.permit) throw new Error(`join gagal: ${res.status} ${JSON.stringify(res.data).slice(0, 120)}`);

    const data = await page.evaluate(
      async (permit, channel, take, delay) => {
        const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const unb64u = (s) => {
          s = s.replace(/-/g, "+").replace(/_/g, "/");
          while (s.length % 4) s += "=";
          return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
        };
        const te = new TextEncoder();
        const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
        const pub = b64u(new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)));
        const sRes = await fetch("/live/api/s", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ permit, pub, channel, f: null, seconds: 0, cap: "d1", z: 1, bw: 1 }),
        });
        if (!sRes.ok) throw new Error(`api/s ${sRes.status}`);
        const s = await sRes.json();
        const shared = await crypto.subtle.deriveBits(
          { name: "ECDH", public: await crypto.subtle.importKey("raw", unb64u(s.pub), { name: "ECDH", namedCurve: "P-256" }, false, []) },
          kp.privateKey,
          256,
        );
        const hk = await crypto.subtle.importKey("raw", shared, { name: "HKDF" }, false, ["deriveBits"]);
        const okm = new Uint8Array(
          await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: te.encode("lm3|" + s.sid), info: te.encode("livemira.web.v3") }, hk, 512),
        );
        const kReq = await crypto.subtle.importKey("raw", okm.slice(0, 32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
        const kRes = await crypto.subtle.importKey("raw", okm.slice(32, 64), { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
        const open = async (ctr, wire) => {
          const iv = new Uint8Array(12);
          iv[0] = 1;
          new DataView(iv.buffer).setBigUint64(4, BigInt(ctr), false);
          const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: te.encode(`lm3|${s.sid}|1|${ctr}`), tagLength: 128 }, kRes, wire);
          const ds = new DecompressionStream("deflate-raw");
          const w = ds.writable.getWriter();
          w.write(new Uint8Array(plain));
          w.close();
          return JSON.parse(new TextDecoder().decode(await new Response(ds.readable).arrayBuffer()));
        };
        let ctr = 0;
        const call = async (path, kind, extra, body, hdr = {}) => {
          const n = ++ctr;
          const ts = Date.now();
          const sig = b64u(new Uint8Array(await crypto.subtle.sign("HMAC", kReq, te.encode(`${kind}|${s.sid}|${n}|${ts}|${extra}`))));
          const headers = { "x-lm-s": s.sid, "x-lm-c": String(n), "x-lm-t": String(ts), "x-lm-g": sig, ...hdr };
          if (body) headers["content-type"] = "application/json";
          const r = await fetch(path, { method: "POST", headers, body });
          if (r.status !== 200) return { error: `http_${r.status}` };
          return open(n, await r.arrayBuffer());
        };
        const params = { channel, f: null, seconds: 0 };
        const feed = await call("/live/api/c", "c", JSON.stringify(params), JSON.stringify(params));
        if (feed.error) throw new Error(`feed ${feed.error}`);
        const rows = (feed.rows || []).slice(0, take).map((r) => ({
          eventId: r.reward_event_id,
          masked: r.creator,
          type: r.event_kind,
          country: r.country_code || null,
          coins: r.total_coins,
          winners: r.winner_count,
          viewers: r.viewer_count,
          ratio: r.ratio ?? (r.winner_count ? Number((r.total_coins / r.winner_count).toFixed(2)) : null),
          status: r.chest_status,
          opensAt: r.opens_at_ms ?? null,
        }));
        const out = [];
        let stopped = null;
        for (const row of rows) {
          if (stopped) {
            out.push({ ...row, roomId: null, username: null, err: stopped });
            continue;
          }
          let res = {};
          for (let attempt = 0; attempt < 2; attempt++) {
            await new Promise((r) => setTimeout(r, delay * (attempt + 1)));
            res = await call("/live/api/o", "o", row.eventId, undefined, { "x-lm-e": row.eventId });
            if (res.user || res.error === "limit" || res.error === "gone") break;
          }
          if (res.error === "limit") stopped = "limit";
          const user = typeof res.user === "string" && /^[A-Za-z0-9._]{1,64}$/.test(res.user) ? res.user : null;
          out.push({ ...row, roomId: res.room_id ? String(res.room_id) : null, username: user, err: res.error || null });
        }
        return { sid: s.sid, tier: s.tier, total: feed.total ?? null, rooms: out };
      },
      res.data.permit,
      channel,
      limit,
      delayMs,
    );

    const rooms = data.rooms.map((r) => ({ ...r, liveUrl: r.username ? `${TIKTOK}${r.username}/live` : null }));
    return { source: base, tier: data.tier, total: data.total, count: rooms.length, rooms };
  } finally {
    await browser.close();
  }
}

export default { getLiveRooms };

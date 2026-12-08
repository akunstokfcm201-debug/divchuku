"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const REFRESH_SEC = 60;
const nf = new Intl.NumberFormat("id-ID");
const fmt = (n) => (n == null ? "–" : nf.format(n));

export default function Page() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [limit, setLimit] = useState(5);
  const [auto, setAuto] = useState(true);
  const [left, setLeft] = useState(REFRESH_SEC);
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [country, setCountry] = useState("all");
  const [minRatio, setMinRatio] = useState("");
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const res = await fetch(`/api/rooms?limit=${limit}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setData(json);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      busy.current = false;
      setLoading(false);
      setLeft(REFRESH_SEC);
    }
  }, [limit]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setLeft((s) => (s <= 1 ? (load(), REFRESH_SEC) : s - 1)), 1000);
    return () => clearInterval(t);
  }, [auto, load]);

  const rooms = data?.rooms ?? [];
  const types = useMemo(() => [...new Set(rooms.map((r) => r.type).filter(Boolean))], [rooms]);
  const countries = useMemo(() => [...new Set(rooms.map((r) => r.country).filter(Boolean))].sort(), [rooms]);

  const shown = useMemo(() => {
    const min = parseFloat(minRatio);
    const term = q.trim().toLowerCase();
    return rooms
      .filter((r) => type === "all" || r.type === type)
      .filter((r) => country === "all" || r.country === country)
      .filter((r) => !min || (r.ratio ?? 0) >= min)
      .filter((r) => !term || (r.username || r.masked || "").toLowerCase().includes(term))
      .sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1));
  }, [rooms, q, type, country, minRatio]);

  const best = shown.reduce((m, r) => Math.max(m, r.ratio ?? 0), 0);
  const state = error && !data ? "err" : data ? "on" : "";

  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">divchu<span>183</span></div>
          <div className="live">
            <i className={`dot ${state}`} />
            {loading ? "mengambil data…" : error ? "gagal memuat" : data?.stale ? "data lama" : "tersambung"}
          </div>
        </div>
      </header>

      <div className="wrap">
        <section className="stats">
          <div className="stat"><small>Total di feed</small><b className="mono">{fmt(data?.total ?? (data ? data.count : null))}</b></div>
          <div className="stat"><small>Ditampilkan</small><b className="mono">{data ? shown.length : "–"}</b></div>
          <div className="stat"><small>Rasio tertinggi</small><b className="mono">{data ? fmt(best) : "–"}</b></div>
          <div className="stat"><small>Pembaruan</small><b className="mono">{data ? new Date(data.fetchedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "–"}</b></div>
        </section>

        <div className="bar">
          <input className="field grow" placeholder="Cari username…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="field" value={type} onChange={(e) => setType(e.target.value)} aria-label="Tipe">
            <option value="all">Semua tipe</option>
            {types.map((t) => <option key={t}>{t}</option>)}
          </select>
          <select className="field" value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Negara">
            <option value="all">Semua negara</option>
            {countries.map((c) => <option key={c}>{c}</option>)}
          </select>
          <input className="field mono" style={{ width: 110 }} inputMode="decimal" placeholder="Min rasio" value={minRatio} onChange={(e) => setMinRatio(e.target.value)} />
          <select className="field" value={limit} onChange={(e) => setLimit(Number(e.target.value))} aria-label="Jumlah room">
            {[5, 8, 10].map((n) => <option key={n} value={n}>{n} room</option>)}
          </select>
          <label className="toggle"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />Auto {auto ? <span className="mono">{left}s</span> : null}</label>
          <button className="btn primary" onClick={load} disabled={loading}>{loading ? "Memuat…" : "Segarkan"}</button>
        </div>

        <div className="table">
          <div className="row head">
            <div>Kreator</div><div>Tipe</div><div>Negara</div>
            <div className="num">Koin</div><div className="num">Pemenang</div><div className="num">Penonton</div><div className="num">Rasio</div><div />
          </div>

          {!data && loading && Array.from({ length: 4 }).map((_, i) => (
            <div className="row" key={i}><div className="skel" style={{ width: "60%" }} /><div className="skel" /><div className="skel" /><div className="skel" /><div className="skel" /><div className="skel" /><div className="skel" /><div /></div>
          ))}

          {error && !data && <div className="hint"><b>Gagal mengambil data</b>{error}</div>}
          {data && shown.length === 0 && <div className="hint"><b>Tidak ada hasil</b>Longgarkan filter atau segarkan lagi.</div>}

          {shown.map((r) => (
            <div className="row" key={r.eventId}>
              <div className="who c-who">
                <b>{r.username ? `@${r.username}` : r.masked || "—"}</b>
                <i>{r.username ? r.masked : r.err ? `username tidak terbuka (${r.err})` : "username belum terbuka"}</i>
              </div>
              <div className="meta">
                <span data-l="tipe">{r.type ? <em className="tag" style={{ fontStyle: "normal" }}>{r.type}</em> : "–"}</span>
                <span data-l="negara">{r.country || "–"}</span>
                <span className="num mono" data-l="koin">{fmt(r.coins)}</span>
                <span className="num mono" data-l="pemenang">{fmt(r.winners)}</span>
                <span className="num mono" data-l="penonton">{fmt(r.viewers)}</span>
                <span className="num mono ratio" data-l="rasio">{fmt(r.ratio)}</span>
              </div>
              <div className="c-go">
                <a className={`go ${r.liveUrl ? "" : "off"}`} style={{ width: "100%" }} href={r.liveUrl || undefined} target="_blank" rel="noopener noreferrer">Buka live ↗</a>
              </div>
            </div>
          ))}
        </div>

        <footer>
          <span>cr <b>rakai</b></span>
          <span>{data?.cached ? "dari cache · " : ""}sumber: dichvu321.com{data?.tier ? ` · tier ${data.tier}` : ""}</span>
        </footer>
      </div>
    </>
  );
}

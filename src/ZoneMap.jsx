// /src/ZoneMap.jsx
// World map of the selected cities, grouped by named time zone ("Central European Time"),
// so you can pick the right zone in tools like Calendly that list zones, not cities.
import { useMemo, useState } from "react";
import { DateTime } from "luxon";
import { getTimeZones } from "@vvo/tzdb";
import { geoNaturalEarth1, geoPath, geoContains, geoBounds } from "d3-geo";
import { feature } from "topojson-client";
import world from "world-atlas/countries-110m.json";
import { ClipboardDocumentIcon, CheckIcon } from "@heroicons/react/24/outline";
import { zoneCoords } from "./zoneCoords.js";

const W = 960;
const H = 470;

// Distinct, colour-blind-friendly-ish hues that read on dark and light backgrounds
const PALETTE = ["#38bdf8", "#f59e0b", "#a78bfa", "#34d399", "#f472b6", "#fb7185", "#facc15", "#2dd4bf"];

const ZONES = getTimeZones();
const recordFor = (tz) => ZONES.find((r) => r.name === tz) || ZONES.find((r) => r.group.includes(tz));

const countries = feature(world, world.objects.countries).features.filter((f) => f.id !== "010"); // drop Antarctica
const projection = geoNaturalEarth1().fitExtent([[4, 4], [W - 4, H - 4]], { type: "FeatureCollection", features: countries });
const path = geoPath(projection);
const countryPaths = countries.map((f) => ({ id: f.id ?? f.properties.name, d: path(f), bounds: geoBounds(f), f }));

// Which country shape contains a [lon, lat] point (bounding-box check first; it's cheap)
function countryAt(lon, lat) {
  for (const c of countryPaths) {
    const [[x0, y0], [x1, y1]] = c.bounds;
    const inBox = lat >= y0 && lat <= y1 && (x0 <= x1 ? lon >= x0 && lon <= x1 : lon >= x0 || lon <= x1);
    if (inBox && geoContains(c.f, [lon, lat])) return c.id;
  }
  return null;
}

// Country shape -> the zone names found inside it. Only countries with a single zone get filled,
// so a city in Eastern Time doesn't paint the whole of the US.
let countryZoneNames = null;
function getCountryZoneNames() {
  if (countryZoneNames) return countryZoneNames;
  countryZoneNames = new Map();
  for (const r of ZONES) {
    const ll = zoneCoords[r.name];
    if (!ll) continue;
    const id = countryAt(ll[1], ll[0]);
    if (id == null) continue;
    if (!countryZoneNames.has(id)) countryZoneNames.set(id, new Set());
    countryZoneNames.get(id).add(r.alternativeName);
  }
  return countryZoneNames;
}

const fmtOffset = (dt) => (dt.offset === 0 ? "GMT" : `GMT${dt.toFormat("ZZ").replace(/:00$/, "").replace(/^([+-])0/, "$1")}`);

export default function ZoneMap({ zones, primaryZone, at, darkMode }) {
  const [copied, setCopied] = useState(null);
  const [hovered, setHovered] = useState(null);

  // One group per zone name; your cities inside it, and other cities that share it
  const groups = useMemo(() => {
    const byName = new Map();
    for (const tz of zones) {
      const rec = recordFor(tz);
      if (!rec) continue;
      const name = rec.alternativeName;
      if (!byName.has(name)) {
        const moment = (at || DateTime.now()).setZone(tz);
        const peers = ZONES.filter((r) => r.alternativeName === name);
        byName.set(name, {
          name,
          abbr: moment.toFormat("ZZZZ"),
          offset: fmtOffset(moment),
          offsetMin: moment.offset,
          color: PALETTE[byName.size % PALETTE.length],
          mine: [],
          peers,
        });
      }
      const ll = zoneCoords[rec.name];
      byName.get(name).mine.push({ tz, city: rec.mainCities?.[0] || tz.split("/").pop().replace(/_/g, " "), ll, primary: tz === primaryZone });
    }
    const list = [...byName.values()];
    for (const g of list) {
      const mineCities = new Set(g.mine.map((m) => m.city));
      // One headline city per zone (biggest first), so the list shows the zone's spread
      g.alsoCities = [...new Set(g.peers.map((p) => p.mainCities?.[0]).filter(Boolean))]
        .filter((c) => !mineCities.has(c))
        .slice(0, 6);
    }
    return list.sort((a, b) => a.offsetMin - b.offsetMin);
  }, [zones, primaryZone, at]);

  const fills = useMemo(() => {
    const names = getCountryZoneNames();
    const out = new Map();
    for (const [id, set] of names) {
      if (set.size !== 1) continue;
      const g = groups.find((x) => set.has(x.name));
      if (g) out.set(id, g);
    }
    return out;
  }, [groups]);

  if (!groups.length) return null;

  const land = darkMode ? "#334155" : "#cbd5e1";
  const stroke = darkMode ? "#1e293b" : "#f8fafc";
  const labelFill = darkMode ? "#f8fafc" : "#0f172a";
  const labelHalo = darkMode ? "#0f172a" : "#ffffff";
  const muted = darkMode ? "text-slate-300" : "text-slate-600";
  const active = (g) => hovered === null || hovered === g.name;

  const copy = async (name) => {
    try {
      await navigator.clipboard.writeText(name);
      setCopied(name);
      setTimeout(() => setCopied((c) => (c === name ? null : c)), 1500);
    } catch {
      /* clipboard blocked; nothing to do */
    }
  };

  return (
    <section className="mt-4" aria-labelledby="zone-map-heading">
      <h2 id="zone-map-heading" className="font-semibold">Which time zone to pick</h2>
      <p className={`text-sm mb-3 ${muted}`}>
        Scheduling tools like Calendly list time zones, not cities. Pick the zone name below; if it isn't listed, choose any zone showing the same GMT offset.
      </p>

      <div className={`rounded-xl overflow-hidden ${darkMode ? "bg-slate-900/60" : "bg-sky-50"}`}>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block" role="img" aria-label={`World map: ${groups.map((g) => `${g.mine.map((m) => m.city).join(", ")} in ${g.name}`).join("; ")}`}>
          {countryPaths.map((c) => {
            const g = fills.get(c.id);
            return (
              <path
                key={c.id}
                d={c.d}
                fill={g ? g.color : land}
                fillOpacity={g ? (active(g) ? 0.45 : 0.12) : 1}
                stroke={stroke}
                strokeWidth={0.5}
              />
            );
          })}

          {/* Other cities in the same zone */}
          {groups.map((g) =>
            g.peers.map((p) => {
              const ll = zoneCoords[p.name];
              if (!ll || g.mine.some((m) => m.tz === p.name)) return null;
              const [x, y] = projection([ll[1], ll[0]]);
              return <circle key={`${g.name}-${p.name}`} cx={x} cy={y} r={2.5} fill={g.color} opacity={active(g) ? 0.9 : 0.2} />;
            })
          )}

          {/* Your cities */}
          {groups.map((g) =>
            g.mine.map((m) => {
              if (!m.ll) return null;
              const [x, y] = projection([m.ll[1], m.ll[0]]);
              const left = x > W - 140;
              return (
                <g key={m.tz} opacity={active(g) ? 1 : 0.3}>
                  <title>{`${m.city}: ${g.name} (${g.offset})`}</title>
                  <circle cx={x} cy={y} r={7} fill={g.color} stroke={labelHalo} strokeWidth={2} />
                  <text
                    x={left ? x - 11 : x + 11}
                    y={y + 4}
                    textAnchor={left ? "end" : "start"}
                    fontSize={14}
                    fontWeight={600}
                    fill={labelFill}
                    stroke={labelHalo}
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {m.city}
                  </text>
                </g>
              );
            })
          )}
        </svg>
      </div>

      <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => (
          <li
            key={g.name}
            onMouseEnter={() => setHovered(g.name)}
            onMouseLeave={() => setHovered(null)}
            className={`p-3 rounded-lg transition ${darkMode ? "bg-white/5" : "bg-white/70"}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold flex items-center gap-2">
                  {/* Same colour as this zone's pins on the map */}
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: g.color }} aria-hidden="true" />
                  {g.name}
                </p>
                <p className={`text-xs ${muted}`}>
                  {g.abbr !== g.offset ? `${g.abbr} · ` : ""}{g.offset}{at ? ` on ${at.toFormat("d MMM")}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copy(g.name)}
                className={`shrink-0 p-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${darkMode ? "text-slate-400 hover:text-white" : "text-slate-500 hover:text-slate-900"}`}
                aria-label={`Copy "${g.name}"`}
                title="Copy zone name"
              >
                {copied === g.name ? <CheckIcon className="w-4 h-4" aria-hidden="true" /> : <ClipboardDocumentIcon className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
            <p className="text-sm mt-1">{g.mine.map((m) => m.city).join(", ")}</p>
            {g.alsoCities.length > 0 && (
              <p className={`text-xs mt-0.5 ${muted}`}>Also: {g.alsoCities.join(", ")}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The citation map: a page to open in a browser and print or save as a PDF,
 * with the world map, the countries and the institutions citing most. The map
 * is drawn here, from Natural Earth's countries (../data/countries.json), in
 * the Equal Earth projection, shaded by the number of citing works, a dot for
 * a country too small to see.
 */

import type { MapData } from "./collect.ts";
import { readFileSync } from "node:fs";
import { count } from "./collect.ts";
import { page } from "./page.ts";
import { escapeHtml } from "./text.ts";

/** Light to dark, and the gray of a country with none. */
const RAMP = ["#b7d3f6", "#6da7ec", "#2a78d6", "#1c5cab", "#0d366b"];
const EMPTY = "#e6e4df";

interface Country { code: string; label: [number, number]; rings: number[][] }
interface Bin { from: number; to: number; color: string }

/** Equal Earth (Šavrič, Patterson and Jenny, 2018), from hundredths of a degree. */
function equalEarth(lon: number, lat: number): [number, number] {
  const [a1, a2, a3, a4] = [1.340264, -0.081106, 0.000893, 0.003796];
  const radians = Math.PI / 180 / 100;
  const m = Math.sqrt(3) / 2;
  const theta = Math.asin(m * Math.sin(lat * radians));
  const t2 = theta * theta;
  const t6 = t2 * t2 * t2;
  return [
    (lon * radians * Math.cos(theta)) / (m * (a1 + 3 * a2 * t2 + t6 * (7 * a3 + 9 * a4 * t2))),
    theta * (a1 + a2 * t2 + t6 * (a3 + a4 * t2)),
  ];
}

/** Up to five bins, roughly geometric from 1 to the largest count, on round numbers. */
function binsOf(max: number): Bin[] {
  const starts = [1];
  for (let k = 1; k < 5; k += 1) {
    const value = max ** (k / 5);
    const scale = value < 10 ? 1 : 10 ** (Math.floor(Math.log10(value)) - 1);
    const start = Math.round(value / scale) * scale;
    if (start > starts.at(-1)! && start <= max)
      starts.push(start);
  }
  return starts.map((from, i) => ({
    from,
    to: i + 1 < starts.length ? starts[i + 1] - 1 : max,
    color: RAMP[Math.round(i * (RAMP.length - 1) / Math.max(1, starts.length - 1))],
  }));
}

function mapSvg(map: MapData, bins: Bin[]): string {
  const world = JSON.parse(readFileSync(new URL("../data/countries.json", import.meta.url), "utf8")) as { countries: Country[] };
  const cited = new Map(map.countries.map(country => [country.code, country]));
  const shapes = world.countries.map(({ code, label, rings }) => ({
    code,
    label: equalEarth(...label),
    rings: rings.map(ring => Array.from({ length: ring.length / 2 }, (_, i) => equalEarth(ring[2 * i], ring[2 * i + 1]))),
  }));
  const points = shapes.flatMap(shape => shape.rings.flat());
  const bounds = points.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const width = 1000;
  const scale = width / (bounds[2] - bounds[0]);
  const height = Math.ceil((bounds[3] - bounds[1]) * scale);
  const px = (x: number): number => (x - bounds[0]) * scale + 4;
  const py = (y: number): number => (bounds[3] - y) * scale + 4;

  const land: string[] = [];
  const dots: string[] = [];
  for (const { code, label, rings } of shapes) {
    const country = cited.get(code);
    const color = country === undefined ? EMPTY : bins.find(bin => country.count <= bin.to)?.color ?? EMPTY;
    const title = country === undefined ? "" : `<title>${escapeHtml(`${country.name}: ${count(country.count, "citing work")}`)}</title>`;
    const extent = Math.max(0, ...rings.map((ring) => {
      const xs = ring.map(([x]) => px(x));
      const ys = ring.map(([, y]) => py(y));
      return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
    }));
    if (rings.length > 0) {
      const d = rings.map(ring => `M${ring.map(([x, y]) => `${px(x).toFixed(1)} ${py(y).toFixed(1)}`).join("L")}Z`).join("");
      land.push(`<path d="${d}" fill="${color}">${title}</path>`);
    }
    if (country !== undefined && extent < 18)
      dots.push(`<circle cx="${px(label[0]).toFixed(1)}" cy="${py(label[1]).toFixed(1)}" r="3.4" fill="${color}">${title}</circle>`);
  }
  return `<svg class="map" viewBox="0 0 ${width + 8} ${height + 8}" role="img" aria-label="World map of the citing works, listed below">
<g stroke="#fff" stroke-width="0.45" stroke-linejoin="round" fill-rule="evenodd">
${land.join("\n")}
</g>
<g stroke="#3d3d3a" stroke-width="0.6">
${dots.join("\n")}
</g>
</svg>`;
}

const STYLE = `
main { max-width: 7in; }
.stats { display: flex; gap: 16px; margin: 16px 0 12px; }
.stats div { flex: 1; border-top: 1px solid #1a1a1a; padding-top: 6px; color: #5f5f5f; font-size: 13px; }
.stats b { display: block; font-size: 28px; line-height: 1.2; color: #1a1a1a; }
.map { display: block; width: 100%; height: auto; }
.map [fill]:hover:has(title) { opacity: 0.75; }
.legend { text-align: center; font-size: 12px; margin: 8px 0 2px; }
.legend span { white-space: nowrap; margin: 0 8px; }
.legend i { display: inline-block; width: 14px; height: 10px; margin-right: 5px; border: 1px solid #a0a0a0; vertical-align: -1px; }
.countries { columns: 3; column-gap: 24px; list-style: none; margin: 0; padding: 0; font-size: 13px; }
.countries li { display: flex; gap: 8px; padding: 3px 0; border-bottom: 1px solid #dcdcdc; break-inside: avoid; }
.countries li span:first-child { color: #5f5f5f; min-width: 1.6em; text-align: right; }
.countries li b { margin-left: auto; font-weight: normal; font-variant-numeric: tabular-nums; }
h2 { break-after: avoid; }
table + p { margin-top: 14px; }
tr { break-inside: avoid; }
td:first-child { color: #5f5f5f; text-align: right; width: 1.6em; }
@media (max-width: 600px) { .countries { columns: 2; } }
@media print { .countries { columns: 3; } }
`;

function mapPage(scholar: string, map: MapData, asOf: string): string {
  const bins = binsOf(map.countries[0].count);
  const range = (bin: Bin): string => bin.from === bin.to ? bin.from.toLocaleString("en-US") : `${bin.from.toLocaleString("en-US")}–${bin.to.toLocaleString("en-US")}`;
  const papers = map.publications === 1 ? `one of ${scholar}'s publications` : `${map.publications} of ${scholar}'s most-cited publications`;
  const books = map.bookRecordsLeftOut === 0 ? "" : ` A book that OpenAlex lists chapter by chapter is counted once (${count(map.bookRecordsLeftOut, "record")} left out).`;
  return page(`Citation map: ${scholar}`, STYLE, `
<h1>Where the works citing ${escapeHtml(scholar)} come from</h1>
<p class="muted">Works citing ${escapeHtml(papers)}, by the country or region of their authors' institutions, as OpenAlex records them on ${escapeHtml(asOf)}.</p>
<div class="stats">
<div><b>${map.citingWorks.toLocaleString("en-US")}</b>citing works</div>
<div><b>${map.countries.length}</b>${map.countries.length === 1 ? "country or region" : "countries and regions"}</div>
<div><b>${escapeHtml(map.institutionsTotal)}</b>institutions</div>
</div>
${mapSvg(map, bins)}
<p class="legend">${bins.map(bin => `<span><i style="background:${bin.color}"></i>${range(bin)}</span>`).join("")}<span><i style="background:${EMPTY}"></i>none recorded</span></p>
<p class="legend muted">Citing works. A dot marks a place too small to see at this scale.</p>
<h2>Countries and regions</h2>
<ol class="countries">
${map.countries.map((one, i) => `<li><span>${i + 1}</span><span>${escapeHtml(one.name)}</span><b>${one.count.toLocaleString("en-US")}</b></li>`).join("\n")}
</ol>
<h2>Institutions citing most often</h2>
<table>
<thead><tr><th></th><th>Institution</th><th>Country or region</th><th class="number">Citing works</th></tr></thead>
<tbody>
${map.institutions.map((one, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(one.name)}</td><td>${escapeHtml(one.country)}</td><td class="number">${one.count.toLocaleString("en-US")}</td></tr>`).join("\n")}
</tbody>
</table>
<p class="muted small"><b>Method.</b> OpenAlex (openalex.org) lists ${count(map.citingWorks, "work")} citing ${escapeHtml(papers)} on ${escapeHtml(asOf)}. Each is counted once for every country or region, and every institution, of its authors' affiliations, the scholar's own citations of their work included; works with no recorded affiliation are left out of the map and the lists.${books} Map: Natural Earth (public domain), U.S. point of view, Equal Earth projection.</p>
`);
}

export { binsOf, mapPage };

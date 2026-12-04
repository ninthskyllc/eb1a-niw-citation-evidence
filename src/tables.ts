/** The Publications and Citations tables: as CSV files for Excel, and as one page to read. */

import type { Citer } from "./citing.ts";
import type { Collected, Publication } from "./collect.ts";
import { count } from "./collect.ts";
import { page } from "./page.ts";
import { countryName, escapeHtml } from "./text.ts";

type Cell = string | number | null;

/** Excel takes at most 32,767 characters a cell. */
const MAX_CELL = 32_000;

/** A CSV that Excel opens as it should: UTF-8 with its mark, and no text it could run as a formula. */
function csv(rows: Cell[][]): string {
  const cell = (value: Cell): string => {
    if (value === null || typeof value === "number")
      return String(value ?? "");
    const safe = /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${(safe.length > MAX_CELL ? `${safe.slice(0, MAX_CELL)}…` : safe).replaceAll("\"", "\"\"")}"`;
  };
  return `\uFEFF${rows.map(row => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

function authorsOf(citer: Citer): string {
  return citer.authors.length > 6 ? `${citer.authors.slice(0, 6).join(", ")}, et al.` : citer.authors.join(", ");
}

function countriesOf(citer: Citer): string {
  return [...citer.countries].map(countryName).sort().join(", ");
}

function urlOf(citer: Citer): string | null {
  if (citer.doi !== null)
    return doiUrl(citer.doi);
  if (citer.s2Id !== null)
    return `https://www.semanticscholar.org/paper/${encodeURIComponent(citer.s2Id)}`;
  return citer.openalexId === null ? null : `https://openalex.org/${encodeURIComponent(citer.openalexId)}`;
}

function doiUrl(doi: string): string {
  return `https://doi.org/${encodeURI(doi).replace(/[#?]/g, encodeURIComponent)}`;
}

function publicationsCsv(publications: Publication[]): string {
  return csv([
    ["Paper", "Authors", "Venue", "Year", "Citations (Google Scholar)", "Influential citations (Semantic Scholar)", "Field-weighted impact (OpenAlex)", "Field rank (OpenAlex)", "DOI", "Google Scholar link"],
    ...publications.map(p => [p.title, p.authors, p.venue, p.year, p.citations, p.influentialCitations, p.fieldWeightedImpact, p.fieldRank, p.doi === null ? null : doiUrl(p.doi), p.scholarUrl]),
  ]);
}

function citationsCsv(citing: Citer[], publications: Publication[]): string {
  return csv([
    ["Citing work", "Authors", "Venue", "Year", "Countries", "Cites", "Sentences where it cites", "Influential", "Cited by", "Self-citation", "Link"],
    ...citing.map(citer => [
      citer.title,
      authorsOf(citer),
      citer.venue,
      citer.year,
      countriesOf(citer),
      [...citer.cites].map(i => publications[i].title).join(" · "),
      citer.sentences.size === 1 ? [...citer.sentences][0] : [...citer.sentences].map((sentence, i) => `[${i + 1}] ${sentence}`).join("  "),
      citer.influential ? "Yes" : null,
      citer.citedByCount,
      citer.selfCitation ? "Yes" : null,
      urlOf(citer),
    ]),
  ]);
}

const STYLE = `
main { max-width: 1180px; }
thead th { position: sticky; top: 0; background: #fff; }
.missing { border-left: 3px solid #b26a00; padding: 4px 0 4px 12px; margin: 16px 0; }
.title { font-weight: 600; overflow-wrap: anywhere; }
td .muted { font-size: 12px; }
.tag { display: inline-block; font-size: 11px; line-height: 1.5; padding: 0 6px; border: 1px solid #b0b0b0; border-radius: 4px; white-space: nowrap; }
details { margin-top: 4px; }
summary { cursor: pointer; color: #1c5cab; }
blockquote { margin: 0 0 6px; overflow-wrap: anywhere; }
.citing th:nth-child(1) { width: 34%; }
.citing th:nth-child(2) { width: 11%; }
.citing th:nth-child(3) { width: 16%; }
.citing td { padding-top: 8px; padding-bottom: 8px; }
.number { padding-left: 10px; }
th { white-space: nowrap; }
@media (max-width: 900px) { main { overflow-x: auto; } table { min-width: 860px; } }
`;

function link(url: string | null, label: string): string {
  return url === null ? escapeHtml(label) : `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
}

function sentencesOf(citer: Citer): string {
  const [first, ...rest] = [...citer.sentences].map(sentence => `<blockquote>${escapeHtml(sentence)}</blockquote>`);
  if (first === undefined)
    return "";
  return rest.length === 0 ? first : `${first}<details><summary>${rest.length} more</summary>${rest.join("")}</details>`;
}

function tablesPage(result: Collected, asOf: string): string {
  const { scholar, publications, citing, papersRead, problems } = result;
  const number = (value: number | null): string => `<td class="number">${value === null ? "" : value.toLocaleString("en-US")}</td>`;
  const missing = problems.length === 0 ? "" : `<div class="missing"><b>Some of it is missing.</b> Run the tool again to get it: what is here is saved and is not asked for again.<ul>${problems.map(problem => `<li>${escapeHtml(problem)}</li>`).join("")}</ul></div>`;
  return page(`Publications and citations: ${scholar}`, STYLE, `
<h1>${escapeHtml(scholar)}: publications and the works citing them</h1>
<p class="muted">From Google Scholar, OpenAlex and Semantic Scholar, ${escapeHtml(asOf)}. The same tables are in publications.csv and citations.csv.</p>
${missing}
<h2>Publications</h2>
<table>
<thead><tr><th>Paper</th><th class="number">Year</th><th class="number">Citations</th><th class="number">Influential</th><th class="number">Field-weighted impact</th><th>Field rank</th></tr></thead>
<tbody>
${publications.map(p => `<tr><td><div class="title">${link(p.doi === null ? p.scholarUrl : doiUrl(p.doi), p.title)}</div><div class="muted">${escapeHtml([p.authors, p.venue].filter(part => part !== null).join(" · "))}</div></td><td class="number">${p.year ?? ""}</td>${number(p.citations)}${number(p.influentialCitations)}${number(p.fieldWeightedImpact)}<td>${p.fieldRank === null ? "" : `<span class="tag">${p.fieldRank}</span>`}</td></tr>`).join("\n")}
</tbody>
</table>
<p class="muted small">Citations: Google Scholar. Influential citations: Semantic Scholar's count of those that build on the paper. Field-weighted impact: citations against the world average for papers of the same field, type and year, 1.0 being average, and field rank, both from OpenAlex, for the most-cited papers. An empty cell is one the source has no answer for.</p>
<h2>Citations</h2>
<p class="muted">${count(citing.length, "work")} citing the ${papersRead === 1 ? "most-cited publication" : `${papersRead} most-cited publications`} OpenAlex knows: the influential first, then those with the sentences where they cite, then the most cited; self-citations last.</p>
<table class="citing">
<thead><tr><th>Citing work</th><th>Countries</th><th>Cites</th><th>What it says</th><th class="number">Cited by</th></tr></thead>
<tbody>
${citing.map(citer => `<tr><td><div class="title">${link(urlOf(citer), citer.title)}</div><div class="muted">${escapeHtml([authorsOf(citer), citer.venue, citer.year].filter(part => part !== null && part !== "").join(" · "))}</div>${citer.influential ? "<span class=\"tag\">Influential</span> " : ""}${citer.selfCitation ? "<span class=\"tag\">Self-citation</span>" : ""}</td><td>${escapeHtml(countriesOf(citer))}</td><td class="muted">${[...citer.cites].map(i => `<div>${escapeHtml(publications[i].title)}</div>`).join("")}</td><td>${sentencesOf(citer)}</td>${number(citer.citedByCount)}</tr>`).join("\n")}
</tbody>
</table>
`);
}

export { citationsCsv, csv, publicationsCsv, tablesPage };

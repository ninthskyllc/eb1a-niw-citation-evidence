/**
 * The whole collection, from a Google Scholar author id to the publications,
 * the works citing them and the counts behind the citation map. A source that
 * fails leaves its part empty and a line in `problems`; only a profile that
 * cannot be read stops it.
 */

import type { Api } from "./api.ts";
import type { Citer, OpenAlexWork, S2Citation } from "./citing.ts";
import { duration, SetupError, SourceError } from "./api.ts";
import { BOOK_TYPES, bookOf, byBook, CitingWorks, countriesOf } from "./citing.ts";
import { countryName, doiKey, int, plainTitle, shortId, surnameKey, text, titleKey } from "./text.ts";

/** Publications looked up in OpenAlex, most cited first. */
const PLACED = 25;
/** The most-cited citing works OpenAlex is asked for, for each paper. */
const OPENALEX_PER_PAPER = 50;
const DOI_BATCH = 50;
/** Semantic Scholar's most citations a call. */
const S2_MAX_LIMIT = 1000;
const TOP_INSTITUTIONS = 20;
/** Pages of 200 of the citing books' records read for the map, at most. */
const MAX_BOOK_PAGES = 5;

const WORK_FIELDS = "id,doi,display_name,type,publication_year,cited_by_count,primary_location,authorships";
const S2_FIELDS = "contexts,isInfluential,title,year,venue,externalIds,citationCount,url,authors";

interface Publication {
  title: string;
  authors: string | null;
  venue: string | null;
  year: number | null;
  /** Google Scholar's count. */
  citations: number;
  scholarUrl: string | null;
  doi: string | null;
  openalexId: string | null;
  fieldWeightedImpact: number | null;
  fieldRank: "Top 1%" | "Top 10%" | null;
  s2Id: string | null;
  s2Citations: number | null;
  influentialCitations: number | null;
}

interface Count { name: string; count: number }

interface MapData {
  citingWorks: number;
  /** The publications whose citing works are counted. */
  publications: number;
  countries: Array<Count & { code: string }>;
  institutions: Array<Count & { country: string }>;
  /** How many institutions there are, or "200+" past what OpenAlex lists. */
  institutionsTotal: string;
  /** Records of books left out so that each book counts once. */
  bookRecordsLeftOut: number;
}

interface Collected {
  scholar: string;
  publications: Publication[];
  citing: Citer[];
  /** How many of the publications the citing works were read for. */
  papersRead: number;
  map: MapData | null;
  problems: string[];
}

interface CollectOptions {
  authorId: string;
  /** How many publications to read from the profile; SerpApi counts one search for each 100. */
  publications: number;
  /** How many of the most-cited papers to read the citing works of. */
  papers: number;
  /** How many citations to read from Semantic Scholar, over all the papers. */
  citations: number;
  pace: number;
  log: (line: string) => void;
}

interface Profile {
  error?: string;
  author?: { name?: string };
  cited_by?: { table?: Array<{ citations?: { all?: number } }> };
  articles?: Array<{ title?: string; link?: string; authors?: string; publication?: string; year?: string; citation_id?: string; cited_by?: { value?: number | null } }>;
  serpapi_pagination?: { next?: string };
}

interface PlacedWork extends OpenAlexWork {
  fwci?: number | null;
  citation_normalized_percentile?: { is_in_top_1_percent?: boolean; is_in_top_10_percent?: boolean } | null;
}

interface Page<T> { results?: T[]; meta?: { count?: number; next_cursor?: string | null }; group_by?: Array<{ key?: string; key_display_name?: string; count?: number }> }

async function collect(api: Api, options: CollectOptions): Promise<Collected> {
  const { log } = options;
  /** Why something is missing, and what. */
  const failures = new Map<string, string[]>();
  /** Runs one step that the rest can go on without. */
  async function attempt<T>(what: string, step: () => Promise<T>): Promise<T | null> {
    try {
      return await step();
    }
    catch (error) {
      if (!(error instanceof SourceError))
        throw error;
      failures.set(error.message, [...(failures.get(error.message) ?? []), what]);
      log(`    Skipped: ${error.message}`);
      return null;
    }
  }

  log("1. Google Scholar: the profile");
  const { scholar, publications, citations, failed } = await readProfile(api, options);
  if (failed !== null)
    failures.set(failed, [`your publications after the first ${publications.length}`]);
  log(`    ${scholar}: ${count(publications.length, "publication")} read; cited ${count(citations, "time")} in all.`);
  const surname = surnameKey(scholar);

  const toPlace = publications.slice(0, PLACED);
  log(`2. OpenAlex: ${toPlace.length === 1 ? "the publication" : `the ${toPlace.length} most-cited publications`}`);
  for (const publication of toPlace)
    await attempt(`the OpenAlex record of "${publication.title}"`, async () => place(api, publication, surname));
  const placed = toPlace.filter(publication => publication.openalexId !== null);
  log(`    ${placed.length} found.`);

  const papers = placed.filter(publication => publication.citations > 0).slice(0, options.papers);
  const works = new CitingWorks();
  if (papers.length > 0)
    log(`3. OpenAlex: who cites ${papers.length === 1 ? "it" : `the first ${papers.length} of them`}`);
  for (const paper of papers) {
    await attempt(`the most-cited works citing "${paper.title}"`, async () => {
      const answer = await api.json("OpenAlex", `/works?filter=cites:${paper.openalexId}&sort=cited_by_count:desc&per-page=${OPENALEX_PER_PAPER}&select=${WORK_FIELDS}`) as Page<OpenAlexWork>;
      for (const work of answer.results ?? [])
        works.addOpenAlex(work, publications.indexOf(paper));
    });
  }

  // Semantic Scholar is asked by DOI, which OpenAlex gives.
  const dois = [...new Set(placed.map(publication => publication.doi).filter(doi => doi !== null))];
  if (papers.length > 0 && dois.length > 0) {
    const requests = 1 + papers.filter(paper => paper.doi !== null).length;
    log("4. Semantic Scholar: the sentences where they are cited");
    log(`    Up to ${requests} requests, one every ${options.pace} seconds: about ${duration(requests * options.pace)}, longer when it is busy.`);
    await attempt("the influential citations of your publications, and every citing sentence", async () => {
      const answer = await api.json("Semantic Scholar", "/graph/v1/paper/batch?fields=title,citationCount,influentialCitationCount", { ids: dois.map(doi => `DOI:${doi}`) });
      for (const [i, paper] of (Array.isArray(answer) ? answer as Array<Record<string, unknown> | null> : []).entries()) {
        for (const publication of placed.filter(publication => publication.doi === dois[i])) {
          publication.s2Id = text(paper?.paperId);
          publication.s2Citations = int(paper?.citationCount);
          publication.influentialCitations = int(paper?.influentialCitationCount);
        }
      }
    });
  }
  const shares = s2Shares(papers, options.citations);
  for (const [i, paper] of [...shares.keys()].entries()) {
    log(`    ${i + 1} of ${shares.size}: "${paper.title}"`);
    await attempt(`the sentences citing "${paper.title}"`, async () => {
      const answer = await api.json("Semantic Scholar", `/graph/v1/paper/${encodeURIComponent(paper.s2Id!)}/citations?fields=${S2_FIELDS}&limit=${shares.get(paper)}`) as { data?: S2Citation[] | null };
      if (!Array.isArray(answer.data))
        throw new SourceError("Semantic Scholar does not give out this paper's citations");
      for (const citation of answer.data)
        works.addSemanticScholar(citation, publications.indexOf(paper));
    });
  }

  log("5. OpenAlex: the countries, and the citation map");
  const missing = works.withoutOpenAlex();
  for (let i = 0; i < missing.length; i += DOI_BATCH) {
    await attempt(`the countries of ${count(Math.min(DOI_BATCH, missing.length - i), "citing work")}`, async () => {
      const answer = await api.json("OpenAlex", `/works?filter=doi:${missing.slice(i, i + DOI_BATCH).map(encodeURIComponent).join("|")}&per-page=${DOI_BATCH}&select=${WORK_FIELDS}`) as Page<OpenAlexWork>;
      for (const work of answer.results ?? [])
        works.addOpenAlex(work, null);
    });
  }
  const citing = works.list({
    surname,
    dois: new Set(placed.map(publication => publication.doi).filter(doi => doi !== null)),
    openalexIds: new Set(placed.map(publication => publication.openalexId).filter(id => id !== null)),
    s2Ids: new Set(placed.map(publication => publication.s2Id).filter(id => id !== null)),
    titles: new Set(publications.map(publication => titleKey(publication.title)).filter(key => key !== "")),
  });
  log(`    ${count(citing.length, "citing work")}, ${citing.filter(citer => citer.sentences.size > 0).length} with the sentences where they cite.`);

  const map = placed.length === 0 ? null : await attempt("the citation map", async () => mapData(api, [...new Set(placed.map(publication => publication.openalexId!))]));
  if (map === null || map.countries.length === 0)
    log("    Nothing to draw: OpenAlex has no citing works with a known country.");
  else
    log(`    ${count(map.citingWorks, "citing work")} from ${count(map.countries.length, "country or region", "countries and regions")}.`);

  const problems = [...failures].map(([why, what]) => `${why}. Missing: ${what.slice(0, 3).join("; ")}${what.length > 3 ? `; and ${what.length - 3} more` : ""}.`);
  return { scholar, publications, citing, papersRead: papers.length, map: map === null || map.countries.length === 0 ? null : map, problems };
}

function count(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** The profile's publications, most cited first, 100 a search. */
async function readProfile(api: Api, options: CollectOptions): Promise<{ scholar: string; publications: Publication[]; citations: number; failed: string | null }> {
  const articles: NonNullable<Profile["articles"]> = [];
  let scholar = "";
  let citations = 0;
  let failed: string | null = null;
  for (let start = 0; start < options.publications; start += 100) {
    let page: Profile;
    try {
      page = await api.json("SerpApi", `/search.json?engine=google_scholar_author&author_id=${encodeURIComponent(options.authorId)}&hl=en&num=100${start === 0 ? "" : `&start=${start}`}`) as Profile;
    }
    catch (error) {
      if (!(error instanceof SourceError))
        throw error;
      if (start === 0)
        throw new SetupError(`The Google Scholar profile could not be read: ${error.message}. Try again later.`);
      failed = error.message;
      options.log(`    Skipped the rest of the profile: ${error.message}`);
      break;
    }
    if (start === 0 && text(page.author?.name) === null)
      throw new SetupError(`Google Scholar has no public profile with the id "${options.authorId}". Open your profile in a browser, check that it is public, and copy its address again.`);
    scholar ||= text(page.author?.name)!;
    citations ||= int(page.cited_by?.table?.[0]?.citations?.all) ?? 0;
    articles.push(...(page.articles ?? []));
    if (page.serpapi_pagination?.next === undefined)
      break;
  }
  const publications = articles.slice(0, options.publications).flatMap((article): Publication[] => {
    const title = plainTitle(article.title);
    if (title === null)
      return [];
    const id = text(article.citation_id);
    return [{
      title,
      authors: text(article.authors),
      // "Nature 521 (7553), 436-44, 2015" is in Nature.
      venue: text(article.publication?.replace(/[\s,]+\d.*$/, "")),
      year: int(article.year),
      citations: int(article.cited_by?.value) ?? 0,
      scholarUrl: id === null ? null : `https://scholar.google.com/citations?view_op=view_citation&hl=en&citation_for_view=${encodeURIComponent(id)}`,
      doi: null,
      openalexId: null,
      fieldWeightedImpact: null,
      fieldRank: null,
      s2Id: null,
      s2Citations: null,
      influentialCitations: null,
    }];
  });
  return { scholar, publications: publications.sort((a, b) => b.citations - a.citations), citations, failed };
}

/**
 * OpenAlex's record of a publication: the same title, the scholar among its
 * authors, and of those the nearest year, then the most cited (Google Scholar
 * merges a paper's versions, OpenAlex keeps them apart). No match is no
 * record, never a guess.
 */
async function place(api: Api, publication: Publication, surname: string | null): Promise<void> {
  // Punctuation and capital AND, OR and NOT mean something in a search.
  const words = publication.title.replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim().toLowerCase();
  if (words === "")
    return;
  const answer = await api.json("OpenAlex", `/works?filter=title_and_abstract.search:${encodeURIComponent(words)}&per-page=5&select=id,doi,display_name,publication_year,type,cited_by_count,fwci,citation_normalized_percentile,primary_location,authorships`) as Page<PlacedWork>;
  const away = (work: PlacedWork): number => publication.year === null ? 0 : Math.abs((int(work.publication_year) ?? 0) - publication.year);
  const work = (answer.results ?? [])
    .filter(work => titleKey(work.display_name) === titleKey(publication.title))
    .filter(work => surname === null ? away(work) <= 1 : (work.authorships ?? []).some(a => surnameKey(a.author?.display_name) === surname))
    .sort((a, b) => away(a) - away(b) || (int(b.cited_by_count) ?? 0) - (int(a.cited_by_count) ?? 0))[0];
  if (work === undefined)
    return;
  publication.openalexId = shortId(work.id);
  publication.doi = doiKey(work.doi);
  publication.venue = text(work.primary_location?.source?.display_name) ?? publication.venue;
  publication.fieldWeightedImpact = typeof work.fwci === "number" ? Math.round(work.fwci * 10) / 10 : null;
  const rank = work.citation_normalized_percentile;
  publication.fieldRank = rank?.is_in_top_1_percent === true ? "Top 1%" : rank?.is_in_top_10_percent === true ? "Top 10%" : null;
}

/**
 * The citations each paper asks Semantic Scholar for: all of them if it has
 * few, an equal share of what is left if not. Semantic Scholar lists them
 * newest first, so for a much-cited paper these are its latest.
 */
function s2Shares(papers: Publication[], rows: number): Map<Publication, number> {
  const shares = new Map<Publication, number>();
  const total = (paper: Publication): number => paper.s2Citations ?? paper.citations;
  const asking = papers.filter(paper => paper.s2Id !== null).sort((a, b) => total(a) - total(b));
  let left = rows;
  for (const [i, paper] of asking.entries()) {
    const share = Math.min(S2_MAX_LIMIT, total(paper), Math.floor(left / (asking.length - i)));
    if (share > 0)
      shares.set(paper, share);
    left -= share;
  }
  return shares;
}

/** OpenAlex's counts of every work citing these publications, by its authors' countries and institutions, one book counted once. */
async function mapData(api: Api, works: string[]): Promise<MapData> {
  const filter = `cites:${works.join("|")}`;
  const byCountry = await api.json("OpenAlex", `/works?filter=${filter}&group_by=authorships.countries`) as Page<never>;
  const byInstitution = await api.json("OpenAlex", `/works?filter=${filter}&group_by=authorships.institutions.id`) as Page<never>;

  const bookRecords: OpenAlexWork[] = [];
  let cursor: string | null = "*";
  for (let page = 0; cursor !== null && page < MAX_BOOK_PAGES; page += 1) {
    const answer = await api.json("OpenAlex", `/works?filter=${filter},type:${BOOK_TYPES.join("|")}&per-page=200&cursor=${encodeURIComponent(cursor)}&select=doi,type,authorships`) as Page<OpenAlexWork>;
    bookRecords.push(...(answer.results ?? []));
    cursor = (answer.results ?? []).length === 0 ? null : answer.meta?.next_cursor ?? null;
  }
  // How many times too many each country and institution was counted.
  const extra = new Map<string, number>();
  let bookRecordsLeftOut = 0;
  for (const [, records] of byBook(bookRecords, record => bookOf(doiKey(record.doi), text(record.type)), record => record.authorships?.[0]?.author?.display_name)) {
    // The book's own record, where it is there, is the one that counts.
    const kept = records.find(record => record.type === "book") ?? records[0];
    for (const record of records.filter(record => record !== kept)) {
      bookRecordsLeftOut += 1;
      const institutions = (record.authorships ?? []).flatMap(a => (a.institutions ?? []).map(i => shortId(i.id)));
      for (const key of new Set([...countriesOf(record), ...institutions]))
        extra.set(String(key), (extra.get(String(key)) ?? 0) + 1);
    }
  }

  const counts = (page: Page<never>, key: RegExp): Array<Count & { code: string }> => (page.group_by ?? [])
    .map((group) => {
      const code = shortId(group.key) ?? "";
      return { code, name: text(group.key_display_name) ?? code, count: (int(group.count) ?? 0) - (extra.get(code) ?? 0) };
    })
    .filter(group => key.test(group.code) && group.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const institutions = counts(byInstitution, /^I\d+$/);
  const top = institutions.slice(0, TOP_INSTITUTIONS);
  const places = new Map<string | null, string>();
  if (top.length > 0) {
    const answer = await api.json("OpenAlex", `/institutions?filter=openalex:${top.map(one => one.code).join("|")}&per-page=${TOP_INSTITUTIONS}&select=id,country_code`) as Page<{ id?: string; country_code?: string | null }>;
    for (const one of answer.results ?? []) {
      const code = text(one.country_code);
      if (code !== null)
        places.set(shortId(one.id), countryName(code));
    }
  }
  return {
    citingWorks: (int(byCountry.meta?.count) ?? 0) - bookRecordsLeftOut,
    publications: works.length,
    countries: counts(byCountry, /^[A-Z]{2}$/).map(one => ({ ...one, name: countryName(one.code) })),
    institutions: top.map(({ code, name, count }) => ({ name, count, country: places.get(code) ?? "" })),
    // OpenAlex answers at most 200 groups a call.
    institutionsTotal: (byInstitution.group_by ?? []).length >= 200 ? "200+" : String(institutions.length),
    bookRecordsLeftOut,
  };
}

export type { Collected, CollectOptions, Count, MapData, Publication };
export { collect, count };

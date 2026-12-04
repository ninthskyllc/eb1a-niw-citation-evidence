/**
 * The works citing the scholar, from OpenAlex and Semantic Scholar, merged
 * into one record per citing work: by DOI, then id, then title.
 *
 * OpenAlex has the citation graph and the authors' institutions and countries,
 * not the citing sentences; those come from Semantic Scholar alone.
 *
 * One book is one citing work. OpenAlex lists some books record by record, the
 * book, each chapter and each interview or foreword, every record with the
 * book's whole bibliography, so one book can stand as forty citing works.
 * Records it types as a book or a part of one, under one DOI stem (the book's
 * DOI, a chapter's with its last segment dropped: `10.1145/3617448.3617479` is
 * part of `10.1145/3617448`) and with the same first author, are merged. An
 * edited volume's chapters, by other authors, stay apart.
 */

import { doiKey, int, plainTitle, shortId, surnameKey, text, titleKey } from "./text.ts";

/** OpenAlex's types for a book and its parts: chapters, and the interviews, forewords and the like it types as editorial or paratext. */
const BOOK_TYPES = ["book", "book-chapter", "editorial", "paratext", "reference-entry", "other"];

interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  display_name?: string | null;
  type?: string | null;
  publication_year?: number | null;
  cited_by_count?: number | null;
  primary_location?: { source?: { display_name?: string | null } | null } | null;
  authorships?: Array<{ author?: { display_name?: string | null } | null; countries?: string[] | null; institutions?: Array<{ id?: string | null; country_code?: string | null }> | null }> | null;
}

interface S2Citation {
  contexts?: string[] | null;
  isInfluential?: boolean | null;
  citingPaper?: {
    paperId?: string | null;
    title?: string | null;
    year?: number | null;
    venue?: string | null;
    url?: string | null;
    citationCount?: number | null;
    externalIds?: Record<string, unknown> | null;
    authors?: Array<{ name?: string | null }> | null;
  } | null;
}

interface Citer {
  title: string;
  year: number | null;
  venue: string | null;
  authors: string[];
  countries: Set<string>;
  doi: string | null;
  /** OpenAlex's type of the work; null when only Semantic Scholar named it. */
  type: string | null;
  openalexId: string | null;
  s2Id: string | null;
  s2Url: string | null;
  citedByCount: number;
  /** The scholar's publications it cites, by their place in the list. */
  cites: Set<number>;
  /** The sentences where it cites them. */
  sentences: Set<string>;
  influential: boolean;
  selfCitation: boolean;
}

/** What tells a scholar's own works from the works of others. */
interface Own { surname: string | null; dois: Set<string>; openalexIds: Set<string>; s2Ids: Set<string>; titles: Set<string> }

/** The DOI of the book a record is, or is a part of; null for any other work, or one with no DOI. */
function bookOf(doi: string | null, type: string | null): string | null {
  if (doi === null || type === null || !BOOK_TYPES.includes(type))
    return null;
  return type === "book" ? doi : /^(10\.\d{4,9}\/.+)[._-][^._/-]+$/.exec(doi)?.[1] ?? null;
}

class CitingWorks {
  readonly #citers: Citer[] = [];
  readonly #byId = new Map<string, Citer>();
  readonly #byTitle = new Map<string, Citer>();

  /** The citing works OpenAlex has not described yet, by DOI. */
  withoutOpenAlex(): string[] {
    return this.#citers.filter(citer => citer.openalexId === null && citer.doi !== null && !/[,|]/.test(citer.doi)).map(citer => citer.doi!);
  }

  /** A work citing the publication at `cited`; or, with null, more about a work already here, and nothing for one that is not. */
  addOpenAlex(work: OpenAlexWork, cited: number | null): void {
    const openalexId = shortId(work.id);
    const title = plainTitle(work.display_name);
    const doi = doiKey(work.doi);
    if (openalexId === null || title === null || (cited === null && !this.#byId.has(`doi ${doi}`)))
      return;
    const citer = this.#get(title, int(work.publication_year), doi, `openalex ${openalexId}`);
    citer.openalexId = openalexId;
    citer.type = text(work.type) ?? citer.type;
    citer.venue = text(work.primary_location?.source?.display_name) ?? citer.venue;
    citer.citedByCount = Math.max(citer.citedByCount, int(work.cited_by_count) ?? 0);
    const authors = (work.authorships ?? []).map(a => text(a.author?.display_name)).filter(name => name !== null);
    if (authors.length > 0)
      citer.authors = authors;
    for (const code of countriesOf(work))
      citer.countries.add(code);
    if (cited !== null)
      citer.cites.add(cited);
  }

  addSemanticScholar(citation: S2Citation, cited: number): void {
    const paper = citation.citingPaper;
    const s2Id = text(paper?.paperId);
    const title = plainTitle(paper?.title);
    if (paper === null || paper === undefined || s2Id === null || title === null)
      return;
    const citer = this.#get(title, int(paper.year), doiKey(paper.externalIds?.DOI), `s2 ${s2Id}`);
    citer.s2Id = s2Id;
    citer.s2Url = text(paper.url);
    citer.venue ??= text(paper.venue);
    citer.citedByCount = Math.max(citer.citedByCount, int(paper.citationCount) ?? 0);
    if (citer.authors.length === 0)
      citer.authors = (paper.authors ?? []).map(a => text(a.name)).filter(name => name !== null);
    citer.cites.add(cited);
    for (const sentence of (citation.contexts ?? []).map(text)) {
      if (sentence !== null)
        citer.sentences.add(sentence);
    }
    citer.influential ||= citation.isInfluential === true;
  }

  /**
   * The citing works, most relevant first: the influential, then those with
   * sentences, then the most cited, self-citations last. The scholar's own
   * listed publications are left out; a work with their surname among its
   * authors is marked as a self-citation.
   */
  list(own: Own): Citer[] {
    return this.#withoutBookParts()
      .filter(citer => citer.cites.size > 0 && !isOwn(citer, own))
      .map(citer => ({ ...citer, selfCitation: own.surname !== null && citer.authors.some(name => surnameKey(name) === own.surname) }))
      .sort((a, b) => Number(a.selfCitation) - Number(b.selfCitation)
        || Number(b.influential) - Number(a.influential)
        || Number(b.sentences.size > 0) - Number(a.sentences.size > 0)
        || b.citedByCount - a.citedByCount);
  }

  /** The record of a work, found by its DOI, its id in one source or its title, or made. */
  #get(title: string, year: number | null, doi: string | null, id: string): Citer {
    const key = titleKey(title);
    let citer = (doi === null ? undefined : this.#byId.get(`doi ${doi}`)) ?? this.#byId.get(id);
    if (citer === undefined && key.length >= 12) {
      // The same title a year apart is one work's preprint and its publication; further apart, two works.
      const same = this.#byTitle.get(key);
      if (same !== undefined && (same.year === null || year === null || Math.abs(same.year - year) <= 1))
        citer = same;
    }
    if (citer === undefined) {
      citer = { title, year: null, venue: null, authors: [], countries: new Set(), doi: null, type: null, openalexId: null, s2Id: null, s2Url: null, citedByCount: 0, cites: new Set(), sentences: new Set(), influential: false, selfCitation: false };
      this.#citers.push(citer);
    }
    citer.year ??= year;
    citer.doi ??= doi;
    this.#byId.set(id, citer);
    if (doi !== null)
      this.#byId.set(`doi ${doi}`, citer);
    if (key.length >= 12 && !this.#byTitle.has(key))
      this.#byTitle.set(key, citer);
    return citer;
  }

  #withoutBookParts(): Citer[] {
    const parts = new Set<Citer>();
    for (const [book, records] of byBook(this.#citers, citer => bookOf(citer.doi, citer.type), citer => citer.authors[0])) {
      const kept = records.find(record => record.type === "book" && record.doi === book)
        ?? records.reduce((most, record) => record.citedByCount > most.citedByCount ? record : most);
      for (const record of records.filter(record => record !== kept)) {
        parts.add(record);
        kept.citedByCount = Math.max(kept.citedByCount, record.citedByCount);
        kept.cites = kept.cites.union(record.cites);
        kept.countries = kept.countries.union(record.countries);
        kept.sentences = kept.sentences.union(record.sentences);
        kept.influential ||= record.influential;
      }
    }
    return this.#citers.filter(citer => !parts.has(citer));
  }
}

/** The books that stand as several records by one first author, each with its DOI and records. */
function byBook<T>(records: readonly T[], book: (record: T) => string | null, firstAuthor: (record: T) => string | null | undefined): Array<[string, T[]]> {
  const groups = new Map<string, [string, T[]]>();
  for (const record of records) {
    const doi = book(record);
    const author = titleKey(firstAuthor(record));
    if (doi === null || author === "")
      continue;
    const group = groups.get(`${doi}\n${author}`);
    if (group === undefined)
      groups.set(`${doi}\n${author}`, [doi, [record]]);
    else
      group[1].push(record);
  }
  return [...groups.values()].filter(([, group]) => group.length > 1);
}

/** The countries of a work's authors' institutions, as two-letter codes. */
function countriesOf(work: OpenAlexWork): Set<string> {
  const codes = (work.authorships ?? []).flatMap(a => [...(a.countries ?? []), ...(a.institutions ?? []).map(i => i.country_code ?? "")]);
  return new Set(codes.map(code => code.toUpperCase()).filter(code => /^[A-Z]{2}$/.test(code)));
}

function isOwn(citer: Citer, own: Own): boolean {
  return (citer.doi !== null && own.dois.has(citer.doi))
    || (citer.openalexId !== null && own.openalexIds.has(citer.openalexId))
    || (citer.s2Id !== null && own.s2Ids.has(citer.s2Id))
    || own.titles.has(titleKey(citer.title));
}

export type { Citer, OpenAlexWork, Own, S2Citation };
export { BOOK_TYPES, bookOf, byBook, CitingWorks, countriesOf };

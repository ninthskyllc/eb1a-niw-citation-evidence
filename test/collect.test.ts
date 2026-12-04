/* eslint-disable test/no-import-node-test, ts/no-floating-promises -- Node's own test runner, so there is nothing to install. */
/**
 * The whole tool against made-up APIs: no network, no keys, no real person.
 * Run with `npm test`.
 */

import type { ApiOptions, Keys } from "../src/api.ts";
import type { CollectOptions } from "../src/collect.ts";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { Api, SetupError } from "../src/api.ts";
import { collect } from "../src/collect.ts";
import { binsOf } from "../src/map.ts";
import { authorIdOf } from "../src/profile.ts";
import { csv } from "../src/tables.ts";
import { write } from "../src/write.ts";

const KEYS: Keys = { serpapi: "secret-serpapi-key", openalex: "secret-openalex-key", semanticScholar: "" };
const folders: string[] = [];
after(() => folders.forEach(folder => rmSync(folder, { recursive: true, force: true })));
function folder(): string {
  folders.push(mkdtempSync(join(tmpdir(), "citation-evidence-")));
  return folders.at(-1)!;
}

type Reply = { status?: number; headers?: Record<string, string>; body?: unknown } | Error;

/** An author "Ada Example" with two papers; one is cited by others, by herself, and by a book in three records. */
function answer(url: URL): Reply {
  const author = (name: string, country?: string, institution?: string): unknown => ({ author: { display_name: name }, countries: country === undefined ? [] : [country], institutions: institution === undefined ? [] : [{ id: `https://openalex.org/${institution}`, country_code: country }] });
  const filter = url.searchParams.get("filter") ?? "";
  if (url.hostname === "serpapi.com") {
    return { body: {
      search_metadata: { url: `https://serpapi.com/search?api_key=${KEYS.serpapi}` },
      author: { name: "Ada Example, PhD" },
      articles: [
        { title: "A theory of <i>examples</i>", authors: "A Example, B Other", publication: "Journal of Examples 12 (3), 4-5, 2015", year: "2015", citation_id: "x:1", cited_by: { value: 7 } },
        { title: "=HYPERLINK(\"http://example.com\")", authors: "A Example", publication: "", year: "", citation_id: "x:2", cited_by: {} },
      ],
    } };
  }
  if (url.hostname === "api.openalex.org") {
    if (filter.startsWith("title_and_abstract.search:a theory of examples")) {
      return { body: { results: [
        { id: "https://openalex.org/W9", display_name: "A theory of examples", publication_year: 2015, authorships: [author("Someone Else")] },
        { id: "https://openalex.org/W1", doi: "https://doi.org/10.1000/Theory", display_name: "A Theory of Examples", publication_year: 2015, fwci: 8.04, citation_normalized_percentile: { is_in_top_1_percent: false, is_in_top_10_percent: true }, primary_location: { source: { display_name: "J. Examples" } }, authorships: [author("Ada Example")] },
      ] } };
    }
    if (url.searchParams.get("group_by") === "authorships.countries")
      return { body: { meta: { count: 8 }, group_by: [{ key: "https://openalex.org/countries/US", count: 5 }, { key: "https://openalex.org/countries/SG", count: 1 }, { key: "https://openalex.org/countries/DE", count: 3 }] } };
    if (url.searchParams.get("group_by") === "authorships.institutions.id")
      return { body: { group_by: [{ key: "https://openalex.org/I1", key_display_name: "Institute of <script>alert(1)</script>", count: 5 }] } };
    if (url.pathname === "/institutions")
      return { body: { results: [{ id: "https://openalex.org/I1", country_code: "US" }] } };
    const chapters = [1, 2, 3].map(n => ({ id: `https://openalex.org/W5${n}`, doi: `https://doi.org/10.1000/book.${n}`, type: "book-chapter", display_name: `Chapter number ${n} of a book`, publication_year: 2020, cited_by_count: n, authorships: [author("Book Writer", "DE")] }));
    if (filter.includes(",type:"))
      return { body: { results: chapters, meta: { next_cursor: null } } };
    if (filter === "cites:W1") {
      return { body: { results: [
        ...chapters,
        { id: "https://openalex.org/W2", doi: "https://doi.org/10.1000/two", type: "article", display_name: "Examples <b>reconsidered</b> <img src=x onerror=alert(1)>", publication_year: 2018, cited_by_count: 40, authorships: [author("Cy Citer", "US")] },
        { id: "https://openalex.org/W3", type: "article", display_name: "More examples of my own", publication_year: 2019, cited_by_count: 90, authorships: [author("Ada Example", "SG")] },
        { id: "https://openalex.org/W1", doi: "https://doi.org/10.1000/theory", display_name: "A Theory of Examples", publication_year: 2015, authorships: [author("Ada Example")] },
      ] } };
    }
    if (filter.startsWith("doi:"))
      return { body: { results: [{ id: "https://openalex.org/W4", doi: "https://doi.org/10.1000/four", type: "article", display_name: "Known to Semantic Scholar alone", publication_year: 2021, authorships: [author("Dee Four", "JP")] }] } };
    return { body: { results: [] } };
  }
  if (url.pathname.endsWith("/batch"))
    return { body: [{ paperId: "s1", citationCount: 7, influentialCitationCount: 2 }] };
  return { body: { data: [
    { isInfluential: true, contexts: ["We build on <Example> et al. [3]."], citingPaper: { paperId: "s4", title: "Known to Semantic Scholar alone", year: 2021, externalIds: { DOI: "10.1000/FOUR" }, authors: [{ name: "D. Four" }] } },
    { isInfluential: false, contexts: ["As shown before [1].", "And again [1]."], citingPaper: { paperId: "s2", title: "Examples reconsidered", year: 2018, externalIds: { DOI: "10.1000/two" }, authors: [{ name: "C. Citer" }] } },
  ] } };
}

interface Run { api: Api; options: CollectOptions; asked: string[]; waits: number[]; lines: string[] }

function setUp(reply: (url: URL, n: number) => Reply = answer, more: Partial<ApiOptions> = {}): Run {
  const asked: string[] = [];
  const waits: number[] = [];
  const lines: string[] = [];
  const log = (line: string): unknown => lines.push(line);
  const api = new Api({
    keys: KEYS,
    cache: folder(),
    pace: 0,
    log,
    sleep: async ms => waits.push(ms),
    fetch: async (url) => {
      asked.push(`${url.hostname}${url.pathname}`);
      const given = reply(url, asked.length);
      if (given instanceof Error)
        throw given;
      return new Response(JSON.stringify(given.body ?? {}), { status: given.status ?? 200, headers: given.headers });
    },
    ...more,
  });
  return { api, options: { authorId: "ABCDEFGHIJKL", publications: 500, papers: 10, citations: 1000, pace: 0, log }, asked, waits, lines };
}

it("collects, merges, marks and counts", async () => {
  const { api, options, asked } = setUp();
  const result = await collect(api, options);
  assert.deepEqual(result.problems, []);
  assert.equal(asked.filter(host => host.startsWith("serpapi.com")).length, 1);

  const [paper, odd] = result.publications;
  assert.equal(paper.title, "A theory of examples");
  assert.deepEqual([paper.openalexId, paper.doi, paper.fieldWeightedImpact, paper.fieldRank, paper.influentialCitations], ["W1", "10.1000/theory", 8, "Top 10%", 2]);
  assert.equal(odd.openalexId, null);

  // The influential, the one with sentences, the book once, then her own; never the cited paper itself.
  assert.deepEqual(result.citing.map(citer => [citer.title, citer.selfCitation]), [
    ["Known to Semantic Scholar alone", false],
    ["Examples reconsidered", false],
    ["Chapter number 3 of a book", false],
    ["More examples of my own", true],
  ]);
  assert.deepEqual([...result.citing[0].countries], ["JP"]);
  assert.equal(result.citing[1].sentences.size, 2);

  // Two of the book's three records are taken off the total and off Germany.
  assert.equal(result.map?.citingWorks, 6);
  assert.deepEqual(result.map?.countries.map(one => [one.code, one.count]), [["US", 5], ["DE", 1], ["SG", 1]]);
});

it("writes files that are safe to open, and no key anywhere", async () => {
  const cache = folder();
  const { api, options, lines } = setUp(answer, { cache });
  const results = folder();
  const { folder: written, files } = write(await collect(api, options), results, "ABCDEFGHIJKL");
  assert.deepEqual(files.map(([name]) => name), ["citation-map.html", "tables.html", "publications.csv", "citations.csv"]);
  const read = (name: string): string => readFileSync(join(written, name), "utf8");
  for (const name of ["citation-map.html", "tables.html"]) {
    assert.doesNotMatch(read(name), /<script|<img/);
    assert.doesNotMatch(read(name), /undefined|NaN|\[object/);
  }
  assert.match(read("tables.html"), /We build on &#60;Example&#62; et al\./);
  assert.match(read("publications.csv"), /^\uFEFF"Paper"/);
  assert.match(read("publications.csv"), /"'=HYPERLINK\(""http/);
  const everything = [...files.map(([name]) => read(name)), ...readdirSync(cache).map(name => readFileSync(join(cache, name), "utf8")), ...lines].join("\n");
  assert.doesNotMatch(everything, /secret-/);
});

it("a second run asks for nothing again", async () => {
  const cache = folder();
  const first = setUp(answer, { cache });
  await collect(first.api, first.options);
  const second = setUp(answer, { cache });
  const result = await collect(second.api, second.options);
  assert.deepEqual(second.asked, []);
  assert.equal(result.citing.length, 4);
});

it("tries again when refused, as long as Retry-After says, within bounds", async () => {
  let refused = false;
  const { api, options, waits, lines } = setUp((url) => {
    if (refused || url.hostname !== "api.semanticscholar.org")
      return answer(url);
    refused = true;
    return { status: 429, headers: { "retry-after": "500" } };
  });
  const result = await collect(api, options);
  assert.deepEqual(result.problems, []);
  assert.equal(api.calls["Semantic Scholar"].retries, 1);
  assert.deepEqual(waits, [120_000]);
  assert.match(lines.join("\n"), /Semantic Scholar is busy \(429\)\. Trying again in 120 seconds/);

  const unsteady = setUp((url, n) => n === 1 ? new TypeError("fetch failed") : n === 2 ? { status: 503 } : answer(url));
  await collect(unsteady.api, unsteady.options);
  assert.deepEqual(unsteady.waits, [6000, 12_000]);
});

it("paces Semantic Scholar", async () => {
  const { api, options, waits } = setUp(answer, { pace: 30 });
  await collect(api, options);
  assert.equal(waits.length, 1);
  assert.ok(waits[0] > 29_000 && waits[0] <= 30_000);
});

it("goes on without a source that keeps failing, and says what is missing", async () => {
  const { api, options } = setUp(url => url.hostname === "api.semanticscholar.org" ? { status: 429 } : answer(url));
  const result = await collect(api, options);
  assert.equal(api.calls["Semantic Scholar"].sent, 8);
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0], /Semantic Scholar is busy \(429\), 8 times in a row\. Missing: .*every citing sentence/);
  assert.equal(result.citing.length, 3);
  assert.notEqual(result.map, null);
});

it("a profile with no citations, and one OpenAlex does not know", async () => {
  const { api, options } = setUp(url => url.hostname === "serpapi.com"
    ? { body: { author: { name: "New Scholar" }, articles: [{ title: "First paper", year: "2026" }] } }
    : { body: { results: [], group_by: [], meta: { count: 0 } } });
  const result = await collect(api, options);
  assert.deepEqual([result.publications.length, result.citing.length, result.map, result.problems.length], [1, 0, null, 0]);
  assert.deepEqual(write(result, folder(), "ABCDEFGHIJKL").files.map(([name]) => name), ["tables.html", "publications.csv", "citations.csv"]);
});

it("stops, and says why, for a wrong key, no searches left and no such profile", async () => {
  const replies: Array<[Reply, RegExp]> = [
    [{ status: 401, body: { error: "Invalid API key." } }, /SerpApi refused your key.*https:\/\/serpapi\.com\/manage-api-key/],
    [{ status: 429, body: { error: "Your account has run out of searches." } }, /no searches left/],
    [{ body: { error: "Google Scholar Author hasn't returned any results for this query." } }, /no public profile/],
  ];
  for (const [reply, message] of replies) {
    const { api, options, asked } = setUp(() => reply);
    await assert.rejects(async () => collect(api, options), (error: Error) => error instanceof SetupError && message.test(error.message));
    assert.equal(asked.length, 1);
  }
});

it("reads profile links", () => {
  for (const link of ["https://scholar.google.com/citations?user=qc6CJjYAAAAJ&hl=en", "scholar.google.co.uk/citations?hl=zh-CN&user=qc6CJjYAAAAJ", " qc6CJjYAAAAJ "])
    assert.equal(authorIdOf(link), "qc6CJjYAAAAJ");
  for (const link of ["https://scholar.google.com/scholar?q=einstein", "https://example.com/citations?user=qc6CJjYAAAAJ", "Albert Einstein", "https://scholar.google.com.evil.example/"])
    assert.throws(() => authorIdOf(link), SetupError);
});

it("csv cells and map bins", () => {
  assert.equal(csv([["a \"b\"", 1, null, "+1", "-x", "@y", " =z", "plain"]]), "﻿\"a \"\"b\"\"\",1,,\"'+1\",\"'-x\",\"'@y\",\"' =z\",\"plain\"\r\n");
  assert.deepEqual(binsOf(1).map(bin => [bin.from, bin.to]), [[1, 1]]);
  const bins = binsOf(5000);
  assert.equal(bins.length, 5);
  assert.equal(bins.at(-1)?.to, 5000);
});

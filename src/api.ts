/**
 * The three public APIs: Google Scholar through SerpApi, OpenAlex, and
 * Semantic Scholar. One call at a time, each answer saved on disk, so that a
 * second run asks only for what is missing. A refused or failed call is tried
 * again, waiting longer each time, and Semantic Scholar is asked slowly.
 *
 * Keys go out with the requests and nowhere else: they are taken out of every
 * answer before it is saved, and no message holds a request's address.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pkg from "../package.json" with { type: "json" };

type Source = "SerpApi" | "OpenAlex" | "Semantic Scholar";

interface Keys { serpapi: string; openalex: string; semanticScholar: string }

interface ApiOptions {
  keys: Keys;
  /** The folder the answers are saved in. */
  cache: string;
  /** Ask again even for what is saved. */
  refresh?: boolean;
  /** Seconds between two Semantic Scholar requests. */
  pace: number;
  log: (line: string) => void;
  /** Given by the tests alone. */
  fetch?: (url: URL, init: RequestInit) => Promise<Response>;
  sleep?: (ms: number) => Promise<unknown>;
}

const HOSTS: Record<Source, string> = {
  "SerpApi": "https://serpapi.com",
  "OpenAlex": "https://api.openalex.org",
  "Semantic Scholar": "https://api.semanticscholar.org",
};

/** Each key's name, and where to get it. */
const KEY_PAGES: Record<Source, string> = {
  "SerpApi": "SERPAPI_API_KEY, from https://serpapi.com/manage-api-key",
  "OpenAlex": "OPENALEX_API_KEY, from https://openalex.org/settings/api-key",
  "Semantic Scholar": "SEMANTIC_SCHOLAR_API_KEY, which may also be left empty",
};

const MAX_ATTEMPTS = 8;
/** The longest wait between two attempts, in seconds. */
const MAX_WAIT = 120;
/** A source that says to come back later than this, in seconds, is not asked again in this run. */
const TOO_LONG = 900;
/** Calls in a row that failed every attempt before a source is not asked again in this run. */
const MAX_FAILED = 2;

/** Nothing can go on: a key is missing or refused, or the profile is not there. The message is for the scholar. */
class SetupError extends Error {}
/** One call did not work, and the rest can go on without it. The message is for the scholar. */
class SourceError extends Error {}

class Api {
  /** Requests sent, how many of them were tries again, and answers read from disk instead. */
  readonly calls: Record<Source, { sent: number; retries: number; saved: number }> = {
    "SerpApi": { sent: 0, retries: 0, saved: 0 },
    "OpenAlex": { sent: 0, retries: 0, saved: 0 },
    "Semantic Scholar": { sent: 0, retries: 0, saved: 0 },
  };

  readonly #options: ApiOptions;
  readonly #sleep: (ms: number) => Promise<unknown>;
  /** Why a source is not asked again in this run. */
  readonly #stopped = new Map<Source, string>();
  readonly #failed = new Map<Source, number>();
  #nextSemanticScholar = 0;

  constructor(options: ApiOptions) {
    this.#options = options;
    this.#sleep = options.sleep ?? (async ms => delay(ms));
  }

  /** One answer, from disk or from the source. `path` starts with / and holds no key; with `body` it is a POST. */
  async json(source: Source, path: string, body?: unknown): Promise<unknown> {
    const { cache, refresh } = this.#options;
    const file = join(cache, `${createHash("sha256").update(JSON.stringify([source, path, body ?? null])).digest("hex").slice(0, 32)}.json`);
    const saved = refresh === true ? undefined : readSaved(file);
    if (saved !== undefined) {
      this.calls[source].saved += 1;
      return saved;
    }
    const stopped = this.#stopped.get(source);
    if (stopped !== undefined)
      throw new SourceError(stopped);

    const answer = await this.#request(source, path, body);
    // SerpApi answers 200 with an error when Google Scholar shows nothing: not worth keeping.
    if (typeof (answer as { error?: unknown } | null)?.error !== "string") {
      mkdirSync(cache, { recursive: true });
      writeFileSync(`${file}.part`, JSON.stringify({ source, path, saved_at: new Date().toISOString(), answer }));
      renameSync(`${file}.part`, file);
    }
    return answer;
  }

  async #request(source: Source, path: string, body: unknown): Promise<unknown> {
    const { keys, log, pace } = this.#options;
    const url = new URL(path, HOSTS[source]);
    const headers: Record<string, string> = { "accept": "application/json", "user-agent": `${pkg.name}/${pkg.version}` };
    if (source === "SerpApi")
      url.searchParams.set("api_key", keys.serpapi);
    if (source === "OpenAlex")
      headers.authorization = `Bearer ${keys.openalex}`;
    if (source === "Semantic Scholar" && keys.semanticScholar !== "")
      headers["x-api-key"] = keys.semanticScholar;
    if (body !== undefined)
      headers["content-type"] = "application/json";

    for (let attempt = 1; ; attempt += 1) {
      if (source === "Semantic Scholar") {
        const wait = this.#nextSemanticScholar - Date.now();
        if (wait > 0)
          await this.#sleep(wait);
        this.#nextSemanticScholar = Date.now() + pace * 1000;
      }
      this.calls[source].sent += 1;
      if (attempt > 1)
        this.calls[source].retries += 1;

      let reason: string;
      let after: number | null = null;
      try {
        const response = await (this.#options.fetch ?? fetch)(url, {
          method: body === undefined ? "GET" : "POST",
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(90_000),
        });
        const answer = parse(withoutKeys(await response.text(), keys));
        if (response.ok && answer !== undefined) {
          this.#failed.delete(source);
          return answer;
        }
        refuse(source, response.status, messageOf(answer), keys);
        reason = response.status === 429 ? "is busy (429)" : response.ok ? "sent an answer that was cut short" : `had an error (${response.status})`;
        after = retryAfter(response.headers.get("retry-after"));
      }
      catch (error) {
        if (error instanceof SetupError || error instanceof SourceError)
          throw error;
        // Never the error's own text: it may name the address, which holds a key.
        reason = error instanceof Error && error.name === "TimeoutError" ? "did not answer in time" : "could not be reached";
      }

      if (after !== null && after > TOO_LONG) {
        this.#stopped.set(source, `${source} ${reason} and says to come back in ${duration(after)}`);
        throw new SourceError(this.#stopped.get(source));
      }
      if (attempt >= MAX_ATTEMPTS) {
        const failed = (this.#failed.get(source) ?? 0) + 1;
        this.#failed.set(source, failed);
        if (failed >= MAX_FAILED)
          this.#stopped.set(source, `${source} kept failing, so it was not asked`);
        throw new SourceError(`${source} ${reason}, ${MAX_ATTEMPTS} times in a row`);
      }
      const backoff = Math.min(MAX_WAIT, after ?? 3 * 2 ** attempt);
      const seconds = source === "Semantic Scholar" ? Math.max(backoff, (this.#nextSemanticScholar - Date.now()) / 1000) : backoff;
      log(`    ${source} ${reason}. Trying again in ${Math.ceil(seconds)} seconds (try ${attempt + 1} of ${MAX_ATTEMPTS}).`);
      await this.#sleep(backoff * 1000);
    }
  }
}

/** Throws for an answer that trying again cannot change. */
function refuse(source: Source, status: number, message: string, keys: Keys): void {
  const said = message === "" ? "" : ` It said: ${message}`;
  if ((status === 401 || status === 403) && (source !== "Semantic Scholar" || keys.semanticScholar !== ""))
    throw new SetupError(`${source} refused your key. Check it in the .env file (${KEY_PAGES[source]}).${said}`);
  if (source === "SerpApi" && /run out of searches/i.test(message))
    throw new SetupError("Your SerpApi account has no searches left this month (https://serpapi.com/dashboard).");
  if (status >= 400 && status < 500 && status !== 429 && status !== 408)
    throw new SourceError(`${source} answered ${status}.${said}`);
}

function readSaved(file: string): unknown {
  try {
    return (JSON.parse(readFileSync(file, "utf8")) as { answer?: unknown }).answer;
  }
  catch {
    return undefined;
  }
}

function parse(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  }
  catch {
    return undefined;
  }
}

function withoutKeys(value: string, keys: Keys): string {
  return Object.values(keys as unknown as Record<string, string>).filter(key => key !== "").reduce((clean, key) => clean.replaceAll(key, "[key]"), value);
}

function messageOf(answer: unknown): string {
  const { error, message } = (answer ?? {}) as { error?: unknown; message?: unknown };
  return [error, message].filter(part => typeof part === "string").join(": ").replace(/\s+/g, " ").slice(0, 160);
}

/** Retry-After in seconds, whether it was a number or a date. */
function retryAfter(value: string | null): number | null {
  if (value === null || value.trim() === "")
    return null;
  const seconds = Number.isNaN(Number(value)) ? (Date.parse(value) - Date.now()) / 1000 : Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

function duration(seconds: number): string {
  if (seconds < 90)
    return `${Math.round(seconds)} seconds`;
  const minutes = Math.round(seconds / 60);
  return minutes < 90 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`;
}

export type { ApiOptions, Keys, Source };
export { Api, duration, KEY_PAGES, SetupError, SourceError };

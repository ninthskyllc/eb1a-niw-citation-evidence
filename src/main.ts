/** The command a scholar runs: `node collect.js "<their Google Scholar profile link>"`. */

import type { Keys } from "./api.ts";
import { existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Api, duration, KEY_PAGES, SetupError } from "./api.ts";
import { collect } from "./collect.ts";
import { authorIdOf } from "./profile.ts";
import { write } from "./write.ts";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const USAGE = `usage: node collect.js "<Google Scholar profile link>"

  --papers <n>         read the works citing your <n> most-cited papers (default 10, at most 25)
  --citations <n>      citations to read from Semantic Scholar, over all the papers (default 1000)
  --publications <n>   publications to read from the profile (default 500); SerpApi counts one search for each 100
  --pace <seconds>     the time between two Semantic Scholar requests (default 30)
  --refresh            ask the sources again, also for what earlier runs saved
  --help               show this`;

function positive(name: string, value: string): number {
  const n = Number(value);
  if (!(n > 0) || (name !== "pace" && !Number.isInteger(n)))
    throw new SetupError(`--${name} takes a number above 0.`);
  return n;
}

/** The keys, from the environment or the .env file beside collect.js. */
function readKeys(): Keys {
  const file = join(ROOT, ".env");
  if (existsSync(file))
    process.loadEnvFile(file);
  const key = (name: string): string => (process.env[name] ?? "").trim();
  const keys = { serpapi: key("SERPAPI_API_KEY"), openalex: key("OPENALEX_API_KEY"), semanticScholar: key("SEMANTIC_SCHOLAR_API_KEY") };
  const missing = [keys.serpapi === "" ? KEY_PAGES.SerpApi : "", keys.openalex === "" ? KEY_PAGES.OpenAlex : ""].filter(line => line !== "");
  if (missing.length > 0)
    throw new SetupError(`Missing ${missing.length === 1 ? "a key" : "two keys"}, free to get:\n  ${missing.join("\n  ")}\nPut ${missing.length === 1 ? "it" : "them"} in a file named .env in ${ROOT} (copy env.example to start).`);
  return keys;
}

function log(line: string): void {
  process.stdout.write(`${line}\n`);
}

async function run(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      papers: { type: "string", default: "10" },
      citations: { type: "string", default: "1000" },
      publications: { type: "string", default: "500" },
      pace: { type: "string", default: "30" },
      refresh: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    log(USAGE);
    return;
  }
  const options = {
    papers: positive("papers", values.papers),
    citations: positive("citations", values.citations),
    publications: positive("publications", values.publications),
    pace: positive("pace", values.pace),
  };
  let profile = positionals[0] ?? "";
  // A wrong link is said before a missing key.
  if (profile !== "")
    authorIdOf(profile);
  const keys = readKeys();
  if (profile === "" && process.stdin.isTTY) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    profile = await prompt.question("Paste the link of your Google Scholar profile: ");
    prompt.close();
  }
  if (profile.trim() === "")
    throw new SetupError(USAGE);
  const authorId = authorIdOf(profile);

  const started = Date.now();
  const api = new Api({ keys, cache: join(ROOT, "cache"), refresh: values.refresh, pace: options.pace, log });
  const result = await collect(api, { authorId, ...options, log });
  const { folder, files } = write(result, join(ROOT, "results"), authorId);

  const calls = api.calls;
  log(`\nDone in ${duration((Date.now() - started) / 1000)}. SerpApi searches: ${calls.SerpApi.sent}. Requests to OpenAlex: ${calls.OpenAlex.sent}; to Semantic Scholar: ${calls["Semantic Scholar"].sent}, ${calls["Semantic Scholar"].retries} of them tries again.`);
  if (result.problems.length > 0)
    log(`\nSome of it is missing. Run the same command again to get it: what came back is saved.\n${result.problems.map(problem => `  - ${problem}`).join("\n")}`);
  log(`\nOpen these, in ${relative(process.cwd(), folder) || "."}:\n${files.map(([name, what]) => `  ${name.padEnd(20)}${what}`).join("\n")}`);
}

run().catch((error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  if (error instanceof SetupError)
    console.error(error.message);
  else if (typeof code === "string" && code.startsWith("ERR_PARSE_ARGS"))
    console.error(`${(error as Error).message}\n\n${USAGE}`);
  else if (code === "EBUSY" || code === "EPERM" || code === "EACCES")
    console.error("A file could not be written. If one of the results is open in Excel, close it and run this again.");
  else
    console.error("Something went wrong that this tool did not expect:", error);
  process.exitCode = 1;
});

import type { Collected } from "./collect.ts";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mapPage } from "./map.ts";
import { citationsCsv, publicationsCsv, tablesPage } from "./tables.ts";

/** Writes the results into a folder named for the scholar; answers the folder, and each file with what it is. */
function write(result: Collected, results: string, authorId: string): { folder: string; files: Array<[string, string]> } {
  const name = result.scholar.replace(/[^\p{L}\p{N}\p{M} -]/gu, "").trim().slice(0, 80);
  const folder = join(results, `${name} ${authorId}`.trim());
  const asOf = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  mkdirSync(folder, { recursive: true });

  const files: Array<[string, string]> = [];
  const save = (file: string, what: string, content: string): void => {
    writeFileSync(join(folder, file), content);
    files.push([file, what]);
  };
  if (result.map === null)
    // An earlier run's map would pass for this one's.
    rmSync(join(folder, "citation-map.html"), { force: true });
  else
    save("citation-map.html", "the citation map, to look at, print or save as a PDF", mapPage(result.scholar, result.map, asOf));
  save("tables.html", "your publications and the works citing them, to read", tablesPage(result, asOf));
  save("publications.csv", "your publications, for Excel", publicationsCsv(result.publications));
  save("citations.csv", "the works citing them, for Excel", citationsCsv(result.citing, result.publications));
  return { folder, files };
}

export { write };

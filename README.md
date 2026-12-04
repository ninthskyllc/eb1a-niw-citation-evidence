# Scholar citation evidence

[简体中文](README.zh-CN.md)

> **There is a hosted version: [meritpetition.com](https://www.meritpetition.com/?utm_source=github&utm_medium=readme).** Paste your Google Scholar link and it gathers the same evidence for free, with no keys, in about five minutes. It also drafts your EB-1A or NIW petition letter from it.
>
> This tool is made by Merit, the same people. It is for anyone who would rather run it themselves.

Give it a Google Scholar profile, and it finds:

- **your publications**, with their citations and how they rank in their field;
- **the works citing them**: authors, venue, year, the countries they come from, and **the sentences where they cite you**, where Semantic Scholar has them;
- **a citation map**: the countries and institutions citing you, ready to print or save as a PDF.

![A world map shaded by the number of works citing Albert Einstein, with totals above it](images/citation-map.png)

![A table of works citing Albert Einstein, with their countries and the sentences where they cite him](images/citations.png)

## Run it

You need [Node.js](https://nodejs.org/en/download) 24 or newer. There is nothing else to install.

1. **Download this tool**: the green **Code** button above, then **Download ZIP**. Unzip it, and open a terminal in the folder.

2. **Get two keys.** Both are free.

   | key | what for | where |
   |---|---|---|
   | SerpApi, required | Google Scholar | [serpapi.com/manage-api-key](https://serpapi.com/manage-api-key) |
   | OpenAlex, required | the works citing you, and their countries | [openalex.org/settings/api-key](https://openalex.org/settings/api-key) |
   | Semantic Scholar, optional | the citing sentences | [by application](https://www.semanticscholar.org/product/api#api-key-form); without one, its public access is used |

3. **Put them in a file named `.env`.**

   Mac:

   ```sh
   cp env.example .env && open -e .env
   ```

   Windows:

   ```bat
   copy env.example .env
   notepad .env
   ```

4. **Run it**, then paste the link of your Google Scholar profile when it asks:

   ```sh
   node collect.js
   ```

   The link can also go on the same line, in quotes: `node collect.js "https://scholar.google.com/citations?user=…"`

## What you get

A folder in `results`, with:

| file | what it is |
|---|---|
| `citation-map.html` | the citation map. Open it in a browser; print it to save a PDF |
| `tables.html` | your publications and the works citing them, to read |
| `publications.csv`, `citations.csv` | the same tables, for Excel |

## How long it takes

Most of it is waiting for Semantic Scholar, which is asked once every 30 seconds so as not to be refused: about six minutes for your ten most-cited papers. It is sometimes busy; a refused request is tried again by itself, and the run takes longer.

If it stops halfway, run the same command again. Every answer is saved in the `cache` folder, so nothing is asked for twice and no search is spent again.

A run uses one SerpApi search for each 100 publications on your profile. The free plan has 250 searches a month.

## Options

| option | |
|---|---|
| `--papers 20` | read the works citing your 20 most-cited papers, not 10 (at most 25) |
| `--citations 5000` | read up to 5,000 citations from Semantic Scholar over all the papers, not 1,000 |
| `--publications 100` | read your first 100 publications alone, for one SerpApi search |
| `--pace 5` | ask Semantic Scholar every 5 seconds, if you have a key |
| `--refresh` | ask for everything again, to bring it up to date |

## Good to know

- **The list of citing works is not complete.** For each paper it has the 50 most-cited works OpenAlex knows, and Semantic Scholar's newest citations, up to the limit above. The map counts every work OpenAlex knows. OpenAlex and Google Scholar count differently, so their totals differ.
- **Self-citations are marked by surname**, so someone else with your surname is marked too. Check those.
- **A paper is matched by its exact title and your surname.** One that is not found has empty cells, never a guess.
- **Influential** is Semantic Scholar's own judgment that a work builds on yours. **Field-weighted impact** is OpenAlex's: 1.0 is the world average for the same field, year and type.
- **Check the evidence before you file it.** This is not legal advice.
- **Your keys stay on your computer.** They are sent to the service each belongs to and to nobody else. The tool sends nothing to Merit.

## For developers

`npm test` runs the tests, which need no network and no keys. `npm install && npm run typecheck` checks the types.

Data: [Google Scholar](https://scholar.google.com) through [SerpApi](https://serpapi.com), [OpenAlex](https://openalex.org), [Semantic Scholar](https://www.semanticscholar.org), and [Natural Earth](https://www.naturalearthdata.com)'s map, as the United States draws borders. Each service has its own terms for using what it gives you.

[MIT license](LICENSE).

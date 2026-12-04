/** Small readers for what the APIs answer, where any field may be missing. */

/** A text without control characters or outer spaces; null for anything else. */
function text(value: unknown): string | null {
  if (typeof value !== "string")
    return null;
  const clean = value.replace(/\p{Cf}/gu, "").replace(/[\p{Cc}\s]+/gu, " ").trim();
  return clean === "" ? null : clean;
}

function withoutMarkup(value: string): string {
  return value.replace(/<\/?[a-z][^>]*>/gi, "");
}

/** A title without the markup OpenAlex keeps in some. */
function plainTitle(value: unknown): string | null {
  return text(withoutMarkup(text(value) ?? ""));
}

function int(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? Math.round(n) : null;
}

/** Text compared as a title or a name: lowercased, without markup, accents or anything but letters and digits. */
function titleKey(title: string | null | undefined): string {
  return withoutMarkup(title ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** A DOI as `10.1038/nature14539`, however it was written. */
function doiKey(doi: unknown): string | null {
  return text(doi)?.toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "") ?? null;
}

/** The last segment of an OpenAlex id, `W2919115771` for `https://openalex.org/W2919115771`. */
function shortId(id: unknown): string | null {
  return text(id)?.split("/").at(-1) ?? null;
}

/** The surname a name ends with, as a key: `muller` for "Jürgen Müller, PhD (Bonn)". */
function surnameKey(name: string | null | undefined): string | null {
  const plain = (name ?? "").replace(/\([^)]*\)|（[^）]*）/g, " ").replace(/,.*$/, "").trim();
  const key = titleKey(plain.split(/\s+/).at(-1));
  return key === "" ? null : key;
}

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
function countryName(code: string): string {
  try {
    return countryNames.of(code) ?? code;
  }
  catch {
    return code;
  }
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

export { countryName, doiKey, escapeHtml, int, plainTitle, shortId, surnameKey, text, titleKey };

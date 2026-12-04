import { SetupError } from "./api.ts";

/** The author id in a Google Scholar profile link, or the id itself. */
function authorIdOf(input: string): string {
  const value = input.trim().replace(/^["'<]+|["'>]+$/g, "");
  if (/^[\w-]{12}$/.test(value))
    return value;
  const url = URL.parse(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  const id = url?.searchParams.get("user") ?? "";
  if (url !== null && /^scholar\.google\./.test(url.hostname) && /^[\w-]{12}$/.test(id))
    return id;
  throw new SetupError(`"${value}" is not the link of a Google Scholar profile. Yours looks like this, with your own id after user=:
  https://scholar.google.com/citations?user=XXXXXXXXXXXX
Find it at https://scholar.google.com under "My profile", and put quotes around it.`);
}

export { authorIdOf };

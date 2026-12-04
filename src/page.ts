import { escapeHtml } from "./text.ts";

const STYLE = `
* { box-sizing: border-box; }
body { margin: 0; background: #fff; color: #1a1a1a; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
main { margin: 0 auto; padding: 32px 20px 48px; }
h1 { font-size: 24px; line-height: 1.25; margin: 0 0 6px; }
h2 { font-size: 17px; margin: 32px 0 8px; }
p { margin: 0 0 8px; }
a { color: #1c5cab; text-decoration: none; }
a:hover { text-decoration: underline; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; vertical-align: top; padding: 4px 10px 4px 0; border-bottom: 1px solid #dcdcdc; }
th { border-bottom-color: #1a1a1a; }
.number { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.muted { color: #5f5f5f; }
.small { font-size: 12px; }
footer { margin-top: 32px; color: #5f5f5f; font-size: 12px; }
@page { size: letter; margin: 0.7in; }
@media print { main { padding: 0; max-width: none; } footer { display: none; } }
`;

/** A whole page in one file: nothing is loaded and no script runs. `body` is HTML, already escaped. */
function page(title: string, style: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escapeHtml(title)}</title>
<style>${STYLE}${style}</style>
</head>
<body>
<main>
${body}
<footer>Made with an open-source tool by <a href="https://www.meritpetition.com">Merit</a>. This line does not print.</footer>
</main>
</body>
</html>
`;
}

export { page };

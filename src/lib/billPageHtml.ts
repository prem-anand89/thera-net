const TITLE = 'Your bill from the clinic';
const DESCRIPTION = 'Open to view your bill or save it as a PDF.';

/** The app's index.html with the title and description a bill link shows in WhatsApp. The bill itself is never in it. */
export function billPageHtml(indexHtml: string): string {
  return indexHtml
    .replace(/<title>[^<]*<\/title>/, `<title>${TITLE}</title>`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${DESCRIPTION}" />`)
    .replace('</head>', `  <meta property="og:title" content="${TITLE}" />\n    <meta property="og:description" content="${DESCRIPTION}" />\n    <meta name="robots" content="noindex, nofollow" />\n  </head>`);
}

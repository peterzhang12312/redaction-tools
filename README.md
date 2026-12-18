# redaction-tools

Static web pages that redact `.txt`, `.md`, `.csv`, `.docx` and `.pdf` files entirely in the browser. Your document is not uploaded.

There are two pages, one per industry profile: **company** (contracts, HR files, customer records, letters) and **real estate development** (leases, rent rolls, purchase agreements, loan and closing papers). A profile is a set of default patterns plus a private term list that you type or load on your own machine (your entities, projects and people).

It is meant for lawyers, paralegals and small companies who prepare documents for sharing and want a local, reviewable first pass.

**Not legal advice. Redaction is not guaranteed. A person must read the whole output before sharing it.**

## Build and run

Requires Node.js (tested with Node 24.12 and npm 11.6) and Python only if you use the example server below.

    npm ci
    node build.mjs                                  # writes dist/company/ and dist/real-estate/
    python -m http.server 8765 --directory dist     # any static file server works

Then open `http://127.0.0.1:8765/company/` or `http://127.0.0.1:8765/real-estate/`. The pages are plain static folders: put `dist/company/` or `dist/real-estate/` on any static host. They must be served over HTTP; opening `index.html` as a local file was not tested.

Hosting note: the page sets its Content Security Policy in a meta tag, and a meta tag cannot set `frame-ancestors`. If you host the pages, send the response header `Content-Security-Policy: frame-ancestors 'none'` so other sites cannot put the page in a frame.

## What it finds

Common to both profiles: US SSN and ITIN, EIN, email, phone, payment card (Luhn check), ABA routing number (checksum), account numbers near a label, IBAN (mod 97), SWIFT / BIC near a label, date of birth near a label, driver licence and passport numbers near a label, US street addresses and PO boxes, IP addresses, API keys and tokens with known prefixes, and dollar amounts (found but not ticked by default).

Company profile adds employee ID, customer ID, and contract or invoice number.

Real estate profile adds parcel number (APN, borough-block-lot), loan number, escrow / title / file number, unit or suite number, and contract, permit, lease and application numbers. CSV rent rolls get column suggestions (tenant, guarantor, contact, unit, rent).

Names are found only if you list them (one per line, with an optional `person:`, `minor:`, `entity:`, `project:` or `other:` prefix) or if you tick them from a short list of suggestions (found after labels such as `Name:`, `Tenant:`, `Guarantor:`, in normal or capital letters, and after Mr./Ms./Mrs./Dr.).

Listing a person also blacks out their surname alone, wherever it appears and in any case, which can hide ordinary words that are also surnames. Every finding is listed for review before anything is applied. Replacement labels are typed and consistent (`[PERSON-1]`, `[SSN-1]`). An optional court-filing mode keeps only the last four digits of ID and account numbers and the birth year; it does not make a filing comply with any rule. In a PDF, boxes are painted over the text positions that were found and each page is replaced by a picture. For text, CSV and DOCX files the page re-reads the new file and searches it for every ticked value. **No such value search is run on the PDF output**; the only PDF checks are that the new file holds no text or annotations, and that the painted boxes are black (a check of the painting step, not of coverage). See SPEC.md for the detail.

## Limits
- Redaction is not guaranteed. A person must read the whole output.
- Names are only found if listed, or ticked from the few suggestions.
- No OCR: scans and text inside images are not read. Draw boxes by hand.
- DOCX output is plain paragraphs; formatting, tables, images, charts are not kept.
- PDF output is pictures of the pages: not searchable, larger, not accessible to screen readers.
- A whole text run is blacked out when any part of it matches, so more than the match may be hidden.
- No .xlsx, .doc, encrypted files. PDFs up to 60 pages (split longer ones); files up to 40 MB.
- Column blanking works for CSV only, not tables in Word or PDF.
- Privilege and confidentiality calls belong to a lawyer.
- PDF text drawn with wide letter spacing is matched only for numbers of six or more digits; other spaced-out text, and anything the text extraction cannot read, gets no box and is not reported. Read every page of the saved PDF.
- DOCX: comments, tracked deletions, field codes and properties are dropped and counted. Only the hidden-text forms listed in SPEC.md section 8 are dropped; other low-visibility text (for example yellow on yellow, light grey) is kept as ordinary text.
- Some things are not found: account numbers and 9-digit SSN-like numbers without a label, loan numbers that start with letters followed by a space, rural route addresses, abbreviated company names that were not listed, and the rest of a name beyond the first three words after a label. Some non-sensitive numbers can be taken for identifiers (for example a section number written like an SSN).

## Privacy

Nothing you load is sent anywhere by this code. This was checked in the source on 2026-12-18 by searching `src/` for `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `EventSource`, `import()` and external URLs:

- There is no `XMLHttpRequest`, `WebSocket`, `sendBeacon` or `EventSource`, no analytics, and no cookies, `localStorage` or `IndexedDB`.
- There is one `fetch` and one dynamic `import()`, both in `src/app.js`. Both load the page's own bundled PDF library files from `./vendor/` on the same origin (the pdf.js script and its worker). pdf.js also loads character maps, standard fonts and wasm decoders from the same folder. These are requests to the server that hosts the page. They contain no document text, though which font and character-map files are fetched depends on the PDF you open.
- The only `http://` strings in `src/` are XML namespace names inside the generated `.docx`; they are not requested.
- The page sets a Content Security Policy that limits connections to its own origin, and the end-to-end test fails if any request leaves the page's origin.

If you host the pages, the host's own server can see ordinary requests for the page files, as with any website. Document text is held in memory in the tab and cleared when you leave the page.

## Testing

    npm test                                              # unit tests, node:test
    PLAYWRIGHT_DIR=<path to playwright> node test/e2e.mjs # browser run on both built pages (needs Playwright and a Chromium; run node build.mjs first)

Results on 2026-12-18 (Node 24.12.0, Playwright 1.58.2, Chromium): `npm test` ran 20 tests, 20 passed, 0 failed. The end-to-end script printed PASS for: a document cannot name a file for the page to request; txt; csv; docx; pdf (including a filled form field and the PDF-specific status message); no console errors and no request left the page origin. All test documents are invented. The end-to-end script rewrites the files in `test/fixtures/` and writes outputs to `test/out/`.

Tests cover only what is listed above. They do not show that every sensitive item in a real document is found.

## Third-party code and sources

The build copies pdf.js 6.5.438 (Apache-2.0) into each page's `vendor/` folder, together with the files pdf.js needs and their licence files (read in `node_modules/pdfjs-dist` on 2026-12-18):
- Standard fonts: Foxit fonts (licence file `LICENSE_FOXIT`: BSD-style text, copyright PDFium Authors) and Liberation fonts (licence file `LICENSE_LIBERATION`: Red Hat licence agreement granting the GNU General Public License v2 with a font exception; read that file before redistributing).
- Image decoders (wasm, each with a licence file): OpenJPEG (BSD 2-clause), PDFium JBIG2 (BSD-style text, copyright PDFium Authors, with Apache-2.0 text in the same file), qcms (MIT), QuickJS (MIT), plus Mozilla wrapper code under Apache-2.0, BSD and MIT licence files.
- Character maps (`cmaps/`, licence file `LICENSE`): Adobe Systems copyright, BSD-style redistribution terms (1990-2009).

Prior art and the rules behind the court-filing option are listed in SOURCES.md.

## Provenance

Built in December 2026 with AI assistance (Claude) and reviewed by the author; first published on the date of the first commit in this repository.

## Security reports

See SECURITY.md. The maintainer will enable GitHub private vulnerability reporting after the repository is created; until it is on, use a GitHub Issue without real personal data.

## Licence

MIT. See LICENSE.

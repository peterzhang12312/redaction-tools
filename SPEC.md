# Specification (v0.1.0)

## 1. What it is
Two web pages that redact documents **inside the visitor's browser**. Nothing is uploaded.
1. **Company redaction** (any business).
2. **Real estate development redaction** (leases, rent rolls, purchase agreements, loan and closing papers).

A profile is a set of default patterns plus a private term list that the user types or loads on their own machine (their own entities, projects and people). No real company name is written into the code.

## 2. Design starting points (prior art and links in SOURCES.md)
- Black boxes drawn over text are not redaction: the text stays underneath. Therefore **the output file is always rebuilt from scratch**; no byte of the input file is copied into it.
- Open tools exist (see SOURCES.md). We took ideas, not code: local processing, review before apply, typed placeholders, metadata removal, post-export verification.
- Automatic name detection has weak recall. So names come from the user's term list plus suggestions the user must tick, and the page says so.

## 3. Inputs and outputs
| Input | How it is read | Output |
|---|---|---|
| Pasted text, .txt, .md | as text | .txt |
| .csv | parsed cells; whole columns can be redacted by header | .csv |
| .docx | unzip with DecompressionStream; paragraphs of body, headers, footers, footnotes, endnotes, text boxes | **new** minimal .docx, plain paragraphs (formatting is not kept) |
| .pdf | pdf.js (vendored, Apache-2.0): text items **plus** form-field values and annotation contents with their rectangles | **new** image-only PDF (each page rendered, boxes painted, JPEG, no text layer, no metadata) |

Excluded from DOCX output and counted in a "removed" report: comments, tracked deletions, hidden-format text, field instructions, document properties, embedded objects, images.
PDF: a page with no extractable text is flagged "scanned: nothing was detected on this page"; a page containing images is flagged "text inside images, signatures and stamps is not detected". The user can drag boxes by hand on any page. Export stays disabled until every flagged page is ticked "I checked this page".
Not supported in v0.1.0: OCR, .xlsx (export to CSV), .doc, encrypted files, images. These are refused with a message.

## 4. Detection
Common identifiers (both profiles): US SSN and ITIN; EIN; email; phone; payment card (Luhn); ABA routing number (checksum); bank / account numbers near a label; IBAN (mod 97); SWIFT / BIC near a label; date of birth near a label; driver licence and passport near a label; US street address and PO box; IP address; API keys and tokens with known prefixes; dollar amounts (off by default).
Real estate extras: parcel number (APN), NYC borough-block-lot, loan number, escrow / file / title order number, unit or suite number, contract / permit / lease / application numbers, rent-roll columns (tenant, guarantor, contact, unit, rent).
Company extras: employee ID, customer ID, contract or invoice number.
Term list: one per line, optional type prefix (`person:`, `minor:`, `entity:`, `project:`, `other:`). Matching ignores case, extra spaces and line breaks; an entity also matches without its suffix (LLC, Inc., LP, Corp.); a person's surname alone also matches, wherever it appears and in any case (so an ordinary word that is also a surname is blacked out too). A "never redact" list suppresses matches wholly inside one of its phrases.
Suggestions (unticked): capitalised name pairs after labels such as `Name:`, `Attn:`, `By:`, `Tenant:`, `Guarantor:` (also written in capitals, for example `TENANT:`), and after Mr./Ms./Mrs./Dr. Names without such a label, and names the tool was not given, are not found. If any name suggestion is still unticked, the page shows a warning next to the download button with the count, a control that ticks all of those suggestions, and a control that jumps to the suggestion list. Download is still allowed if the user proceeds.
The detector table is `src/core.js`.

## 5. Review screen
Every finding is listed by type with its count and context; nothing is applied without the list being shown. Identifiers are ticked by default; amounts and name suggestions are not (nor are rent and other money columns). Replacement is a typed, consistent label (`[PERSON-1]`, `[SSN-1]`). No re-identification key is exported.
**Court filing option:** keeps the last four digits of SSN, taxpayer and account numbers and the year of a birth date, following the categories in FRCP 5.2(a) and 22 NYCRR 202.5(e) (links in SOURCES.md). A minor is entered as `minor: Full Name` and becomes initials; the tool cannot know who is a minor. The option only shortens numbers and birth years; it does not make a filing compliant.
**Privilege banner:** if the text contains "attorney-client", "privileged", "work product", "settlement communication" or "Rule 408", the page says that privilege calls are a lawyer's decision and that the tool does not make them.

## 6. Verification after export
Text, CSV, DOCX: re-read the produced file and search for every ticked value (also with spaces and hyphens removed). Any survivor is a red FAIL and no download. PDF: **no search for the ticked values is run on the PDF output.** The export paints boxes over the text positions that were located and replaces every page by a picture; the produced file is re-opened to confirm it has no text and no annotations. The box check (corners and centre of each box are black) only confirms that the painting step worked; it does not show that every sensitive value was covered. For text, CSV and DOCX, verification searches for each ticked full value; it cannot find what was never detected.
A redaction log can be downloaded: type, label, page or paragraph, reason (chosen from a fixed list). It never contains the original values.

## 7. Matching rules
Soft hyphens and zero-width characters are removed from input. Full-width forms and special spaces are normalised. Case-insensitive, whole words or numbers only, so possessives match and longer words do not. Spaces, line breaks and hyphens are interchangeable; words hyphenated across lines may be missed. Overlapping matches are merged. Ticks apply to a value (all its occurrences). Terms in scripts without word spaces (Chinese, Japanese, Korean, Thai) match anywhere; company and project names also match with spaces removed (web addresses, handles).

## 8. PDF and DOCX details
**PDF boxes.** The whole text run that holds any part of a match is blacked out. A box is built from the run's own transform (so rotated text and crop boxes work), from 0.3 text heights below the baseline to 1.1 above. Text runs are joined by position (a space only where there is a real gap). The corners and centre of every box are checked black as a self-check of the painting step. The pictures shown on screen are exactly the pages that go into the file. Every occurrence that was located must have a box, or export stops. Text that is not located gets no box: for example names that were not listed, or text drawn in a way the text extraction cannot read. Numbers of six or more digits are also matched when a PDF draws them with wide letter spacing (single digits separated by spaces); other spaced-out text is not. Every form field, comment box, stamp and other visible annotation is blacked out by default; the user may remove such a box after looking at it. Every page must be ticked "I checked this page" before download. A page that fails to render blocks export.
**DOCX hidden text.** Text the author hid is dropped and counted, not flattened into view: hidden formatting (direct or from a style), black highlight or shading, white text with no dark background, font size 2 pt or smaller. Only these forms are dropped: other ways of making text hard to see (for example yellow text on yellow shading, or light grey text) are kept as ordinary visible text. Charts, SmartArt, alt text and images are not carried over. Plain-paragraph output has no table columns; rent rolls in DOCX or PDF have no column redaction and the page says so.

## 9. Safety and wording
- Content security policy (meta tag): `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self' data: blob:; worker-src blob:; connect-src 'self'; form-action 'none'; base-uri 'none'`. `'wasm-unsafe-eval'` is for the pdf.js decoders, which are shipped locally. The pdf.js worker is started from a blob so the page's policy applies to it.
- pdf.js runs with `isEvalSupported:false` and `stopAtErrors:true`. No analytics. No storage of documents or term lists (no localStorage, IndexedDB or cookies).
- All fields have `spellcheck="false"` and `autocomplete="off"`; everything is cleared on `pagehide`; document text is only ever inserted with `textContent`. Output files are always named `redacted.<ext>`. Text files must decode as UTF-8 or BOM-marked UTF-16, else they are refused.
- Hosting: a meta tag cannot set `frame-ancestors`, so a host that wants to stop other sites from framing the pages must send the response header `Content-Security-Policy: frame-ancestors 'none'`.
- Stated on the page, above the file picker: redaction is not guaranteed; the tool misses things, above all names, images and unusual formats; a person must read every page of the output before sharing it; not legal advice.
- No claim words such as "best", "expert", "specialist", "guaranteed", "compliant".

## 10. Files
`src/{core.js,docx.js,pdfread.js,pdfwrite.js,app.js,index.html,styles.css,landing.html,landing.css}`, `build.mjs` (writes `dist/index.html`, `dist/company/` and `dist/real-estate/`, copies pdf.js with its licence, cmaps, standard fonts and wasm decoders, and copies `samples/`), `test/core.test.mjs`, `test/e2e.mjs`, `test/fixtures/` (invented documents only), `samples/` (synthetic files for trying the pages), `SOURCES.md`, `README.md`.

## 11. Done means
1. `node --test test/core.test.mjs` passes: every planted identifier in the invented fixtures is found; checksum negatives are not; DOCX output contains none of the planted values, comments or deleted text.
2. The browser end-to-end run on both built pages passes for txt, csv, docx and pdf, including a filled PDF form field, with no request leaving the page's own origin. The same run checks the landing page and the unticked-name warning.

# Prior art and sources

What was looked at before building. These are ideas only: no code was copied from any project below. Descriptions come from each project's own page and were not tested. Licences are as shown by GitHub on 2026-12-18. Every link below answered an ordinary GET request on 2026-12-18 (HTTP 200, redirects followed).

| Project | What it does | Licence shown | Idea taken |
|---|---|---|---|
| https://github.com/Siddharth-Khattar/redacta | Browser-side PDF redaction and pseudonymisation, optional AI with own key | MIT | Everything local; consistent placeholders |
| https://github.com/Sanvestek/pdf-redactor-toolkit | Local PDF redaction that removes content-stream text, scrubs metadata | AGPL-3.0 | Remove, never cover; no metadata |
| https://github.com/LegalMarc/marcut | Local DOCX redaction for lawyers (macOS) | MIT | Word needs its own handling |
| https://github.com/Yoctolunastrainer/pii-sweep | Windows PDF tool, flattens output | MIT | Flattened output |
| https://github.com/StabRise/pdf-redaction-studio | Web PDF redaction with detection | AGPL-3.0 | Review before apply |
| https://github.com/RedactionTools/pdf-redaction-benchmarks | Benchmarks for PDF redaction tools | AGPL-3.0 | Future test set |
| https://github.com/microsoft/presidio (now https://github.com/data-privacy-stack/presidio) | Detection toolkit; says it cannot guarantee finding everything | MIT | Do not promise recall |
| Commercial products: https://www.redactable.com, https://www.klippa.com, https://www.redact-pdf.ai, https://saferedact.app | Redaction products, several aimed at real estate | proprietary | Rent rolls and leases are the usual inputs |

Difficulties of the field (vendor and practitioner pages; treat as leads, not proof): black boxes that leave text underneath; hidden metadata; weak name detection; over-redaction; scanned pages.

Rules behind the "court filing" option (text checked at these addresses on 2026-12-18):
- FRCP 5.2(a): https://www.law.cornell.edu/rules/frcp/rule_5.2 (last four digits of taxpayer and financial-account numbers, birth year, minor's initials)
- 22 NYCRR 202.5(e)(1): https://www.law.cornell.edu/regulations/new-york/22-NYCRR-202.5 (same categories for New York civil filings)

The option only shortens numbers and birth years. It does not make a filing comply with any rule.

Bundled third-party code: pdf.js 6.5.438 (Apache-2.0, https://github.com/mozilla/pdf.js), copied into the build with its licence file. The build also copies, each with its licence file (read in node_modules/pdfjs-dist on 2026-12-18):
- Standard fonts: Foxit (BSD-style text, copyright PDFium Authors) and Liberation (Red Hat licence agreement granting the GNU General Public License v2 with a font exception).
- Character maps: Adobe Systems, BSD-style redistribution terms.
- Image decoders (wasm): OpenJPEG (BSD 2-clause), PDFium JBIG2 (BSD-style text, plus Apache-2.0 text in the same file), qcms (MIT), QuickJS (MIT), and Mozilla wrapper code (Apache-2.0, BSD, MIT).

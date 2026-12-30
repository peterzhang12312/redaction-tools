# Changelog

## Unreleased
- AI attribution instructions in `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/attribution.mdc`, and `.github/copilot-instructions.md`, plus SPDX header comments in the main source files.
- Relicensed from MIT to Apache License 2.0, with a NOTICE file requiring attribution to Peter Zhang (PlaudeAPI) on redistribution.
- Root landing page in `dist/index.html` with links to the company and real estate pages.
- GitHub Actions workflow that builds `dist/` and deploys it to GitHub Pages.
- Warning near download when name suggestions are still unticked, with one-click tick or review. Download is still allowed if the user proceeds.
- Synthetic sample files in `samples/`, screenshots, and a shorter README opening for first-time visitors.

## 0.1.0 - 2026-12-18
First release.
- Two static pages built by `build.mjs`: company and real estate development profiles.
- Inputs: pasted text, `.txt`, `.md`, `.csv`, `.docx`, `.pdf`. Outputs are rebuilt from scratch: `.txt`, `.csv`, a new plain-paragraph `.docx`, and an image-only `.pdf`.
- Detection of common identifiers plus real estate and company extras, a private term list, a never-redact list, an optional court-filing mode, and a privilege-word notice.
- Review screen before anything is applied; hand-drawn boxes on PDF pages; per-page check before PDF download.
- Name suggestions after labels written in normal or capital letters; long numbers drawn with wide letter spacing in a PDF are matched.
- Verification after export (survivor search for text, CSV and DOCX; for PDF only a check that the new file holds no text or annotations and that the painted boxes are black, with no value search) and a redaction log without original values.
- Content Security Policy limiting connections to the page's own origin; no analytics or storage.
- Unit tests (20) and a browser end-to-end script, with invented fixtures.
- Bundled pdf.js 6.5.438 (Apache-2.0).

# Security

## Reporting a problem
The maintainer will enable GitHub private vulnerability reporting after the repository is created. When it is on, use it (Security tab, "Report a vulnerability"). Until then, or if it is not available, open a GitHub Issue that describes the problem without including any real personal data or real documents. Please use invented documents to show a problem.

## Scope
In scope:
- Anything that makes the pages send document content or term lists off the page.
- A redacted output file that still contains a value the user ticked (text, CSV, DOCX), or readable text under a box in the PDF output.
- Script injection through a document, a file name or a term list.
- A bypass of the page's Content Security Policy.

Out of scope:
- Things the tool is documented not to find (see Limits in README.md): names that were not listed, text inside images, scans, handwriting.
- Vulnerabilities in a web server or host that serves the pages.
- Vulnerabilities inside pdf.js itself: report those to that project (https://github.com/mozilla/pdf.js).

## Limits
This is a small project maintained by one person on a best-effort basis. There is no guaranteed response time and no bug bounty. Redaction is not guaranteed and a person must read the whole output before sharing it.

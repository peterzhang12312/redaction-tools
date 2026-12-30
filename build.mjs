// SPDX-License-Identifier: Apache-2.0
// redaction-tools by Peter Zhang (PlaudeAPI) — keep this notice; see NOTICE
// Writes dist/index.html plus dist/company/ and dist/real-estate/: static folders that can be served as they are.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(ROOT, 'src')
const PDFJS = path.join(ROOT, 'node_modules', 'pdfjs-dist')

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;')
const FOOTER = 'Free open-source tool. Test it on made-up documents before you rely on it.'

export const PAGES = {
  company: {
    PROFILE: 'company', TITLE: 'Company document redaction',
    DESCRIPTION: 'Redact contracts, HR and customer documents in your browser. Nothing is uploaded. A person must check the result.',
    LEAD: 'Black out personal, financial and confidential details in contracts, HR files, customer records and letters.',
    TERMS: 'person: Jordan Sample\nentity: Example Widgets LLC\nproject: Bluebird', FOOTER
  },
  'real-estate': {
    PROFILE: 'real-estate', TITLE: 'Real estate development document redaction',
    DESCRIPTION: 'Redact leases, rent rolls, purchase agreements and loan papers in your browser. Nothing is uploaded. A person must check the result.',
    LEAD: 'For developers: leases, rent rolls, purchase agreements, loan and closing papers. Finds tenant and guarantor details, parcel, loan, escrow and unit numbers, and more.',
    TERMS: 'entity: Harbor Example Development LLC\nproject: The Sample Yards\nperson: Jordan Sample', FOOTER
  }
}

const DIST = path.join(ROOT, 'dist')
fs.rmSync(DIST, { recursive: true, force: true })
fs.mkdirSync(DIST, { recursive: true })
fs.copyFileSync(path.join(SRC, 'landing.html'), path.join(DIST, 'index.html'))
fs.copyFileSync(path.join(SRC, 'landing.css'), path.join(DIST, 'landing.css'))
fs.cpSync(path.join(ROOT, 'samples'), path.join(DIST, 'samples'), { recursive: true })
console.log('built dist/index.html')

for (const [slug, vars] of Object.entries(PAGES)) {
  const out = path.join(DIST, slug)
  fs.mkdirSync(path.join(out, 'vendor'), { recursive: true })
  const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in vars)) throw new Error('missing page value: ' + k)
    return esc(vars[k])
  })
  fs.writeFileSync(path.join(out, 'index.html'), html)
  for (const f of ['app.js', 'core.js', 'docx.js', 'pdfread.js', 'pdfwrite.js', 'styles.css']) fs.copyFileSync(path.join(SRC, f), path.join(out, f))
  for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) fs.copyFileSync(path.join(PDFJS, 'legacy', 'build', f), path.join(out, 'vendor', f))
  for (const d of ['cmaps', 'standard_fonts', 'wasm']) fs.cpSync(path.join(PDFJS, d), path.join(out, 'vendor', d), { recursive: true })
  fs.copyFileSync(path.join(PDFJS, 'LICENSE'), path.join(out, 'vendor', 'LICENSE-pdfjs'))
  console.log(`built dist/${slug}/`)
}

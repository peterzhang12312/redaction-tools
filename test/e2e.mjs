// Browser run of both built pages on invented documents. Needs Playwright: set PLAYWRIGHT_DIR if it is not installed here.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { zipStore, readDocx } from '../src/docx.js'
import * as pdfjs from '../node_modules/pdfjs-dist/legacy/build/pdf.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright')
const FIX = path.join(ROOT, 'test', 'fixtures')
const OUT = path.join(ROOT, 'test', 'out')
fs.mkdirSync(FIX, { recursive: true })
fs.mkdirSync(OUT, { recursive: true })

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' }
const server = http.createServer((req, res) => {
  let f = path.join(ROOT, 'dist', decodeURIComponent(new URL(req.url, 'http://x').pathname))
  if (!f.startsWith(path.join(ROOT, 'dist'))) { res.writeHead(403); return res.end() }
  if (f.endsWith(path.sep) || (fs.existsSync(f) && fs.statSync(f).isDirectory())) f = path.join(f, 'index.html')
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const ORIGIN = `http://127.0.0.1:${server.address().port}`

// a PDF with one line of text and one filled form field
function formPdf() {
  const content = 'BT /F1 14 Tf 72 720 Td (Lease application. Tenant phone \\(212\\) 555-0147 on file.) Tj ET\nBT /F1 14 Tf 72 690 Td (Unrelated line that stays.) Tj ET'
  const ap = 'BT /F1 12 Tf 2 5 Td (521-48-3907) Tj ET'
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] >> >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /Annots [6 0 R] >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Annot /Subtype /Widget /FT /Tx /T (ssn) /V (521-48-3907) /F 4 /Rect [72 640 272 660] /P 3 0 R /AP << /N 7 0 R >> >>',
    `<< /Type /XObject /Subtype /Form /BBox [0 0 200 20] /Resources << /Font << /F1 5 0 R >> >> /Length ${ap.length} >>\nstream\n${ap}\nendstream`
  ]
  let s = '%PDF-1.6\n'
  const at = objs.map((o, i) => { const p = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return p })
  const x = s.length
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`
  return Buffer.from(s, 'latin1')
}

const P = (t, rPr = '') => `<w:p><w:r>${rPr}<w:t xml:space="preserve">${t}</w:t></w:r></w:p>`
fs.writeFileSync(path.join(FIX, 'form.pdf'), formPdf())
fs.writeFileSync(path.join(FIX, 'letter.docx'), zipStore([
  ['word/document.xml', `<w:document><w:body>${P('Guarantor: Jordan Sample, SSN 521-48-3907.')}${P('Loan No. LN-5589021 for 250 Broadway, Unit 14B.')}${P('HIDDENWORD', '<w:rPr><w:highlight w:val="black"/></w:rPr>')}</w:body></w:document>`],
  ['docProps/core.xml', '<x>AUTHORWORD</x>']]))
fs.writeFileSync(path.join(FIX, 'rentroll.csv'), 'Tenant,Unit,Email,Monthly rent,Note\nRiley Example,4B,riley@example.com,"$2,400",Riley Example pays on time\nCasey Example,12,casey@example.com,"$2,100",ok\n')
fs.writeFileSync(path.join(FIX, 'note.txt'), 'Privileged. Call Jordan Sample at (212) 555-0147. Employee ID: EMP-44817.\n')

const browser = await chromium.launch()
const page = await browser.newPage({ acceptDownloads: true })
const problems = []
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()) })
page.on('pageerror', (e) => problems.push(String(e)))
page.on('request', (r) => { if (!r.url().startsWith(ORIGIN) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) problems.push('outside request: ' + r.url()) })

async function run(slug, file, terms = '') {
  await page.goto(`${ORIGIN}/${slug}/`)
  if (terms) await page.fill('#terms', terms)
  await page.setInputFiles('#file', path.join(FIX, file))
  await page.click('button[type=submit]')
  await page.waitForFunction(() => !document.getElementById('export').hidden || document.getElementById('status').classList.contains('bad'), null, { timeout: 60000 })
  assert.equal(await page.locator('#status.bad').count(), 0, await page.textContent('#status'))
}
async function get(button) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click(button)]).catch(async (e) => { throw new Error(`${e.message}\nstatus: ${await page.textContent('#status')}\n${problems.join('\n')}`) })
  const to = path.join(OUT, d.suggestedFilename())
  await d.saveAs(to)
  return fs.readFileSync(to)
}

// a PDF that names its own character map must not make the page ask the server for it
fs.writeFileSync(path.join(FIX, 'cmap.pdf'), Buffer.from(formPdf().toString('latin1').replace('/Subtype /Type1 /BaseFont /Helvetica', '/Subtype /Type0 /BaseFont /X /Encoding /PRIVATECLIENT42 /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /X /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>]'), 'latin1'))
const asked = []
page.on('request', (r) => asked.push(r.url()))
await page.goto(`${ORIGIN}/company/`)
await page.setInputFiles('#file', path.join(FIX, 'cmap.pdf'))
await page.click('button[type=submit]')
await page.waitForTimeout(5000)
assert.deepEqual(asked.filter((u) => u.includes('PRIVATECLIENT42')), [])
console.log('PASS a document cannot name a file for the page to request')
problems.length = 0

// text, company page
await run('company', 'note.txt', 'person: Jordan Sample')
assert.ok(await page.isVisible('#privilege'))
assert.ok(await page.isDisabled('#download'))
await page.check('#confirm')
const txt = String(await get('#download'))
assert.doesNotMatch(txt, /Jordan|Sample|555-0147|EMP-44817/)
assert.doesNotMatch(String(await get('#download-log')), /Jordan|Sample|555-0147|EMP-44817/)
console.log('PASS txt')

await run('real-estate', 'rentroll.csv')
await page.check('#confirm')
const csv = String(await get('#download'))
assert.doesNotMatch(csv, /Riley|Casey|example\.com|4B/)
assert.match(csv, /2,400/)
console.log('PASS csv')

await run('real-estate', 'letter.docx', 'person: Jordan Sample')
await page.check('#confirm')
const docx = await get('#download')
const text = (await readDocx(docx)).paragraphs.join('\n')
assert.doesNotMatch(text + docx.toString('latin1'), /Jordan|Sample|521-48|LN-5589021|Broadway|14B|HIDDENWORD|AUTHORWORD/)
console.log('PASS docx')

// pdf with a filled form field
await run('real-estate', 'form.pdf')
assert.ok(await page.isDisabled('#download'))
await page.screenshot({ path: path.join(OUT, 'pdf-preview.png'), fullPage: true })
await page.locator('.page input[type=checkbox]').check()
const pdfBytes = await get('#download')
await page.waitForFunction(() => /^Saved\./.test(document.getElementById('status').textContent))
const pdfStatus = await page.textContent('#status')
assert.match(pdfStatus, /No search for the ticked values was run on this PDF/)
assert.doesNotMatch(pdfStatus, /found none/)
const pdf = await pdfjs.getDocument({ data: new Uint8Array(pdfBytes) }).promise
const p1 = await pdf.getPage(1)
assert.equal((await p1.getTextContent()).items.length, 0)
assert.equal((await p1.getAnnotations()).length, 0)
assert.doesNotMatch(pdfBytes.toString('latin1'), /521-48|555-0147|\/Font|\/Info/)
fs.writeFileSync(path.join(OUT, 'page1.jpg'), pdfBytes.subarray(pdfBytes.indexOf(Buffer.from([0xff, 0xd8, 0xff])), pdfBytes.lastIndexOf(Buffer.from([0xff, 0xd9])) + 2))
console.log('PASS pdf')

// landing page and name-suggestion warning
await page.goto(`${ORIGIN}/`)
assert.match(await page.textContent('h1'), /redact/i)
assert.equal(await page.locator('a[href="./company/"], a[href="company/"], a[href="./company"]').count() > 0, true)
assert.equal(await page.locator('a[href="./real-estate/"], a[href="real-estate/"], a[href="./real-estate"]').count() > 0, true)
assert.match(await page.textContent('body'), /not uploaded|locally|browser/i)
await page.click('a[href="./company/"], a[href="company/"], a[href="./company"]')
await page.waitForURL(/\/company\/?$/)
console.log('PASS landing page links to both profiles')

await page.goto(`${ORIGIN}/company/`)
await page.fill('#paste', 'Name: John Doe\nEmail test@example.com\n')
await page.click('button[type=submit]')
await page.waitForFunction(() => !document.getElementById('export').hidden || document.getElementById('status').classList.contains('bad'), null, { timeout: 60000 })
assert.equal(await page.locator('#status.bad').count(), 0, await page.textContent('#status'))
assert.equal(await page.isVisible('#name-warning'), true)
assert.match(await page.textContent('#name-warning'), /1/)
assert.match(await page.textContent('#name-warning'), /unticked|suggested name/i)
assert.ok(await page.isDisabled('#download'))
await page.check('#confirm')
assert.equal(await page.isEnabled('#download'), true)
const skipped = String(await get('#download'))
assert.match(skipped, /John Doe/)
assert.doesNotMatch(skipped, /test@example.com/)
console.log('PASS download still allowed with unticked name suggestions')

await page.click('#tick-suggested-names')
assert.equal(await page.locator('#name-warning').isVisible(), false)
await page.check('#confirm')
const ticked = String(await get('#download'))
assert.doesNotMatch(ticked, /John Doe/)
console.log('PASS one-click tick of suggested names')

await page.goto(`${ORIGIN}/company/`)
await page.fill('#paste', 'Name: John Doe\nContact: Jane Roe\n')
await page.click('button[type=submit]')
await page.waitForFunction(() => !document.getElementById('export').hidden, null, { timeout: 60000 })
assert.match(await page.textContent('#name-warning'), /2/)
await page.click('#review-suggested-names')
assert.equal(await page.locator('#name-suggestions').count(), 1)
console.log('PASS name suggestion warning count and review jump')

assert.deepEqual(problems, [])
console.log('PASS no console errors, no request left the page origin')
await browser.close()
server.close()

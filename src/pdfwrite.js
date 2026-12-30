// SPDX-License-Identifier: Apache-2.0
// redaction-tools by Peter Zhang (PlaudeAPI) — keep this notice; see NOTICE
// Write a PDF that holds one JPEG picture per page and nothing else: no text, fonts, annotations or metadata.
const te = new TextEncoder()

export function imagePdf(pages) { // [{ jpeg: Uint8Array, pxW, pxH, ptW, ptH }]
  const chunks = []
  const offsets = []
  let length = 0
  const push = (x) => { const b = typeof x === 'string' ? te.encode(x) : x; chunks.push(b); length += b.length }
  const obj = (n, dict, stream) => {
    offsets[n] = length
    push(`${n} 0 obj\n${dict}\n`)
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n') }
    push('endobj\n')
  }
  push('%PDF-1.4\n%âãÏÓ\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`)
  pages.forEach((p, i) => {
    const n = 3 + i * 3
    const w = +p.ptW.toFixed(2)
    const h = +p.ptH.toFixed(2)
    const content = te.encode(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`)
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`)
    obj(n + 1, `<< /Length ${content.length} >>`, content)
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg)
  })
  const size = 3 + pages.length * 3
  const xref = length
  push(`xref\n0 ${size}\n0000000000 65535 f \n`)
  for (let n = 1; n < size; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`)
  push(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  const out = new Uint8Array(length)
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.length }
  return out
}

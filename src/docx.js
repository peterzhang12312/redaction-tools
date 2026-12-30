// SPDX-License-Identifier: Apache-2.0
// redaction-tools by Peter Zhang (PlaudeAPI) — keep this notice; see NOTICE
// Read a .docx into plain paragraphs, and write a new minimal .docx from paragraphs.
// Nothing from the input file is copied into the output.

const td = new TextDecoder()
const te = new TextEncoder()
const MAX_PART = 60 * 1024 * 1024

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const chunks = []
  let size = 0
  for (const reader = stream.getReader(); ;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_PART) throw new Error('A part of this file is too large to process safely.')
    chunks.push(value)
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}

export async function unzip(buf) {
  const b = new Uint8Array(buf)
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b[0] === 0xD0 && b[1] === 0xCF) throw new Error('This is an old .doc or a password-protected file. Save it as an unprotected .docx first.')
  let end = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break }
  if (end < 0) throw new Error('Not a .docx file.')
  const count = v.getUint16(end + 10, true)
  let at = v.getUint32(end + 16, true)
  const files = new Map()
  for (let i = 0; i < count; i++) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('The file is damaged.')
    const flags = v.getUint16(at + 8, true)
    const method = v.getUint16(at + 10, true)
    const size = v.getUint32(at + 20, true)
    const full = v.getUint32(at + 24, true)
    const nameLen = v.getUint16(at + 28, true)
    const skip = v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
    const local = v.getUint32(at + 42, true)
    const name = td.decode(b.subarray(at + 46, at + 46 + nameLen))
    if (flags & 1) throw new Error('This file is encrypted.')
    if (full > MAX_PART) throw new Error('A part of this file is too large to process safely.')
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    files.set(name, { method, data: b.subarray(start, start + size) })
    at += 46 + nameLen + skip
  }
  return {
    names: [...files.keys()],
    async text(name) {
      const f = files.get(name)
      if (!f) return ''
      if (f.method !== 0 && f.method !== 8) throw new Error('Unsupported compression in this file.')
      return td.decode(f.method === 8 ? await inflate(f.data) : f.data)
    }
  }
}

const unescapeXml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1))
  return { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e.toLowerCase()]
})

const doubleQuoted = (tag) => tag.replace(/=\s*'([^']*)'/g, (_, v) => `="${v.replace(/"/g, '&quot;')}"`)
const attr = (tag, name) => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1]
const DARK = /^(?:000000|0[0-9a-f]0[0-9a-f]0[0-9a-f])$/i

// What one formatting tag does to visibility. props collects across a run or a style.
function look(name, t, props) {
  const off = /w:val="(?:0|false|off|none)"/.test(t)
  if (name === 'w:vanish' || name === 'w:webHidden' || name === 'w:specVanish') props.hidden = !off
  else if (name === 'w:highlight') { const v = attr(t, 'w:val'); if (v === 'black') props.dark = true; else if (v === 'white') props.whiteBg = true }
  else if (name === 'w:shd') {
    const fill = attr(t, 'w:fill') || ''
    const solid = attr(t, 'w:val') === 'solid' ? attr(t, 'w:color') || '000000' : ''
    if (DARK.test(fill) || DARK.test(solid)) props.dark = true
    // a nearly white fill does not make white text readable
    else if (/^[0-9a-f]{6}$/i.test(fill) && !/^(?:[e-f][0-9a-f]){3}$/i.test(fill)) props.shaded = true
  } else if (name === 'w:color') props.white = /^(?:[e-f][0-9a-f]){3}$/i.test(attr(t, 'w:val') || '') || /^(?:background1|light1)$/.test(attr(t, 'w:themeColor') || '')
  else if (name === 'w:sz') props.tiny = +attr(t, 'w:val') <= 4
}
// white text on a dark fill is blacked out, not readable; white on a colour fill (a table header) is kept
const unreadable = (p) => p.hidden || p.tiny || (p.dark ? !p.white : p.white && !p.shaded)

// Style ids whose text cannot be seen, following basedOn.
export function hiddenStyles(source) {
  const xml = source.replace(/<[^<>]*>/g, doubleQuoted)
  const styles = new Map()
  for (const m of xml.matchAll(/<w:style [^>]*>[\s\S]*?<\/w:style>/g)) {
    const id = attr(m[0].slice(0, m[0].indexOf('>')), 'w:styleId')
    if (!id) continue
    const props = {}
    for (const t of m[0].matchAll(/<(w:(?:vanish|webHidden|specVanish|highlight|shd|color|sz))\b([^<>]*)>/g)) look(t[1], t[0].slice(1, -1), props)
    styles.set(id, { props, base: attr(/<w:basedOn [^>]*>/.exec(m[0])?.[0] || '', 'w:val') })
  }
  const merged = (id, seen = new Set()) => {
    const s = styles.get(id)
    if (!s || seen.has(id)) return {}
    seen.add(id)
    return { ...merged(s.base, seen), ...s.props }
  }
  return new Set([...styles.keys()].filter((id) => unreadable(merged(id))))
}

// Walk one WordprocessingML part. Returns paragraphs; counts what is left out.
export function paragraphs(xml, removed, badStyles = new Set()) {
  const out = []
  const stack = [] // open paragraphs (text boxes nest)
  let skip = 0 // inside deleted / moved-away / fallback content
  let inText = false
  const runs = [] // formatting of the open runs (text boxes nest a run inside a run)
  const paras = [] // paragraph-level shading and style, nested the same way
  let run = null
  let rPr = false
  let pPr = false
  const cells = [] // fill of the open table cells
  const SKIP = new Set(['w:del', 'w:moveFrom', 'mc:Fallback'])
  const tags = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<([^<>]*)>|([^<]+)/g
  const hidden = () => run && unreadable({ ...run, dark: run.dark || run.paraDark || cells.some((c) => c.dark), shaded: run.shaded || run.paraShaded || cells.some((c) => c.shaded) })
  let para = {}
  for (const m of xml.matchAll(tags)) {
    const chars = m[1] !== undefined ? m[1] : m[3] !== undefined ? unescapeXml(m[3]) : undefined
    if (chars !== undefined) {
      if (inText && !skip && stack.length) {
        if (hidden()) removed.hidden++
        else stack[stack.length - 1] += chars
      }
      continue
    }
    if (m[2] === undefined) continue
    const t = doubleQuoted(m[2])
    const close = t[0] === '/'
    const selfClose = t.endsWith('/')
    const name = t.replace(/^\//, '').split(/[\s/]/)[0]
    if (SKIP.has(name) && !selfClose) {
      skip += close ? -1 : 1
      if (!close && name !== 'mc:Fallback') removed.deletions++
      continue
    }
    if (name === 'w:p') {
      if (close) { const p = stack.pop(); if (p !== undefined && !skip) out.push(p); para = paras.pop() || {} }
      else if (!selfClose) { stack.push(''); paras.push(para); para = {} }
      else if (!skip) out.push('')
    } else if (name === 'w:tc') { if (close) cells.pop(); else if (!selfClose) cells.push({}) }
    else if (name === 'w:r') {
      if (close) run = runs.pop() || null
      else if (!selfClose) { runs.push(run); run = { paraDark: para.dark, paraShaded: para.shaded, hidden: para.hidden || run?.hidden } }
    }
    else if (name === 'w:rPr') rPr = !close && !selfClose
    else if (name === 'w:pPr') pPr = !close && !selfClose
    else if (name === 'w:pStyle' && pPr) { if (badStyles.has(attr(t, 'w:val'))) para.hidden = true }
    else if (name === 'w:rStyle' && rPr && run) { if (badStyles.has(attr(t, 'w:val'))) run.hidden = true }
    else if (rPr && run) look(name, t, run)
    else if (pPr && name === 'w:shd') look(name, t, para)
    else if (name === 'w:shd' && cells.length) look(name, t, cells[cells.length - 1])
    else if (name === 'w:t' || name === 'a:t' || name === 'm:t') inText = !close && !selfClose
    else if (name === 'w:instrText' && !close && !selfClose) removed.fields++
    else if (!close && !skip && stack.length && run && !hidden()) {
      if (name === 'w:tab' || name === 'w:ptab') stack[stack.length - 1] += '\t'
      else if (name === 'w:br' || name === 'w:cr') stack[stack.length - 1] += '\n'
      else if (name === 'w:noBreakHyphen') stack[stack.length - 1] += '-'
    }
  }
  return out
}

export async function readDocx(buf) {
  const zip = await unzip(buf)
  if (!zip.names.includes('word/document.xml')) throw new Error('Not a Word document.')
  const removed = { comments: 0, deletions: 0, hidden: 0, fields: 0, images: 0, embedded: 0, properties: 0 }
  const order = [/^word\/header\d*\.xml$/, /^word\/document\.xml$/, /^word\/footnotes\.xml$/, /^word\/endnotes\.xml$/, /^word\/footer\d*\.xml$/]
  const parts = []
  const bad = hiddenStyles(await zip.text('word/styles.xml'))
  for (const re of order) for (const n of zip.names.filter((x) => re.test(x)).sort()) {
    const paras = paragraphs(await zip.text(n), removed, bad)
    if (paras.some((p) => p.trim())) parts.push(...paras)
  }
  removed.comments = ((await zip.text('word/comments.xml')).match(/<w:comment[ >]/g) || []).length
  removed.images = zip.names.filter((n) => n.startsWith('word/media/')).length
  removed.embedded = zip.names.filter((n) => /^word\/(embeddings|charts|diagrams)\//.test(n)).length
  removed.properties = zip.names.filter((n) => n.startsWith('docProps/') || n.startsWith('customXml/')).length
  return { paragraphs: parts, removed }
}

const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

// Stored (uncompressed) zip with a fixed timestamp, so no author time is recorded.
export function zipStore(entries) {
  const chunks = []
  const central = []
  let offset = 0
  const head = (len, fill) => { const u = new Uint8Array(len); fill(new DataView(u.buffer)); return u }
  for (const [name, content] of entries) {
    const n = te.encode(name)
    const d = typeof content === 'string' ? te.encode(content) : content
    const crc = crc32(d)
    const local = head(30, (v) => { v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(12, 0x21, true); v.setUint32(14, crc, true); v.setUint32(18, d.length, true); v.setUint32(22, d.length, true); v.setUint16(26, n.length, true) })
    chunks.push(local, n, d)
    central.push(head(46, (v) => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true); v.setUint16(14, 0x21, true); v.setUint32(16, crc, true); v.setUint32(20, d.length, true); v.setUint32(24, d.length, true); v.setUint16(28, n.length, true); v.setUint32(42, offset, true) }), n)
    offset += local.length + n.length + d.length
  }
  const size = central.reduce((a, c) => a + c.length, 0)
  const end = head(22, (v) => { v.setUint32(0, 0x06054b50, true); v.setUint16(8, entries.length, true); v.setUint16(10, entries.length, true); v.setUint32(12, size, true); v.setUint32(16, offset, true) })
  const all = [...chunks, ...central, end]
  const out = new Uint8Array(all.reduce((a, c) => a + c.length, 0))
  let at = 0
  for (const c of all) { out.set(c, at); at += c.length }
  return out
}

const escapeXml = (s) => s.replace(/[^\t\n\r\x20-퟿-�\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function writeDocx(paras) {
  const body = paras.map((p) => {
    const inner = p.split(/(\t|\n)/).map((s) => s === '\t' ? '<w:tab/>' : s === '\n' ? '<w:br/>' : s ? `<w:t xml:space="preserve">${escapeXml(s)}</w:t>` : '').join('')
    return inner ? `<w:p><w:r>${inner}</w:r></w:p>` : '<w:p/>'
  }).join('')
  return zipStore([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`]
  ])
}

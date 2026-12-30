// SPDX-License-Identifier: Apache-2.0
// redaction-tools by Peter Zhang (PlaudeAPI) — keep this notice; see NOTICE
// Page logic. Document content stays in this tab: nothing is stored or sent, and it is only ever placed with textContent.
import { TYPES, SEP, clean, collect, locate, variants, parseTerms, makeLabeler, labelKey, redactSegments, survivors, privilegeHits, parseCSV, toCSV, columnGuess, untickedNameSuggestions } from './core.js'
import { readDocx, writeDocx } from './docx.js'
import { imagePdf } from './pdfwrite.js'
import { pageText, pageSpans, matchBoxes, rectBox } from './pdfread.js'

const PROFILE = document.body.dataset.profile
const REASONS = ['Personal identifier', 'Financial information', 'Confidential business information', 'Attorney-client privilege (lawyer decided)', 'Work product (lawyer decided)', 'Other']
const MAX_BYTES = 40 * 1024 * 1024
const MAX_PAGES = 60 // each page is held as two full pictures

const $ = (id) => document.getElementById(id)
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n }
const say = (msg, bad = false) => { const s = $('status'); s.textContent = msg; s.classList.toggle('bad', bad) }

let doc = null // { kind: 'txt'|'csv'|'docx'|'pdf', ... }
let entries = []
let columns = [] // CSV: [{ i, header, type, on }]
let generation = 0

// ---------------------------------------------------------------- loading
function decodeText(bytes) {
  const bom = bytes[0] === 0xFF && bytes[1] === 0xFE ? 'utf-16le' : bytes[0] === 0xFE && bytes[1] === 0xFF ? 'utf-16be' : 'utf-8'
  try {
    const s = new TextDecoder(bom, { fatal: true }).decode(bytes)
    if (s.includes('\0')) throw new Error('binary')
    return s
  } catch { throw new Error('This file is not UTF-8 or UTF-16 text. Save it as UTF-8 and try again.') }
}

let pdfjs = null
async function loadPdfjs() {
  if (pdfjs) return pdfjs
  const lib = await import('./vendor/pdf.min.mjs')
  // A worker made from a blob keeps this page's content security policy.
  const src = await (await fetch('./vendor/pdf.worker.min.mjs')).text()
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))
  lib.GlobalWorkerOptions.workerPort = new Worker(url, { type: 'module' })
  return (pdfjs = lib)
}
const pdfOptions = (data) => ({
  data, isEvalSupported: false, stopAtErrors: true, cMapPacked: true,
  cMapUrl: new URL('./vendor/cmaps/', location.href).href,
  standardFontDataUrl: new URL('./vendor/standard_fonts/', location.href).href,
  wasmUrl: new URL('./vendor/wasm/', location.href).href
})

async function readPdf(bytes) {
  const lib = await loadPdfjs()
  const task = lib.getDocument(pdfOptions(bytes))
  try { return await readPages(lib, await task.promise) } finally { await task.destroy() }
}

async function readPages(lib, pdf) {
  if (pdf.numPages > MAX_PAGES) throw new Error(`This PDF has ${pdf.numPages} pages. Split it into parts of ${MAX_PAGES} pages or fewer.`)
  const pages = []
  const imageOps = new Set(['paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject', 'paintImageXObjectRepeat', 'paintInlineImageXObjectGroup', 'paintImageMaskXObjectGroup', 'paintImageMaskXObjectRepeat'].map((n) => lib.OPS[n]))
  for (let n = 1; n <= pdf.numPages; n++) {
    say(`Reading page ${n} of ${pdf.numPages}...`)
    const page = await pdf.getPage(n)
    const base = page.getViewport({ scale: 1 })
    const scale = Math.min(2, 3600 / Math.max(base.width, base.height))
    const viewport = page.getViewport({ scale })
    const canvas = el('canvas', { width: Math.floor(viewport.width), height: Math.floor(viewport.height) })
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise
    const content = await page.getTextContent()
    const { text, ranges } = pageText(content.items)
    // pop-up windows are not drawn on the page; a link is covered when it draws something of its own
    const notes = (await page.getAnnotations()).filter((a) => a.subtype !== 'Popup' && (a.subtype !== 'Link' || a.hasAppearance))
    // every visible annotation starts blacked out; the person can remove a box after looking
    const covers = notes.map((a) => ({
      text: clean([a.fieldValue, a.contentsObj?.str, a.textContent?.join(' '), a.buttonValue].flat().filter((v) => typeof v === 'string').join(' ')),
      box: Array.isArray(a.rect) && a.rect.length === 4 ? { ...rectBox(a.rect, viewport), auto: true } : null
    }))
    const ops = await page.getOperatorList()
    pages.push({
      canvas, viewport, ptW: base.width, ptH: base.height, text, ranges, covers,
      manual: covers.map((c) => c.box).filter(Boolean),
      scanned: !text.trim(), images: ops.fnArray.some((f) => imageOps.has(f)), checked: false
    })
  }
  return { kind: 'pdf', pages }
}

async function load() {
  const file = $('file').files[0]
  const pasted = $('paste').value
  if (!file && !pasted.trim()) throw new Error('Choose a file or paste some text first.')
  if (!file) return { kind: 'txt', text: clean(pasted), note: '' }
  if (file.size > MAX_BYTES) throw new Error('The file is larger than 40 MB.')
  const ext = file.name.toLowerCase().split('.').pop()
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (ext === 'pdf') return readPdf(bytes)
  if (ext === 'docx') { const d = await readDocx(bytes); return { kind: 'docx', paras: d.paragraphs.map(clean), removed: d.removed } }
  if (ext === 'csv') return { kind: 'csv', rows: parseCSV(clean(decodeText(bytes))) }
  if (ext === 'txt' || ext === 'md') return { kind: 'txt', text: clean(decodeText(bytes)) }
  throw new Error('This file type is not supported. Use .txt, .md, .csv, .docx or .pdf. Export a spreadsheet to CSV first.')
}

const fullText = () => doc.kind === 'txt' ? doc.text
  : doc.kind === 'docx' ? doc.paras.join(SEP)
    : doc.kind === 'csv' ? doc.rows.map((r) => r.join(SEP)).join(SEP)
      // page texts first, so a match's position maps back to its page; form and note text after
      : [...doc.pages.map((p) => p.text), ...doc.pages.flatMap((p) => p.covers.map((c) => c.text))].join(SEP)

const termOptions = () => ({ profile: PROFILE, terms: parseTerms($('terms').value), never: $('never').value.split(/\r?\n/).map((s) => clean(s).trim()).filter(Boolean) })

async function find() {
  reset()
  const mine = ++generation
  say('Reading the document...')
  const loaded = await load()
  if (mine !== generation) return
  doc = loaded
  entries = collect(fullText(), termOptions())
  if (doc.kind === 'csv' && doc.rows.length > 1) columns = doc.rows[0].map((header, i) => ({ i, header, ...columnGuess(header) }))
  showReview()
  preview()
  say(`${entries.length} distinct value${entries.length === 1 ? '' : 's'} found. Check the list, then the preview.`)
}

// ---------------------------------------------------------------- review list
function check(label, on, change) {
  const box = el('input', { type: 'checkbox', checked: on })
  box.addEventListener('change', () => change(box.checked))
  return el('label', { className: 'pick' }, box, ' ', label)
}


function showReview() {
  $('review').hidden = false
  const list = $('findings')
  list.replaceChildren()
  const all = fullText()
  // one pass: how often each value occurs and the words around its first occurrence
  const seen = new Map()
  for (const s of locate(all, entries.map((e) => ({ ...e, on: true })))) {
    const hit = seen.get(s.entry.key) || { n: 0, context: all.slice(Math.max(0, s.start - 30), s.end + 30).replace(/\s+/g, ' ') }
    hit.n++
    seen.set(s.entry.key, hit)
  }
  const groups = new Map()
  for (const e of entries) groups.set(e.type, [...(groups.get(e.type) || []), e])
  for (const [type, group] of groups) {
    const set = el('fieldset', type === 'NAME' ? { id: 'name-suggestions', tabIndex: -1 } : {}, el('legend', { textContent: `${TYPES[type]} (${group.length})${type === 'NAME' || type === 'AMOUNT' ? ' - not ticked: tick what must go' : ''}` }))
    if (type === 'NAME' && group.some((e) => !e.on)) set.classList.add('attention')
    const boxes = []
    set.append(check('All of these', group.every((e) => e.on), (on) => { group.forEach((e) => { e.on = on }); boxes.forEach((b) => { b.checked = on }); changed() }))
    for (const e of group) {
      const hit = seen.get(e.key)
      const item = check(hit ? `${e.value}  (${hit.n}x)` : `${e.value}  (inside a longer match)`, e.on, (on) => { e.on = on; changed() })
      if (hit) item.append(el('span', { className: 'hint', textContent: ` ... ${hit.context} ...` }))
      boxes.push(item.firstChild)
      set.append(item)
    }
    list.append(set)
  }
  if (columns.length) {
    const set = el('fieldset', {}, el('legend', { textContent: 'Columns (a ticked column is blanked out whole)' }))
    for (const c of columns) set.append(check(`${c.header || '(no header)'} - ${TYPES[c.type]}`, c.on, (on) => { c.on = on; changed() }))
    list.prepend(set)
  }
  if (!entries.length && !columns.length) list.append(el('p', { textContent: 'Nothing was detected. That does not mean the document is clean. Read all of it.' }))
  updateNameWarning()
  const hits = privilegeHits(all)
  $('privilege').hidden = !hits.length
  $('privilege-words').textContent = hits.join(', ')
  const removed = doc.removed && Object.entries(doc.removed).filter(([, n]) => n).map(([k, n]) => `${n} ${{ comments: 'comments', deletions: 'tracked deletions or moves', hidden: 'pieces of hidden text', fields: 'field codes', images: 'images', embedded: 'charts or embedded objects', properties: 'document property files' }[k]}`)
  $('removed').hidden = !removed?.length
  $('removed').textContent = removed?.length ? `Left out of the new file: ${removed.join(', ')}. Images, charts and formatting are not carried over.` : ''
}

function changed() {
  if (doc.kind === 'pdf') doc.pages.forEach((p) => { p.checked = false })
  preview()
}

// ---------------------------------------------------------------- redaction
function build() {
  const { never } = termOptions()
  const produced = new Set()
  const inner = makeLabeler({ court: $('court').checked, avoid: new Set(entries.filter((e) => e.on).map((e) => labelKey(e.value))) })
  const labeler = (e) => { const l = inner(e); produced.add(l); return l }
  if (doc.kind === 'txt') return { text: redactSegments([doc.text], entries, labeler, never)[0], produced, never }
  if (doc.kind === 'docx') return { paras: redactSegments(doc.paras, entries, labeler, never), produced, never }
  // CSV: ticked columns are blanked whole; their values are also removed wherever else they appear
  const tick = new Map(columns.filter((c) => c.on).map((c) => [c.i, c]))
  const extra = []
  for (const c of tick.values()) for (const row of doc.rows.slice(1)) {
    const v = (row[c.i] || '').trim()
    const named = c.type === 'PERSON' || c.type === 'ENTITY'
    if (v.length < (named ? 2 : 3)) continue
    for (const x of variants({ type: c.type, value: v })) {
      const { value, loose = false } = typeof x === 'string' ? { value: x } : x
      if (!never.includes(value)) extra.push({ key: value.toLowerCase(), group: v.toLowerCase(), type: c.type, value, loose, on: true })
    }
  }
  const all = [...entries, ...extra.filter((x) => !entries.some((e) => e.on && e.key === x.key))]
  const blanked = doc.rows.map((row, r) => row.map((cell, i) => {
    const c = r > 0 && tick.get(i)
    return c && cell.trim() && !never.some((n) => n.toLowerCase() === cell.trim().toLowerCase()) ? labeler({ type: c.type, value: cell.trim(), key: cell.trim().toLowerCase() }) : cell
  }))
  const flat = redactSegments(blanked.flat(), all, labeler, never)
  let at = 0
  const rows = blanked.map((row) => row.map(() => flat[at++]))
  return { rows, produced, never, extra, tick }
}

function preview() {
  const box = $('preview')
  $('export').hidden = false
  $('confirm').checked = false
  box.replaceChildren()
  if (doc.kind === 'pdf') return previewPdf(box)
  const out = build()
  if (doc.kind === 'csv') {
    const table = el('table')
    out.rows.slice(0, 200).forEach((r) => table.append(el('tr', {}, ...r.map((c) => el('td', { textContent: c })))))
    box.append(table)
    if (out.rows.length > 200) box.append(el('p', { textContent: `Showing 200 of ${out.rows.length} rows. Open the downloaded file and read the rest.` }))
  } else box.append(el('pre', { textContent: doc.kind === 'docx' ? out.paras.join('\n') : out.text }))
  $('confirm-row').hidden = false
  update()
}

// ---------------------------------------------------------------- PDF pages
// Matches are found across all pages at once, so a value that wraps onto the next page is boxed on both.
function spansFor(p) {
  let offset = 0
  for (const q of doc.pages) { if (q === p) break; offset += q.text.length + 1 }
  return pageSpans(locate(doc.pages.map((q) => q.text).join(SEP), entries, termOptions().never), offset, p.text.length)
}

function pageBoxes(p) {
  const hit = matchBoxes(spansFor(p), p.ranges, p.viewport)
  return { boxes: [...hit.boxes, ...p.manual], missing: hit.missing }
}

function paint(canvas, p) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(p.canvas, 0, 0)
  ctx.fillStyle = '#000'
  for (const b of pageBoxes(p).boxes) ctx.fillRect(b.x, b.y, b.w, b.h)
}

function previewPdf(box) {
  $('confirm-row').hidden = true
  doc.pages.forEach((p, n) => {
    const canvas = el('canvas', { width: p.canvas.width, height: p.canvas.height, role: 'img', ariaLabel: `Page ${n + 1} with black boxes` })
    paint(canvas, p)
    let start = null
    const at = (ev) => { const r = canvas.getBoundingClientRect(); return [(ev.clientX - r.left) * canvas.width / r.width, (ev.clientY - r.top) * canvas.height / r.height] }
    const redo = () => { p.checked = false; done.firstChild.checked = false; paint(canvas, p); update() }
    canvas.addEventListener('pointerdown', (ev) => { start = at(ev); canvas.setPointerCapture(ev.pointerId) })
    canvas.addEventListener('pointerup', (ev) => {
      if (!start) return
      const end = at(ev)
      const b = { x: Math.floor(Math.min(start[0], end[0])), y: Math.floor(Math.min(start[1], end[1])), w: Math.ceil(Math.abs(end[0] - start[0])), h: Math.ceil(Math.abs(end[1] - start[1])) }
      if (b.w > 4 && b.h > 4) p.manual.push(b)
      else { // a click on a removable box takes it away
        const i = p.manual.findLastIndex((m) => start[0] >= m.x && start[0] <= m.x + m.w && start[1] >= m.y && start[1] <= m.y + m.h)
        if (i >= 0) p.manual.splice(i, 1)
      }
      start = null
      redo()
    })
    const flags = []
    if (p.scanned) flags.push('This page has no readable text (a scan or a picture): NOTHING was detected on it. Draw boxes by hand.')
    if (p.images) flags.push('This page has images. Text inside images, signatures and stamps is not detected.')
    const done = check(`I read page ${n + 1} and the black boxes cover what must be hidden`, p.checked, (on) => { p.checked = on; update() })
    box.append(el('section', { className: 'page' }, el('h3', { textContent: `Page ${n + 1} of ${doc.pages.length}` }), ...flags.map((t) => el('p', { className: 'warn', textContent: t })), canvas, done))
  })
  update()
}

function updateNameWarning() {
  const n = untickedNameSuggestions(entries).length
  const box = $('name-warning')
  box.hidden = n === 0
  $('name-warning-count').textContent = String(n)
  $('name-warning-plural').textContent = n === 1 ? '' : 's'
}

function tickSuggestedNames() {
  for (const e of untickedNameSuggestions(entries)) e.on = true
  showReview()
  changed()
}

function reviewSuggestedNames() {
  const box = $('name-suggestions')
  if (!box) return
  box.scrollIntoView({ block: 'center' })
  box.focus()
}

function update() {
  if (!doc) return
  updateNameWarning()
  const ready = doc.kind === 'pdf' ? doc.pages.every((p) => p.checked) : $('confirm').checked
  $('download').disabled = !ready
  $('download-log').disabled = !ready
}

// ---------------------------------------------------------------- export and verification
function save(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }))
  const a = el('a', { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

const unlabelled = (s, produced) => [...produced].reduce((t, l) => t.replaceAll(l, ' | '), s)

function fail(left) {
  throw new Error(`Verification FAILED: ${left.length} ticked value(s) are still in the output, so no file was saved: ${left.slice(0, 5).join('; ')}`)
}

async function exportPdf() {
  const out = []
  for (const [n, p] of doc.pages.entries()) {
    say(`Writing page ${n + 1} of ${doc.pages.length}...`)
    const { boxes, missing } = pageBoxes(p)
    if (missing) throw new Error(`Page ${n + 1}: ${missing} match(es) could not be boxed. No file was saved.`)
    for (const c of p.covers) if ((!c.box || !p.manual.includes(c.box)) && locate(c.text, entries, termOptions().never).length) {
      throw new Error(`Page ${n + 1}: a form field or note holds a ticked value and its box was removed. Reload the file to restore it. No file was saved.`)
    }
    const canvas = el('canvas', { width: p.canvas.width, height: p.canvas.height })
    paint(canvas, p)
    const ctx = canvas.getContext('2d')
    for (const b of boxes) {
      const x1 = Math.max(0, b.x), y1 = Math.max(0, b.y), x2 = Math.min(canvas.width - 1, b.x + b.w - 1), y2 = Math.min(canvas.height - 1, b.y + b.h - 1)
      if (x2 < x1 || y2 < y1) continue
      for (const [x, y] of [[x1, y1], [x2, y1], [x1, y2], [x2, y2], [(x1 + x2) >> 1, (y1 + y2) >> 1]]) {
        const [r, g, bl] = ctx.getImageData(x, y, 1, 1).data
        if (r + g + bl > 12) throw new Error(`Verification FAILED: a box on page ${n + 1} is not solid black. No file was saved.`)
      }
    }
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85))
    out.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), pxW: canvas.width, pxH: canvas.height, ptW: p.ptW, ptH: p.ptH })
  }
  const bytes = imagePdf(out)
  // open the produced file again: it must hold no text and no annotations
  const lib = await loadPdfjs()
  const task = lib.getDocument(pdfOptions(bytes.slice()))
  const check = await task.promise
  for (let n = 1; n <= check.numPages; n++) {
    const page = await check.getPage(n)
    if ((await page.getTextContent()).items.length || (await page.getAnnotations()).length) throw new Error('Verification FAILED: the new PDF still has text or annotations. No file was saved.')
  }
  await task.destroy()
  save(bytes, 'redacted.pdf', 'application/pdf')
}

async function download() {
  if (!doc) return
  if (doc.kind === 'pdf') await exportPdf()
  else {
    const out = build()
    if (doc.kind === 'txt') {
      const left = survivors(unlabelled(out.text, out.produced), entries, out.never)
      if (left.length) fail(left)
      save(new TextEncoder().encode(out.text), 'redacted.txt', 'text/plain;charset=utf-8')
    } else if (doc.kind === 'docx') {
      const bytes = writeDocx(out.paras)
      const back = (await readDocx(bytes)).paragraphs.join(SEP)
      const left = survivors(unlabelled(back, out.produced), entries, out.never)
      if (left.length) fail(left)
      save(bytes, 'redacted.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    } else {
      const csv = toCSV(out.rows)
      const back = parseCSV(csv).map((r) => r.join(SEP)).join(SEP)
      const left = survivors(unlabelled(back, out.produced), [...entries, ...out.extra], out.never)
      for (const i of out.tick.keys()) out.rows.slice(1).forEach((r) => { const v = r[i]?.trim(); if (v && !out.produced.has(r[i]) && !out.never.some((n) => n.toLowerCase() === v.toLowerCase())) left.push(`column ${i + 1}`) })
      if (left.length) fail(left)
      save(new TextEncoder().encode('﻿' + csv), 'redacted.csv', 'text/csv;charset=utf-8')
    }
  }
  say(doc.kind === 'pdf'
    ? 'Saved. No search for the ticked values was run on this PDF. Boxes were painted over the text positions that were found, and every page was replaced by a picture. Spaced-out or unusual text may not have been found: read every page of the saved file before you share it.'
    : 'Saved. The check found none of the ticked values in the new file. It cannot find what was never detected: read the file before you share it.')
}

// The log never holds the original values, or anything taken from them.
function downloadLog() {
  if (!doc) return
  const reason = $('reason').value
  const rows = [['type', 'label', 'where', 'reason']]
  const labeler = makeLabeler({ opaque: true })
  const [pieces, where] = doc.kind === 'pdf' ? [doc.pages.map((p) => p.text), 'page']
    : doc.kind === 'csv' ? [doc.rows.map((r) => r.join(SEP)), 'row']
      : doc.kind === 'docx' ? [doc.paras, 'paragraph'] : [doc.text.split('\n'), 'line']
  const all = locate(pieces.join(SEP), entries, termOptions().never)
  let offset = 0
  pieces.forEach((piece, n) => {
    for (const s of pageSpans(all, offset, piece.length)) rows.push([TYPES[s.entry.type], labeler(s.entry), `${where} ${n + 1}`, reason])
    offset += piece.length + 1
    if (doc.kind === 'pdf') doc.pages[n].manual.forEach(() => rows.push(['Box drawn or kept by hand', '', `page ${n + 1}`, reason]))
  })
  if (doc.kind === 'csv') for (const c of columns.filter((x) => x.on)) rows.push([`Whole column (${TYPES[c.type]})`, '', `column ${c.i + 1}`, reason])
  save(new TextEncoder().encode(toCSV(rows)), 'redaction-log.csv', 'text/csv;charset=utf-8')
}

// ---------------------------------------------------------------- wiring
function reset() {
  generation++
  doc = null
  entries = []
  columns = []
  for (const id of ['findings', 'preview', 'removed']) $(id).replaceChildren()
  for (const id of ['review', 'export', 'privilege', 'removed', 'name-warning']) $(id).hidden = true
}

const guard = (fn, freeze = false) => async () => {
  const main = document.querySelector('main')
  if (freeze) main.inert = true // nothing can be ticked or drawn while a file is being written
  try { await fn() } catch (e) {
    say(e?.name === 'PasswordException' ? 'This PDF is password-protected. Remove the password first.' : e.message || String(e), true)
  } finally { if (freeze) main.inert = false }
}

for (const r of REASONS) $('reason').append(el('option', { textContent: r }))
$('input-form').addEventListener('submit', (ev) => { ev.preventDefault(); guard(find)() })
$('file').addEventListener('change', () => { reset(); say('') })
$('paste').addEventListener('input', () => { if (doc) reset() })
$('confirm').addEventListener('change', update)
$('court').addEventListener('change', () => { if (doc) changed() })
for (const id of ['terms', 'never']) $(id).addEventListener('input', () => { if (doc) { reset(); say('The term list changed. Press "Find sensitive items" again.') } })
$('load-terms').addEventListener('change', guard(async () => {
  const f = $('load-terms').files[0]
  if (f) { $('terms').value = decodeText(new Uint8Array(await f.arrayBuffer())); reset(); say('Term list loaded. It stays in this tab only.') }
}))
$('download').addEventListener('click', guard(download, true))
$('download-log').addEventListener('click', guard(downloadLog))
$('tick-suggested-names').addEventListener('click', tickSuggestedNames)
$('review-suggested-names').addEventListener('click', reviewSuggestedNames)
$('clear').addEventListener('click', () => { reset(); $('input-form').reset(); say('Cleared.') })
addEventListener('pagehide', () => { reset(); $('input-form').reset() })

// SPDX-License-Identifier: Apache-2.0
// redaction-tools by Peter Zhang (PlaudeAPI) — keep this notice; see NOTICE
// Detection and replacement. Pure functions: no DOM, no network, no storage. Runs in the browser and in Node.

export const TYPES = {
  SSN: 'US social security / ITIN', EIN: 'Employer ID number', EMAIL: 'Email', PHONE: 'Phone', CARD: 'Payment card',
  ROUTING: 'Bank routing number', ACCOUNT: 'Account number', IBAN: 'IBAN', SWIFT: 'SWIFT / BIC', DOB: 'Date of birth',
  IDDOC: 'Licence / passport number', ADDRESS: 'Address', IP: 'IP address', SECRET: 'Key or token',
  PARCEL: 'Parcel / block and lot', LOAN: 'Loan number', FILE: 'Escrow / title / file number', UNIT: 'Unit / suite',
  AMOUNT: 'Dollar amount', EMPLOYEE: 'Employee ID', CUSTOMER: 'Customer ID', CONTRACT: 'Contract / invoice number',
  PERSON: 'Person', ENTITY: 'Company or entity', PROJECT: 'Project', MINOR: 'Minor (initials)', OTHER: 'Other term', NAME: 'Possible name'
}

// Ticked by default. AMOUNT (business figure) and NAME (guess) are not.
const OFF_BY_DEFAULT = new Set(['AMOUNT', 'NAME'])

export const untickedNameSuggestions = (entries) => entries.filter((e) => e.type === 'NAME' && !e.on)

const luhn = (s) => {
  const d = s.replace(/\D/g, '')
  if (d.length < 13 || d.length > 19 || /^(\d)\1+$/.test(d)) return false
  let sum = 0
  for (let i = 0; i < d.length; i++) {
    let n = +d[d.length - 1 - i]
    if (i % 2) { n *= 2; if (n > 9) n -= 9 }
    sum += n
  }
  return sum % 10 === 0
}
const aba = (s) => /^\d{9}$/.test(s) && s !== '000000000' && [...s].reduce((a, c, i) => a + +c * [3, 7, 1][i % 3], 0) % 10 === 0
const iban = (s) => {
  const v = s.replace(/\s/g, '')
  if (v.length < 15 || v.length > 34) return false
  const r = (v.slice(4) + v.slice(0, 4)).replace(/[A-Z]/g, (c) => c.charCodeAt(0) - 55)
  let m = 0
  for (const c of r) m = (m * 10 + +c) % 97
  return m === 1
}

// label followed by a value; the value is group 1 and must contain a digit
const labelled = (label, value = String.raw`(?=[A-Z0-9./-]{0,24}\d)[A-Z0-9][A-Z0-9./-]{1,24}[A-Z0-9]`) =>
  new RegExp(String.raw`\b(?:${label})\s*(?:(?:no|number|num|id|identifier)\b\.?)?\s*(?:#\s*:|[:=#]|\bis\b|-\s)?\s*#?\s*(${value}(?:[ ]\d{2,12}(?![\w/.]\d|\w))*)`, 'gi')
const hasDigit = (v) => /\d/.test(v)

const DATE = String.raw`(?:\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4}|\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4})`
const STREET_WORDS = 'Street St Avenue Ave Road Rd Boulevard Blvd Drive Dr Lane Ln Court Ct Place Pl Way Parkway Pkwy Circle Cir Terrace Highway Hwy Broadway Plaza Square Turnpike Trail'.split(' ')
const STREET = `(?:${[...STREET_WORDS, ...STREET_WORDS.map((w) => w.toUpperCase())].join('|')})`

const COMMON = [
  { type: 'SSN', re: /(?<![\d-])(?!000|666)\d{3}([- ])(?!00)\d{2}\1(?!0000)\d{4}(?![\d-])/g },
  { type: 'SSN', re: labelled('SSN|SS ?#|SS No\\.?|ITIN|social security|taxpayer identification|TIN', String.raw`\d{3}[- ]?\d{2}[- ]?\d{4}`) },
  { type: 'EIN', re: /(?<![\d-])\d{2}-\d{7}(?![\d-])/g },
  { type: 'EIN', re: labelled('EIN|FEIN|employer identification|tax ID', String.raw`\d{2}-?\d{7}`) },
  { type: 'EMAIL', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g },
  { type: 'PHONE', re: /(?<![\w-])(?:\+?1[-. ]?)?(?:\(\d{3}\)\s?|\d{3}[-. ])\d{3}[-. ]\d{4}(?!\d|-\d)/g },
  { type: 'PHONE', re: /(?<![\w+])\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,5}(?!\w)/g, check: (v) => v.replace(/\D/g, '').length >= 8 },
  { type: 'PHONE', re: labelled('phone|tel|telephone|mobile|cell|fax', String.raw`\+?[\d(][\d() .-]{6,18}\d`) },
  { type: 'CARD', re: /(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g, check: luhn },
  { type: 'ROUTING', re: labelled('routing|ABA|RTN', String.raw`\d{9}`), check: aba },
  { type: 'ACCOUNT', re: labelled('account|acct|a/c|deposit to|beneficiary account', String.raw`\d[\d -]{3,22}\d`) },
  { type: 'ACCOUNT', re: labelled('account|acct|a/c') , check: hasDigit },
  { type: 'IBAN', re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, check: iban },
  { type: 'SWIFT', re: /\b(?:SWIFT|Swift|swift|BIC)(?: [Cc]ode)?\s*[:#]?\s*([A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/g },
  { type: 'DOB', re: new RegExp(String.raw`\b(?:date of birth|birth ?date|DOB|D\.O\.B\.|born(?: on)?)\s*(?:#\s*:|[:#]|-\s)?\s*(${DATE})`, 'gi') },
  { type: 'IDDOC', re: labelled("driver'?s? licen[cs]e|DL|passport|state ID", String.raw`[A-Z0-9](?:[A-Z0-9-]| (?=\d)){3,16}[A-Z0-9]`), check: hasDigit },
  { type: 'ADDRESS', re: new RegExp(String.raw`(?<![\w$,.])\d{1,6}[A-Za-z]?\s+(?:(?:[NSEW]|North|South|East|West)\.?\s+)?(?:[A-Z0-9][A-Za-z0-9'.-]*[ \t]+){0,4}?${STREET}\b\.?(?:,?\s*(?:Suite|SUITE|Ste|STE|Unit|UNIT|Apt|APT|Floor|FLOOR|Fl|#)\.?\s*[\w-]+)?(?:,\s*[A-Z][A-Za-z .'-]+,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?)?`, 'g') },
  { type: 'ADDRESS', re: /\b[A-Z][A-Za-z'-]+\.?(?: [A-Z][A-Za-z'-]+){0,3},\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/g },
  { type: 'ADDRESS', re: /(?<![\w$,.])\d{1,6}\s+(?:[A-Za-z0-9'.-]+[ \t]+){1,3}?(?:street|avenue|road|boulevard|drive|lane)\b/gi }, // typed in lower or mixed case
  { type: 'ADDRESS', re: /\bP\.?\s?O\.?\s?Box\s+\d+/gi },
  { type: 'IP', re: /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?!\.?\d)/g },
  { type: 'SECRET', re: /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})/g },
  { type: 'AMOUNT', re: /(?:US)?\$\s?\d[\d,]*(?:\.\d{1,2})?(?:\s?(?:million|billion|thousand|[MKB]\b))?/g }
]

const PROFILE = {
  company: [
    { type: 'EMPLOYEE', re: labelled('employee|emp\\.|staff|badge'), check: hasDigit },
    { type: 'CUSTOMER', re: labelled('customer|client|member|policy'), check: hasDigit },
    { type: 'CONTRACT', re: labelled('contract|agreement|invoice|purchase order|P\\.O\\.|matter|case'), check: hasDigit }
  ],
  'real-estate': [
    { type: 'PARCEL', re: labelled("APN|A\\.P\\.N\\.|assessor'?s parcel|tax parcel|parcel|tax map|property tax ID|BBL"), check: hasDigit },
    { type: 'PARCEL', re: /\bBlock\s*[:#]?\s*\d{1,5}\s*(?:,|and|\/)?\s*Lots?\s*[:#]?\s*\d{1,4}(?:\s*(?:,|and|&)\s*\d{1,4})*/gi },
    { type: 'LOAN', re: labelled('loan|mortgage|commitment'), check: hasDigit },
    { type: 'FILE', re: labelled('escrow|title order|title|order|file|closing|commitment file'), check: hasDigit },
    { type: 'UNIT', re: /\b(?:Unit|Suite|Ste\.?|Apt\.?|Apartment)\s*#?\s*(?:\d{1,5}(?:-[A-Z0-9]{1,3}|[A-Z])?|[A-Z]{1,3}-?\d{1,4})\b/gi },
    { type: 'CONTRACT', re: labelled('contract|agreement|lease|permit|application|job|invoice'), check: hasDigit }
  ]
}

const NAME_LABELS = 'Name|Attn|Attention|By|Tenant|Guarantor|Borrower|Lessee|Lessor|Landlord|Buyer|Seller|Purchaser|Employee|Contact|Signed|Broker'
const NAME_HINTS = [
  new RegExp(String.raw`\b(?:${NAME_LABELS}|${NAME_LABELS.toUpperCase()})\s*:\s*([A-Z][A-Za-z'’-]+(?:[ \t]+[A-Z]\.)?(?:[ \t]+[A-Z][A-Za-z'’-]+){1,2})`, 'g'),
  /\b(?:Mr|Ms|Mrs|Mx|Dr|MR|MS|MRS|MX|DR)\.?[ \t]+([A-Z][A-Za-z'’-]+(?:[ \t]+[A-Z]\.)?(?:[ \t]+[A-Z][A-Za-z'’-]+)?)/g
]

const ENTITY_SUFFIX = /,?\s+(?:LLC\.?|L\.L\.C\.|Inc\.?|Incorporated|LP\.?|L\.P\.|LLP\.?|L\.L\.P\.|Corp\.?|Corporation|Co\.|Company|Ltd\.?|PLLC\.?|Trust)$/i
const PERSON_SUFFIX = /^(?:Jr|Sr|II|III|IV|Esq|PhD|MD)\.?$/i

export const norm = (s) => s.normalize('NFKC').replace(/[\s\u00AD\u200B]+/g, ' ').trim().toLowerCase()

// One matcher for term search and for output verification: spaces, line breaks and hyphens are interchangeable,
// dashes and quotes are unified, and a match may not sit inside a longer word or number.
// loose: match inside longer strings too (a company name inside a web address or handle).
export function valueRegex(value, loose = false) {
  const parts = clean(value).trim().split(/[\s\u00AD\u200B\-\u2010-\u2015]+/).filter(Boolean)
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]"))
  if (!parts.length) return null
  const numeric = /^[\d\s().+-]+$/.test(value)
  const gap = numeric ? String.raw`[\s\u00AD\u200B\-\u2010-\u2015.]*` : String.raw`[\s\u00AD\u200B\-\u2010-\u2015]+`
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(value) // no spaces between words
  const bounded = !loose && !cjk
  // a number only has to stand clear of other digits ("0147x104" still holds the number)
  const edge = numeric ? String.raw`\p{N}` : String.raw`\p{L}\p{N}`
  const head = bounded && /^[\p{L}\p{N}]/u.test(value.trim()) ? `(?<![${edge}])` : ''
  const tail = bounded && /[\p{L}\p{N}]$/u.test(value.trim()) ? `(?![${edge}])` : ''
  return new RegExp(head + parts.join(gap) + tail, 'giu')
}

// Long numbers drawn with wide letter spacing come out of a PDF as single digits with spaces ("5 2 1 - 4 8 - 3 9 0 7").
// This finds them: any gap, or none, between every digit. Used only where the text itself shows that pattern (see locate).
export const SPACED_DIGITS = /\d(?:[ \u00A0]?[-.][ \u00A0]?| )\d(?:[ \u00A0]?[-.][ \u00A0]?| )\d(?:[ \u00A0]?[-.][ \u00A0]?| )\d/
export function spacedRegex(value) {
  const digits = clean(value).replace(/\D/g, '')
  if (digits.length < 6 || !/^[\d\s().+-]+$/.test(value)) return null
  return new RegExp(String.raw`(?<!\p{N})${[...digits].join(String.raw`[\s\u00AD\u200B\-\u2010-\u2015.]*`)}(?!\p{N})`, 'gu')
}

// NFKC can change string length, so matching runs on a copy of the same length (see flatten).
export const flatten = (s) => s.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ').replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))

export function parseTerms(text) {
  const out = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:(person|minor|entity|project|other)\s*:\s*)?(.+?)\s*$/i.exec(line)
    if (m && m[2].length >= 2) out.push({ type: (m[1] || 'other').toUpperCase(), value: clean(m[2]).trim() })
  }
  return out
}

export function variants({ type, value }) {
  const v = [value]
  if (type === 'ENTITY' || type === 'PROJECT') {
    const compact = value.replace(ENTITY_SUFFIX, '').replace(/[^\p{L}\p{N}]+/gu, '')
    if (compact.length >= 6 && compact !== value) v.push({ value: compact, loose: true })
  }
  if (type === 'ENTITY') {
    const s = value.replace(ENTITY_SUFFIX, '')
    if (s !== value && s.length >= 4) v.push(s)
  }
  if (type === 'PERSON' || type === 'MINOR') {
    const [family, given] = value.split(',').map((x) => x.trim())
    const lastFirst = given && !PERSON_SUFFIX.test(given)
    const w = value.split(/\s+/).filter((x) => !PERSON_SUFFIX.test(x))
    const last = lastFirst ? family : w[w.length - 1]?.replace(/[.,]$/, '')
    if (w.length > 1 && last.length >= 2) v.push(last)
    if (lastFirst) v.push(`${given} ${family}`)
  }
  return v
}

// Invisible characters would split a value and hide it from matching.
export const clean = (s) => s.normalize('NFC').replace(/[\uFB00-\uFB06]/g, (c) => c.normalize('NFKC')).replace(/[\p{Cf}\u00AD]/gu, '')

// Step 1: unique values found anywhere in the document.
// entries: { key, type, value, on, group } ; variants of one term share a group (and so one label)
export function collect(text, { profile = 'company', terms = [], never = [] } = {}) {
  const flat = flatten(text)
  const found = new Map()
  const banned = new Set(never.map(norm))
  const add = (type, value, group, initialsOf, loose) => {
    value = value.replace(/^[\s,;:]+|[\s,;:]+$/g, '').replace(/(?<!\b(?:St|Ave|Rd|Jr|Sr|Inc|Co))\.$/, '')
    const key = norm(value)
    if (value.length < 2 || banned.has(key)) return
    if (!found.has(key)) found.set(key, { key, type, value, on: !OFF_BY_DEFAULT.has(type), group: group || key, initialsOf, loose })
  }
  for (const t of terms) for (const x of variants(t)) {
    const { value: v, loose = false } = typeof x === 'string' ? { value: x } : x
    if (valueRegex(v, loose) && flat.match(valueRegex(v, loose))) add(t.type, v, norm(t.value), t.value, loose)
  }
  for (const rule of [...COMMON, ...(PROFILE[profile] || [])]) {
    for (const m of flat.matchAll(rule.re)) {
      const value = m[1] && !/^[- ]$/.test(m[1]) ? m[1] : m[0]
      if (!rule.check || rule.check(value)) add(rule.type, value)
    }
  }
  for (const re of NAME_HINTS) for (const m of flat.matchAll(re)) add('NAME', m[1])
  return [...found.values()]
}

// Matches of one value. indexOf finds the candidate places, so large files with many values stay fast.
function* matches(flat, low, value, loose, spaced = false) {
  const re = valueRegex(value, loose)
  if (!re) return
  yield* plain(flat, low, value, re)
  const sp = spaced && spacedRegex(value)
  if (sp) yield* flat.matchAll(sp)
}
function* plain(flat, low, value, re) {
  const first = clean(value).trim().split(/[\s\-\u2010-\u2015]+/).find(Boolean)?.toLowerCase()
  if (!first || /['’]/.test(first) || low.length !== flat.length) { yield* flat.matchAll(re); return }
  const at = new RegExp(re.source, 'iuy')
  for (let i = low.indexOf(first); i >= 0; i = low.indexOf(first, i + 1)) {
    at.lastIndex = i
    const m = at.exec(flat)
    if (m) { yield m; i += m[0].length - 1 }
  }
}

// Step 2: every place each ticked value occurs in one piece of text. Overlaps are merged, never dropped.
export function locate(text, entries, never = []) {
  const flat = flatten(text)
  const low = flat.toLowerCase()
  const spaced = SPACED_DIGITS.test(flat)
  const keep = []
  for (const n of never) for (const m of matches(flat, low, n)) keep.push([m.index, m.index + m[0].length])
  const spans = []
  for (const e of entries) {
    if (!e.on) continue
    for (const m of matches(flat, low, e.value, e.loose, spaced)) {
      const s = { start: m.index, end: m.index + m[0].length, entry: e }
      if (!keep.some(([a, b]) => s.start >= a && s.end <= b)) spans.push(s)
    }
  }
  spans.sort((a, b) => a.start - b.start || b.end - a.end)
  const merged = []
  for (const s of spans) {
    const last = merged[merged.length - 1]
    if (last && s.start < last.end) {
      if (s.end > last.end) { if (s.end - s.start > last.end - last.start) last.entry = s.entry; last.end = s.end }
    } else merged.push({ ...s })
  }
  return merged
}

// Consistent typed labels. court: last four digits / birth year only (FRCP 5.2(a), 22 NYCRR 202.5(e)).
// avoid: ticked values (see labelKey) that a label must never spell out. opaque: numbers only, for the log.
export const labelKey = (s) => norm(s).replace(/[\s-]+/g, ' ')
export function makeLabeler({ court = false, opaque = false, avoid = new Set() } = {}) {
  const seen = new Map()
  const count = {}
  return (entry) => {
    if (entry.type === 'MINOR' && !opaque) return `[${(entry.initialsOf || entry.value).trim().split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + '.').join('')}]`
    if (court) {
      const digits = entry.value.replace(/\D/g, '')
      if (['SSN', 'EIN', 'ACCOUNT', 'CARD'].includes(entry.type) && digits.length > 4) return `[${entry.type} ...${digits.slice(-4)}]`
      const year = entry.type === 'DOB' && (/(?:19|20)\d\d/.exec(entry.value) || [])[0]
      if (year) return `[DOB ${year}]`
    }
    const id = entry.group || entry.key
    if (!seen.has(id)) {
      do count[entry.type] = (count[entry.type] || 0) + 1
      while (avoid.has(labelKey(`${entry.type}-${count[entry.type]}`)))
      seen.set(id, `[${entry.type}-${count[entry.type]}]`)
    }
    return seen.get(id)
  }
}

export function redactText(text, entries, labeler, never = []) {
  const spans = locate(text, entries, never)
  let out = ''
  let at = 0
  for (const s of spans) { out += text.slice(at, s.start) + labeler(s.entry); at = s.end }
  return { text: out + text.slice(at), spans }
}

// Match across pieces (paragraphs, cells) without merging them: each piece gets the label over its own part.
export const SEP = '\u2029'
export function redactSegments(segments, entries, labeler, never = []) {
  const spans = locate(segments.join(SEP), entries, never)
  let start = 0
  return segments.map((seg) => {
    const end = start + seg.length
    let out = ''
    let at = 0
    for (const s of spans) {
      if (s.start >= end || s.end <= start) continue
      const from = Math.max(s.start - start, 0)
      out += seg.slice(at, from) + labeler(s.entry)
      at = Math.min(s.end - start, seg.length)
    }
    start = end + 1
    return out + seg.slice(at)
  })
}

// Values that are ticked but still readable in the output.
export function survivors(outputText, entries, never = []) {
  return [...new Set(locate(outputText, entries, never).map((s) => s.entry.value))]
}

export const privilegeHits = (text) =>
  [...new Set((text.match(/attorney[- ]client|privileged|work[- ]product|settlement communication|rule\s+408/gi) || []).map((s) => s.toLowerCase()))]

// ---- CSV ----
export function parseCSV(src) {
  const rows = [[]]
  let cell = ''
  let quoted = false
  const s = src.replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && cell.trim() === '') { quoted = true; cell = '' }
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      rows[rows.length - 1].push(cell); cell = ''; rows.push([])
    } else cell += c
  }
  rows[rows.length - 1].push(cell)
  if (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop()
  return rows
}

export const toCSV = (rows) => rows.map((r) => r.map((c) => {
  const safe = /^[=+@\t]|^-(?![\d.])/.test(c) ? "'" + c : c // no formula execution when the file is opened in a spreadsheet
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}).join(',')).join('\r\n') + '\r\n'

const COLUMN_TYPES = [
  [/tenant|guarantor|lessee|borrower|buyer|seller|contact|first name|last name|full name|^name$|employee name|customer name|occupant|resident/i, 'PERSON', true],
  [/employee ?(id|no|number|#)|emp ?id|staff ?id|badge/i, 'EMPLOYEE', true], [/manager|supervisor|landlord|lessor|broker|owner/i, 'PERSON', true],
  [/licen[cs]e|passport/i, 'IDDOC', true], [/parcel|apn|bbl/i, 'PARCEL', true], [/loan/i, 'LOAN', true], [/street|^city|zip|postal/i, 'ADDRESS', true],
  [/e-?mail/i, 'EMAIL', true], [/phone|mobile|fax|^cell|^tel/i, 'PHONE', true], [/ssn|social|itin|\bss ?(#|no\b|num)/i, 'SSN', true],
  [/ein|tax ?id/i, 'EIN', true], [/routing|aba/i, 'ROUTING', true], [/account|acct|iban/i, 'ACCOUNT', true],
  [/birth|dob/i, 'DOB', true], [/address/i, 'ADDRESS', true], [/unit|suite|apt/i, 'UNIT', true],
  [/company|entity|vendor/i, 'ENTITY', true], [/rent|amount|price|salary|deposit|balance|fee|compensation/i, 'AMOUNT', false]
]
export const columnGuess = (header) => {
  const hit = COLUMN_TYPES.find(([re]) => re.test(header))
  return hit ? { type: hit[1], on: hit[2] } : { type: 'OTHER', on: false }
}

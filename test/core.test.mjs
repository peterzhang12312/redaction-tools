// All names, numbers and addresses below are invented for testing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collect, locate, parseTerms, makeLabeler, redactText, survivors, privilegeHits, parseCSV, toCSV, columnGuess, clean, redactSegments, SEP, labelKey, untickedNameSuggestions } from '../src/core.js'
import { readDocx, writeDocx, zipStore } from '../src/docx.js'
import { pageText } from '../src/pdfread.js'

const values = (text, opts) => collect(text, opts).map((e) => e.value)
const has = (text, v, opts) => assert.ok(values(text, opts).some((x) => x.includes(v)), `not found: ${v} in ${JSON.stringify(values(text, opts))}`)
const redact = (text, opts, court) => redactText(text, collect(text, opts), makeLabeler({ court }), opts?.never).text

const PLANTED = {
  company: {
    text: `Employee ID: EMP-44817. SSN 521-48-3907. ITIN 912-74-5521. EIN 84-3921765.
Email jordan.sample@example.com, phone (212) 555-0147, mobile +44 20 7946 0958.
Card 4111 1111 1111 1111. Routing no. 021000021, Account number: 000123456789.
IBAN GB82 WEST 1234 5698 7654 32. SWIFT: EXAMUS33XXX. DOB: 03/14/1984. Passport No. X12345678.
Lives at 48 Orchard Hill Road, Springfield, NY 12345. Server 10.42.7.19. Key sk-test_abcdefghij1234567890.
Customer number: CU-90012. Invoice #INV-2026-0042.`,
    expect: ['EMP-44817', '521-48-3907', '912-74-5521', '84-3921765', 'jordan.sample@example.com', '(212) 555-0147', '+44 20 7946 0958', '4111 1111 1111 1111', '021000021', '000123456789', 'GB82 WEST 1234 5698 7654 32', 'EXAMUS33XXX', '03/14/1984', 'X12345678', '48 Orchard Hill Road', '10.42.7.19', 'sk-test_abcdefghij1234567890', 'CU-90012', 'INV-2026-0042']
  },
  'real-estate': {
    text: `APN: 123-456-789-000. Block 1024, Lot 37. Loan No. LN-5589021. Escrow number: ESC-77120. Title order no. TO-99812.
Premises: 250 Broadway, Unit 14B. P.O. Box 4471. Permit No. 2026-BLD-00981. Guarantor SSN 521-48-3907.`,
    expect: ['123-456-789-000', 'Block 1024, Lot 37', 'LN-5589021', 'ESC-77120', 'TO-99812', '250 Broadway', 'Unit 14B', 'P.O. Box 4471', '2026-BLD-00981', '521-48-3907']
  }
}

for (const [profile, { text, expect }] of Object.entries(PLANTED)) {
  test(`${profile}: every planted identifier is found and removed`, () => {
    for (const v of expect) has(text, v, { profile })
    const out = redact(text, { profile })
    for (const v of expect) assert.ok(!out.includes(v), `still present: ${v}\n${out}`)
  })
}

test('numbers that fail their checksum are not taken for cards, routing numbers or IBANs', () => {
  assert.ok(!values('order 4111 1111 1111 1112 routing 021000022 GB00 WEST 1234 5698 7654 32').some((v) => /4111|021000022|GB00/.test(v)))
})

test('amounts and name guesses are found but not ticked', () => {
  const e = collect('Tenant: Riley Example. Base rent $4,250.00 per month.', { profile: 'real-estate' })
  assert.equal(e.find((x) => x.type === 'AMOUNT').on, false)
  assert.equal(e.find((x) => x.type === 'NAME').on, false)
})

test('terms: suffix, surname, line breaks, web address, CJK, never-list', () => {
  const terms = parseTerms('entity: Harbor Example Development LLC\nperson: Jordan Q. Sample\nother: 张伟')
  const text = 'Harbor Example\nDevelopment hired Sample. See harborexampledevelopment.com and Sample’s memo. 经办人张伟签字. Sampler stays.'
  const out = redact(text, { terms })
  assert.ok(!/Harbor|harborexample|Sample’|张伟/.test(out), out)
  assert.ok(out.includes('Sampler stays'), out)
  assert.ok(redact('Harbor Example Development LLC', { terms, never: ['Harbor Example Development LLC'] }).includes('Harbor'))
})

test('same person gets the same label; a minor becomes initials', () => {
  const terms = parseTerms('person: Jordan Sample\nminor: Casey Example')
  const out = redact('Jordan Sample signed. Sample agreed. Casey Example attended.', { terms })
  assert.equal(out, '[PERSON-1] signed. [PERSON-1] agreed. [C.E.] attended.')
})

test('court option keeps last four digits and birth year only', () => {
  const out = redact('SSN 521-48-3907, account number 000123456789, DOB 03/14/1984', {}, true)
  assert.match(out, /\[SSN \.\.\.3907\]/)
  assert.match(out, /\[ACCOUNT \.\.\.6789\]/)
  assert.match(out, /\[DOB 1984\]/)
})

test('invisible characters cannot hide a value; overlaps never leave a tail', () => {
  assert.ok(!redact(clean('SSN 521-​48-39­07'), {}).includes('3907'))
  const entries = [{ key: 'a', type: 'OTHER', value: 'alpha beta', on: true }, { key: 'b', type: 'OTHER', value: 'beta gamma', on: true }]
  assert.equal(redactText('x alpha beta gamma y', entries, makeLabeler()).text, 'x [OTHER-1] y')
})

test('verification reports a ticked value that survived', () => {
  const entries = collect('SSN 521-48-3907', {})
  assert.deepEqual(survivors('still 521 48 3907 here', entries), ['521-48-3907'])
  assert.deepEqual(survivors('clean', entries), [])
  assert.equal(locate('5214839070', entries).length, 0)
})

test('privilege words are reported', () => {
  assert.deepEqual(privilegeHits('Privileged and confidential. Attorney-Client communication.'), ['privileged', 'attorney-client'])
})

test('CSV round trip, column guesses and formula safety', () => {
  const rows = parseCSV('Tenant,Unit,Monthly rent\r\n"Sample, Jordan",4B,"$1,200"\r\n=cmd(),2,3\r\n')
  assert.equal(rows[1][0], 'Sample, Jordan')
  assert.deepEqual(rows[0].map((h) => columnGuess(h).on), [true, true, false])
  assert.ok(toCSV(rows).includes("'=cmd()"))
})

const W = (body, extra = []) => zipStore([['word/document.xml', `<w:document><w:body>${body}</w:body></w:document>`], ...extra])
const P = (text, rPr = '', pPr = '') => `<w:p>${pPr}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t>${text}</w:t></w:r></w:p>`

test('docx: deleted, hidden, blacked-out, white and tiny text, comments and properties do not survive', async () => {
  const body = P('Visible SSN 521-48-3907') +
    '<w:p><w:del><w:r><w:delText>DELETEDSECRET</w:delText></w:r></w:del><w:moveFrom><w:r><w:t>MOVEDSECRET</w:t></w:r></w:moveFrom><w:r><w:t>kept</w:t></w:r></w:p>' +
    P('VANISHED', '<w:vanish/>') + P('BLACKBAR', '<w:highlight w:val="black"/>') + P('BLACKSHADE', '<w:shd w:val="clear" w:fill="000000"/>') +
    P('WHITEINK', '<w:color w:val="FFFFFF"/>') + P('TINY', '<w:sz w:val="2"/>') + P('STYLEHIDDEN', '<w:rStyle w:val="Ghost"/>') +
    P('PARASTYLEHIDDEN', '', '<w:pPr><w:pStyle w:val="Ghost2"/></w:pPr>') +
    '<w:tbl><w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:fill="1F3864"/></w:tcPr>' + P('Header cell', '<w:color w:val="FFFFFF"/>') + '</w:tc></w:tr></w:tbl>'
  const styles = '<w:styles><w:style w:type="character" w:styleId="Ghost"><w:rPr><w:vanish/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Ghost2"><w:basedOn w:val="Ghost"/></w:style></w:styles>'
  const input = W(body, [['word/styles.xml', styles], ['word/comments.xml', '<w:comments><w:comment w:id="0"><w:p><w:r><w:t>COMMENTSECRET</w:t></w:r></w:p></w:comment></w:comments>'], ['docProps/core.xml', '<a>AUTHORSECRET</a>']])
  const { paragraphs, removed } = await readDocx(input)
  const text = paragraphs.join('\n')
  assert.match(text, /kept/)
  assert.match(text, /Header cell/)
  assert.doesNotMatch(text, /DELETED|MOVED|VANISHED|BLACK|WHITEINK|TINY|STYLEHIDDEN|COMMENT|AUTHOR/)
  assert.equal(removed.comments, 1)
  const out = writeDocx(redactText(text, collect(text), makeLabeler()).text.split('\n'))
  const raw = new TextDecoder().decode(out)
  assert.doesNotMatch(raw, /521-48-3907|SECRET|docProps/)
  assert.match((await readDocx(out)).paragraphs.join('\n'), /Visible SSN \[SSN-1\]/)
})

test('pdf text runs split mid-value are joined without a false space', () => {
  const item = (str, x, width, extra = {}) => ({ str, width, height: 10, transform: [10, 0, 0, 10, x, 700], ...extra })
  const { text } = pageText([item('521-48', 10, 30), item('-3907', 40, 25), item('Name', 120, 20), item('next', 10, 20, { transform: [10, 0, 0, 10, 10, 680] })])
  assert.equal(text, '521-48-3907 Name\nnext')
})

test('regressions: formats, capitals, last-first names, pieces', () => {
  const text = 'SSN: 521\u201348\u20133907. 100 PARK AVENUE, SUITE 1400, NEW YORK, NY 10017. St. Louis, MO 63101. Ste 200. Unit 12-A. Account #: 123456789. Loan #: 452. Swift: CHASUS33. 212-555-0147x104. DOB #: Jan 5th, 1980.'
  const out = redact(text, { profile: 'real-estate' })
  for (const v of ['3907', 'PARK AVENUE', 'Louis, MO', 'Ste 200', 'Unit 12-A', '123456789', '452', 'CHASUS33', '555-0147', '5th, 1980']) assert.ok(!out.includes(v), `${v}: ${out}`)
  assert.ok(!redact('Mr. Smith signed for Acme.', { terms: parseTerms('person: Smith, John\nentity: Acme, LLC.') }).match(/Smith|Acme/))
  assert.ok(!redact(clean('Jose\u0301 Garcia'), { terms: parseTerms('person: Jos\u00e9 Garcia') }).includes('Garcia'))
  const pieces = ['John', 'Smith', 'x']
  const entries = collect(pieces.join(SEP), { terms: parseTerms('person: John Smith') })
  assert.deepEqual(redactSegments(pieces, entries, makeLabeler()), ['[PERSON-1]', '[PERSON-1]', 'x'])
})

test('docx: a text box inside hidden text stays hidden; white on black is readable text and kept', async () => {
  const body = '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:drawing><w:txbxContent><w:p><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent></w:drawing><w:t>HIDDENNOTE</w:t></w:r></w:p>' +
    '<w:tbl><w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:fill="000000"/></w:tcPr>' + P('Column title', '<w:color w:val="FFFFFF"/>') + '</w:tc></w:tr></w:tbl>'
  const text = (await readDocx(W(body))).paragraphs.join('\n')
  assert.doesNotMatch(text, /HIDDENNOTE/)
  assert.match(text, /Column title/)
})

test('second regressions: initials, direction marks, lower case, near-white', async () => {
  assert.deepEqual(values('Dear Mr. John Doe,'), ['John Doe'])
  assert.ok(!redact(clean('SSN 521\u200E-48-3907'), {}).includes('3907'))
  assert.ok(!redact('employee address: 123 main street, unit 2', {}).includes('main street'))
  const { paragraphs } = await readDocx(W('<w:p><w:r><w:rPr><w:color w:val="FFFFFF"/><w:shd w:val="clear" w:fill="FFFFFE"/></w:rPr><w:t>FALCON</w:t></w:r></w:p>' + P('THEMEWHITE', '<w:color w:val="000000" w:themeColor="background1"/>') + P('kept')))
  assert.equal(paragraphs.join(''), 'kept')
})

test('a large rent roll is processed quickly', () => {
  const text = Array.from({ length: 3000 }, (_, i) => `Tenant ${i},tenant${i}@example.com,212-555-${String(1000 + i).slice(-4)},Unit ${i}`).join('\n')
  const start = Date.now()
  const entries = collect(text, { profile: 'real-estate' })
  const out = redactText(text, entries, makeLabeler()).text
  assert.deepEqual(survivors(out.replace(/\[[A-Z]+-\d+\]/g, " | "), entries), []) // labels are removed before verification, as the page does
  assert.ok(!out.includes('@example.com'))
  assert.ok(Date.now() - start < 8000, `took ${Date.now() - start} ms`)
})

test('third regressions: spaced numbers, label collisions, SS # column, quotes, opaque minors', async () => {
  assert.equal(redact('Loan Number: 123 456 789 due', { profile: 'real-estate' }), 'Loan Number: [LOAN-1] due')
  const e = collect('Employee ID: EMPLOYEE-1', {})
  const out = redactText('Employee ID: EMPLOYEE-1', e, makeLabeler({ avoid: new Set(e.map((x) => labelKey(x.value))) })).text
  assert.ok(!out.includes('EMPLOYEE-1'), out)
  assert.equal(columnGuess('SS #').type, 'SSN')
  assert.equal(makeLabeler({ opaque: true })({ type: 'MINOR', value: 'Casey Example', key: 'casey example' }), '[MINOR-1]')
  const { paragraphs } = await readDocx(W(P('WHITEQUOTE', "<w:color w:val='FFFFFF'/>") + P('kept')))
  assert.equal(paragraphs.join(''), 'kept')
})

test('letter-spaced digits (wide PDF character spacing) are found and boxed', () => {
  const text = 'SSN 521-48-3907 on file. Drawn wide: 5 2 1 - 4 8 - 3 9 0 7 and 5 2 1 4 8 3 9 0 7.'
  const entries = collect(text, { profile: 'company' })
  const ssn = entries.find((e) => e.type === 'SSN')
  assert.ok(ssn && ssn.on)
  const spans = locate(text, entries)
  const hit = (s) => spans.some((x) => text.slice(x.start, x.end) === s)
  assert.ok(hit('521-48-3907'))
  assert.ok(hit('5 2 1 - 4 8 - 3 9 0 7'), JSON.stringify(spans.map((x) => text.slice(x.start, x.end))))
  assert.ok(hit('5 2 1 4 8 3 9 0 7'))
  // plain text without that pattern is untouched, and a longer number is not cut
  assert.equal(locate('Ref 521-48-3907 and 15214839075', entries).length, 1)
  const out = redactText(text, entries, makeLabeler()).text
  assert.ok(!/5 ?2 ?1/.test(out), out)
})

test('capitalised labels give name suggestions', () => {
  const e = collect('TENANT: JOHN Q. PUBLIC\nGUARANTOR: MARIA DEL CARMEN\nBY: Riley Example\nMR. JAMES HOLDEN', { profile: 'real-estate' })
  const names = e.filter((x) => x.type === 'NAME').map((x) => x.value)
  for (const n of ['JOHN Q. PUBLIC', 'MARIA DEL CARMEN', 'Riley Example', 'JAMES HOLDEN']) assert.ok(names.includes(n), n + ' not in ' + JSON.stringify(names))
  assert.ok(e.filter((x) => x.type === 'NAME').every((x) => !x.on))
})

test('Name: John Doe is an unticked suggestion until the user ticks it', () => {
  const e = collect('Name: John Doe\nSSN 123-45-6789.', { profile: 'company' })
  const names = untickedNameSuggestions(e)
  assert.deepEqual(names.map((x) => x.value), ['John Doe'])
  assert.equal(names[0].on, false)
  names[0].on = true
  assert.deepEqual(untickedNameSuggestions(e), [])
  const listed = collect('Name: John Doe', { terms: parseTerms('person: John Doe') })
  assert.deepEqual(untickedNameSuggestions(listed), [])
})

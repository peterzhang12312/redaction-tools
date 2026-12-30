// SPDX-License-Identifier: Apache-2.0
// redaction-tools by Peter Zhang (PlaudeAPI) — keep this notice; see NOTICE
// Geometry and text assembly for PDF pages (pdf.js output). Pure functions apart from the objects passed in.
import { clean } from './core.js'

// Join text runs by position: a space only where there is a visible gap, a line break where the baseline moves.
// Returns { text, ranges: [{ start, end, item }] }.
export function pageText(items) {
  let text = ''
  const ranges = []
  let prev = null
  for (const item of items) {
    if (typeof item.str !== 'string') continue
    const [a, b, c, d, e, f] = item.transform
    const h = item.height || Math.hypot(c, d) || 10
    const len = Math.hypot(a, b) || 1
    const ux = a / len
    const uy = b / len
    if (prev && item.str) {
      const dx = e - prev.x
      const dy = f - prev.y
      const along = dx * ux + dy * uy
      const off = Math.abs(dx * -uy + dy * ux)
      if (off > Math.max(h, prev.h) * 0.5) { if (!text.endsWith('\n')) text += '\n' }
      else if ((along > h * 0.15 || along < -h * 0.5) && !/\s$/.test(text) && !/^\s/.test(item.str)) text += ' '
    }
    const str = clean(item.str)
    ranges.push({ start: text.length, end: text.length + str.length, item })
    text += str
    if (str) prev = { x: e + ux * (item.width || 0), y: f + uy * (item.width || 0), h }
    if (item.hasEOL) { text += '\n'; prev = null }
  }
  return { text, ranges }
}

// The rectangle (canvas pixels) that covers a whole text run, including descenders, at any rotation.
export function runBox(item, viewport) {
  const [a, b, c, d, e, f] = item.transform
  const h = item.height || Math.hypot(c, d) || 10
  const al = Math.hypot(a, b) || 1
  const ul = Math.hypot(c, d) || 1
  const w = item.width || h * item.str.length
  const corners = []
  for (const t of [-0.15 * h, w + 0.15 * h]) for (const u of [-0.35 * h, 1.15 * h]) {
    corners.push(viewport.convertToViewportPoint(e + (a / al) * t + (c / ul) * u, f + (b / al) * t + (d / ul) * u))
  }
  return bounds(corners)
}

export function rectBox(rect, viewport) {
  const [x1, y1, x2, y2] = rect
  return bounds([[x1, y1], [x1, y2], [x2, y1], [x2, y2]].map(([x, y]) => viewport.convertToViewportPoint(x, y)))
}

function bounds(points) {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const x = Math.floor(Math.min(...xs))
  const y = Math.floor(Math.min(...ys))
  return { x, y, w: Math.ceil(Math.max(...xs)) - x, h: Math.ceil(Math.max(...ys)) - y }
}

// Spans found on all pages joined together, cut down to one page starting at offset.
export const pageSpans = (spans, offset, length) => spans.filter((s) => s.start < offset + length && s.end > offset)
  .map((s) => ({ ...s, start: Math.max(0, s.start - offset), end: Math.min(length, s.end - offset) }))

// Boxes for every match on the page. missing > 0 means a match has no box and export must stop.
export function matchBoxes(spans, ranges, viewport) {
  const items = new Set()
  let missing = 0
  for (const s of spans) {
    const hit = ranges.filter((r) => r.start < s.end && r.end > s.start)
    if (!hit.length) missing++
    for (const r of hit) items.add(r.item)
  }
  return { boxes: [...items].map((i) => runBox(i, viewport)), missing }
}

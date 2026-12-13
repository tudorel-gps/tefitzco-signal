/**
 * Resolution-independent plot description shared by the Canvas chart and the
 * SVG / PDF exporters. Coordinates are CSS pixels with a top-left origin.
 */

export interface PlotTick {
  pos: number;
  label: string;
}

export interface PlotSeries {
  label: string;
  color: string;
  /** Flat [x0, y0, x1, y1, ...] polyline, or [x, min, max, ...] for envelopes. */
  points: number[];
  dashed?: boolean;
  width?: number;
  opacity?: number;
  /** When true, points are triplets [x, min, max] drawn as a min/max band. */
  envelope?: boolean;
}

export interface PlotMarker {
  x: number;
  y: number;
  label?: string;
  color: string;
}

export interface PlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlotSpec {
  width: number;
  height: number;
  background: string;
  foreground: string;
  grid: string;
  plot: PlotRect;
  title: string;
  subtitle?: string;
  xLabel: string;
  yLabel: string;
  xTicks: PlotTick[];
  yTicks: PlotTick[];
  series: PlotSeries[];
  markers?: PlotMarker[];
  legend?: boolean;
  footer?: string;
}

const xmlEscape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function polyline(points: number[]): string {
  if (points.length < 4) return '';
  const parts: string[] = [];
  for (let i = 0; i < points.length; i += 2) parts.push(`${points[i].toFixed(2)},${points[i + 1].toFixed(2)}`);
  return parts.join(' ');
}

export function renderSvg(spec: PlotSpec): string {
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${spec.width}" height="${spec.height}" viewBox="0 0 ${spec.width} ${spec.height}" font-family="Helvetica, Arial, sans-serif">`,
  );
  out.push(`<rect width="${spec.width}" height="${spec.height}" fill="${spec.background}"/>`);
  out.push(`<text x="${spec.width / 2}" y="24" text-anchor="middle" font-size="15" font-weight="bold" fill="${spec.foreground}">${xmlEscape(spec.title)}</text>`);
  if (spec.subtitle) {
    out.push(`<text x="${spec.width / 2}" y="41" text-anchor="middle" font-size="11" fill="${spec.foreground}" opacity="0.7">${xmlEscape(spec.subtitle)}</text>`);
  }
  const p = spec.plot;
  // Grid and ticks.
  for (const t of spec.yTicks) {
    out.push(`<line x1="${p.x}" y1="${t.pos}" x2="${p.x + p.width}" y2="${t.pos}" stroke="${spec.grid}" stroke-width="1"/>`);
    out.push(`<text x="${p.x - 8}" y="${t.pos + 4}" text-anchor="end" font-size="10" fill="${spec.foreground}">${xmlEscape(t.label)}</text>`);
  }
  for (const t of spec.xTicks) {
    out.push(`<line x1="${t.pos}" y1="${p.y}" x2="${t.pos}" y2="${p.y + p.height}" stroke="${spec.grid}" stroke-width="1"/>`);
    out.push(`<text x="${t.pos}" y="${p.y + p.height + 16}" text-anchor="middle" font-size="10" fill="${spec.foreground}">${xmlEscape(t.label)}</text>`);
  }
  out.push(`<rect x="${p.x}" y="${p.y}" width="${p.width}" height="${p.height}" fill="none" stroke="${spec.foreground}" stroke-width="1"/>`);
  out.push(`<text x="${p.x + p.width / 2}" y="${p.y + p.height + 34}" text-anchor="middle" font-size="11" fill="${spec.foreground}">${xmlEscape(spec.xLabel)}</text>`);
  out.push(`<text x="14" y="${p.y + p.height / 2}" text-anchor="middle" font-size="11" fill="${spec.foreground}" transform="rotate(-90 14 ${p.y + p.height / 2})">${xmlEscape(spec.yLabel)}</text>`);

  for (const s of spec.series) {
    if (s.points.length < 4) continue;
    if (s.envelope) {
      const top: string[] = [];
      const bottom: string[] = [];
      for (let i = 0; i + 2 < s.points.length; i += 3) {
        top.push(`${s.points[i].toFixed(2)},${s.points[i + 2].toFixed(2)}`);
        bottom.unshift(`${s.points[i].toFixed(2)},${s.points[i + 1].toFixed(2)}`);
      }
      out.push(
        `<polygon points="${[...top, ...bottom].join(' ')}" fill="${s.color}" fill-opacity="0.22" stroke="${s.color}" stroke-width="0.8" stroke-linejoin="round"/>`,
      );
      continue;
    }
    out.push(
      `<polyline points="${polyline(s.points)}" fill="none" stroke="${s.color}" stroke-width="${s.width ?? 1.2}" stroke-opacity="${s.opacity ?? 1}"${s.dashed ? ' stroke-dasharray="5 3"' : ''} stroke-linejoin="round"/>`,
    );
  }
  for (const m of spec.markers ?? []) {
    out.push(`<circle cx="${m.x}" cy="${m.y}" r="3" fill="${m.color}"/>`);
    if (m.label) out.push(`<text x="${m.x + 6}" y="${m.y - 5}" font-size="9" fill="${m.color}">${xmlEscape(m.label)}</text>`);
  }
  if (spec.legend !== false && spec.series.length) {
    let y = p.y + 12;
    for (const s of spec.series) {
      out.push(`<line x1="${p.x + 10}" y1="${y}" x2="${p.x + 34}" y2="${y}" stroke="${s.color}" stroke-width="2"/>`);
      out.push(`<text x="${p.x + 40}" y="${y + 4}" font-size="10" fill="${spec.foreground}">${xmlEscape(s.label)}</text>`);
      y += 15;
    }
  }
  if (spec.footer) {
    out.push(`<text x="14" y="${spec.height - 8}" font-size="9" fill="${spec.foreground}" opacity="0.6">${xmlEscape(spec.footer)}</text>`);
  }
  out.push('</svg>');
  return out.join('\n');
}

/* ------------------------------------------------------------------ */
/* Minimal vector PDF writer (one page, Helvetica, lines/text/shapes).  */
/* ------------------------------------------------------------------ */

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function mixWithWhite(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const m = (v: number) => Math.round((v + (1 - v) * amount) * 255);
  return `#${m(r).toString(16).padStart(2, '0')}${m(g).toString(16).padStart(2, '0')}${m(b).toString(16).padStart(2, '0')}`;
}

function pdfText(s: string): string {
  return s
    .replace(/[µ]/g, 'u')
    .replace(/[°]/g, 'deg')
    .replace(/[Δ]/g, 'd')
    .replace(/[^\x20-\xff]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function fmt(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : '0';
}

/** Render a PlotSpec as a single-page vector PDF. */
export function renderPdf(spec: PlotSpec) {
  const H = spec.height;
  const y = (v: number): number => H - v;
  const ops: string[] = [];
  const fill = (hex: string): string => {
    const [r, g, b] = hexToRgb(hex);
    return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
  };
  ops.push('q');
  ops.push(`${fill(spec.background)} rg 0 0 ${fmt(spec.width)} ${fmt(H)} re f`);
  const text = (x: number, yy: number, size: number, color: string, anchor: 'start' | 'middle' | 'end', value: string) => {
    let tx = x;
    // Approximate text width for centering (Helvetica ~0.52 em average).
    const w = value.length * size * 0.52;
    if (anchor === 'middle') tx -= w / 2;
    if (anchor === 'end') tx -= w;
    ops.push(`BT /F1 ${size} Tf ${fill(color)} rg ${fmt(tx)} ${fmt(y(yy))} Td (${pdfText(value)}) Tj ET`);
  };
  text(spec.width / 2, 24, 15, spec.foreground, 'middle', spec.title);
  if (spec.subtitle) text(spec.width / 2, 41, 11, spec.foreground, 'middle', spec.subtitle);
  const p = spec.plot;
  for (const t of spec.yTicks) {
    ops.push(`${fill(spec.grid)} RG 0.5 w ${fmt(p.x)} ${fmt(y(t.pos))} m ${fmt(p.x + p.width)} ${fmt(y(t.pos))} l S`);
    text(p.x - 8, t.pos + 4, 10, spec.foreground, 'end', t.label);
  }
  for (const t of spec.xTicks) {
    ops.push(`${fill(spec.grid)} RG 0.5 w ${fmt(t.pos)} ${fmt(y(p.y))} m ${fmt(t.pos)} ${fmt(y(p.y + p.height))} l S`);
    text(t.pos, p.y + p.height + 16, 10, spec.foreground, 'middle', t.label);
  }
  ops.push(`${fill(spec.foreground)} RG 1 w ${fmt(p.x)} ${fmt(y(p.y))} ${fmt(p.width)} ${fmt(p.height)} re S`);
  text(p.x + p.width / 2, p.y + p.height + 34, 11, spec.foreground, 'middle', spec.xLabel);
  ops.push(`BT /F1 11 Tf ${fill(spec.foreground)} rg 0 1 -1 0 14 ${fmt(y(p.y + p.height / 2))} Tm (${pdfText(spec.yLabel)}) Tj ET`);

  for (const s of spec.series) {
    if (s.points.length < 4) continue;
    if (s.envelope) {
      ops.push(`${fill(mixWithWhite(s.color, 0.72))} rg ${fill(s.color)} RG 0.7 w`);
      ops.push(`${fmt(s.points[0])} ${fmt(y(s.points[2]))} m`);
      let i = 0;
      for (; i + 2 < s.points.length; i += 3) ops.push(`${fmt(s.points[i])} ${fmt(y(s.points[i + 2]))} l`);
      for (i -= 3; i >= 0; i -= 3) ops.push(`${fmt(s.points[i])} ${fmt(y(s.points[i + 1]))} l`);
      ops.push('h B');
      continue;
    }
    ops.push(`${fill(s.color)} RG ${s.width ?? 1.2} w ${s.dashed ? '[5 3] 0 d' : '[] 0 d'}`);
    ops.push(`${fmt(s.points[0])} ${fmt(y(s.points[1]))} m`);
    for (let i = 2; i < s.points.length; i += 2) ops.push(`${fmt(s.points[i])} ${fmt(y(s.points[i + 1]))} l`);
    ops.push('S');
  }
  for (const m of spec.markers ?? []) {
    ops.push(`${fill(m.color)} rg ${fmt(m.x - 2.5)} ${fmt(y(m.y) - 2.5)} 5 5 re f`);
    if (m.label) text(m.x + 6, m.y - 5, 9, m.color, 'start', m.label);
  }
  if (spec.legend !== false && spec.series.length) {
    let yy = p.y + 12;
    for (const s of spec.series) {
      ops.push(`${fill(s.color)} RG 2 w ${fmt(p.x + 10)} ${fmt(y(yy))} m ${fmt(p.x + 34)} ${fmt(y(yy))} l S`);
      text(p.x + 40, yy + 4, 10, spec.foreground, 'start', s.label);
      yy += 15;
    }
  }
  if (spec.footer) text(14, spec.height - 8, 9, spec.foreground, 'start', spec.footer);
  ops.push('Q');
  const content = ops.join('\n');

  const objects: string[] = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objects.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(spec.width)} ${fmt(H)}] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
  );
  objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}

import { PlotSpec } from '../lib/export/plot';

/** Draw a PlotSpec on a 2D canvas (used for PNG export). */
export function drawPlotSpec(ctx: CanvasRenderingContext2D, spec: PlotSpec): void {
  const p = spec.plot;
  ctx.save();
  ctx.fillStyle = spec.background;
  ctx.fillRect(0, 0, spec.width, spec.height);
  ctx.fillStyle = spec.foreground;
  ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 15px Helvetica, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(spec.title, spec.width / 2, 24);
  if (spec.subtitle) {
    ctx.font = '11px Helvetica, Arial, sans-serif';
    ctx.globalAlpha = 0.7;
    ctx.fillText(spec.subtitle, spec.width / 2, 41);
    ctx.globalAlpha = 1;
  }
  ctx.font = '10px Helvetica, Arial, sans-serif';
  for (const t of spec.yTicks) {
    ctx.strokeStyle = spec.grid;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(p.x, t.pos);
    ctx.lineTo(p.x + p.width, t.pos);
    ctx.stroke();
    ctx.fillStyle = spec.foreground;
    ctx.textAlign = 'right';
    ctx.fillText(t.label, p.x - 8, t.pos + 4);
  }
  for (const t of spec.xTicks) {
    ctx.strokeStyle = spec.grid;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(t.pos, p.y);
    ctx.lineTo(t.pos, p.y + p.height);
    ctx.stroke();
    ctx.fillStyle = spec.foreground;
    ctx.textAlign = 'center';
    ctx.fillText(t.label, t.pos, p.y + p.height + 16);
  }
  ctx.strokeStyle = spec.foreground;
  ctx.lineWidth = 1;
  ctx.strokeRect(p.x, p.y, p.width, p.height);
  ctx.textAlign = 'center';
  ctx.font = '11px Helvetica, Arial, sans-serif';
  ctx.fillText(spec.xLabel, p.x + p.width / 2, p.y + p.height + 34);
  ctx.save();
  ctx.translate(14, p.y + p.height / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(spec.yLabel, 0, 0);
  ctx.restore();

  for (const s of spec.series) {
    if (s.points.length < 4) continue;
    ctx.save();
    if (s.envelope) {
      ctx.beginPath();
      let first = true;
      for (let i = 0; i + 2 < s.points.length; i += 3) {
        const x = s.points[i];
        const mx = s.points[i + 2];
        if (first) {
          ctx.moveTo(x, mx);
          first = false;
        } else ctx.lineTo(x, mx);
      }
      for (let i = s.points.length - 3; i >= 0; i -= 3) ctx.lineTo(s.points[i], s.points[i + 1]);
      ctx.closePath();
      ctx.fillStyle = s.color;
      ctx.globalAlpha = 0.22;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(s.points[0], s.points[1]);
      for (let i = 2; i < s.points.length; i += 2) ctx.lineTo(s.points[i], s.points[i + 1]);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width ?? 1.2;
      ctx.globalAlpha = s.opacity ?? 1;
      if (s.dashed) ctx.setLineDash([5, 3]);
      ctx.stroke();
    }
    ctx.restore();
  }

  for (const m of spec.markers ?? []) {
    ctx.fillStyle = m.color;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 3, 0, Math.PI * 2);
    ctx.fill();
    if (m.label) {
      ctx.font = '9px Helvetica, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(m.label, m.x + 6, m.y - 5);
    }
  }

  if (spec.legend !== false && spec.series.length) {
    let y = p.y + 12;
    ctx.font = '10px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'left';
    for (const s of spec.series) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x + 10, y);
      ctx.lineTo(p.x + 34, y);
      ctx.stroke();
      ctx.fillStyle = spec.foreground;
      ctx.fillText(s.label, p.x + 40, y + 4);
      y += 15;
    }
  }

  if (spec.footer) {
    ctx.globalAlpha = 0.6;
    ctx.font = '9px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = spec.foreground;
    ctx.fillText(spec.footer, 14, spec.height - 8);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

export function specToPngBlob(spec: PlotSpec, scale = 2): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(spec.width * scale);
  canvas.height = Math.round(spec.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas-2d-unavailable');
  ctx.scale(scale, scale);
  drawPlotSpec(ctx, spec);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png-encode-failed'))), 'image/png');
  });
}

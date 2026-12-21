import QRCode from 'qrcode';
import { buildQrSegmentsForMovieUrl } from './war-movie-share';
import type { WarMovieReel } from './war-movie-timeline';

/** Logical 1× layout dimensions (scaled 2× to 2160×880 for crisp V40 QR modules). */
const LOGICAL_WIDTH = 1080;
const LOGICAL_HEIGHT = 440;
const CANVAS_SCALE = 2;

export const TICKET_WIDTH = LOGICAL_WIDTH * CANVAS_SCALE;   // 2160
export const TICKET_HEIGHT = LOGICAL_HEIGHT * CANVAS_SCALE; // 880

export interface CinemaTicketRenderInput {
  reel: WarMovieReel;
  /** Full 100%-hits #data URL (embedded as the clickable PDF URI link). */
  fullUrl: string;
  /** Compressed #data URL encoded into the scannable QR stub (identical to fullUrl unless > V40-L). */
  qrUrl: string;
  qrIsSampled: boolean;
  qrHitCount: number;
  qrVersion?: number;
  /** True when even the embedded clickable PDF link uses curated highlights (e.g. Highlights mode or >10k slugfest). */
  fullLinkIsHighlights?: boolean;
  /** Renders PDF-specific "CLICK TICKET TO WATCH FULL REEL" notice when true. */
  forPdf?: boolean;
}

const TICKET_COLORS = {
  backdrop: '#120d08',
  paper: '#f3e5c3',
  paperTint: '#e9d6ad',
  ink: '#1a130b',
  mutedInk: '#5c462c',
  brass: '#8f6c3d',
  crimson: '#8f2d21',
  qrLight: '#f8eed6',
} as const;

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        let rest = [current, ...words.slice(i + 1)].join(' ');
        while (rest.length > 3 && ctx.measureText(`${rest}…`).width > maxWidth) {
          rest = rest.slice(0, -1);
        }
        lines.push(`${rest.trimEnd()}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function formatTicketDate(tsSec: number): string {
  if (!Number.isFinite(tsSec) || tsSec <= 0) return 'SPECIAL EDITION';
  const d = new Date(tsSec * 1000);
  if (Number.isNaN(d.getTime())) return 'SPECIAL EDITION';
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return `${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()} TCT`;
}

function formatSerial(warId: number | string | null, hits: number): string {
  const num = warId !== null ? String(warId).replace(/[^0-9A-Za-z]/g, '') : String(hits);
  return `NO. ${num.padStart(6, '0')}`;
}

/**
 * Draws the notched vintage cinema ticket silhouette path (concave semicircle cutouts
 * on the left, right, and along the vertical tear-stub perforation).
 */
function traceTicketOutline(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  stubX: number,
): void {
  const notchR = 26;
  const stubNotchR = 14;
  const midY = y + h / 2;

  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(stubX - stubNotchR, y);
  ctx.arc(stubX, y, stubNotchR, Math.PI, 0, true);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, midY - notchR);
  ctx.arc(x + w, midY, notchR, -Math.PI / 2, Math.PI / 2, true);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(stubX + stubNotchR, y + h);
  ctx.arc(stubX, y + h, stubNotchR, 0, Math.PI, true);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, midY + notchR);
  ctx.arc(x, midY, notchR, Math.PI / 2, -Math.PI / 2, true);
  ctx.closePath();
}

/**
 * Renders the vintage 1920s Cinema Admission Ticket onto a high-resolution
 * 2160×880 canvas with integer-crisp QR modules (sharp even at QR Version 40-L).
 */
async function renderCinemaTicketCanvas(
  input: CinemaTicketRenderInput,
): Promise<HTMLCanvasElement> {
  if (typeof document === 'undefined') {
    throw new Error('Cinema ticket rendering requires a browser canvas.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = TICKET_WIDTH;
  canvas.height = TICKET_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for cinema ticket.');
  }

  const { reel, qrUrl, qrIsSampled, qrHitCount, fullLinkIsHighlights, forPdf } = input;
  const pad = 20;
  const tx = pad;
  const ty = pad;
  const tw = LOGICAL_WIDTH - pad * 2;
  const th = LOGICAL_HEIGHT - pad * 2;
  const stubX = tx + tw - 352;

  ctx.save();
  ctx.scale(CANVAS_SCALE, CANVAS_SCALE);

  // Dark noir outer mat
  ctx.fillStyle = TICKET_COLORS.backdrop;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

  // Ticket parchment silhouette with subtle aged gradient
  ctx.save();
  traceTicketOutline(ctx, tx, ty, tw, th, stubX);
  const paperGrad = ctx.createLinearGradient(tx, ty, tx + tw, ty + th);
  paperGrad.addColorStop(0, TICKET_COLORS.paper);
  paperGrad.addColorStop(1, TICKET_COLORS.paperTint);
  ctx.fillStyle = paperGrad;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = TICKET_COLORS.ink;
  ctx.stroke();
  ctx.clip();

  // Inner ornamental double border on main ticket body
  const leftInset = tx + 34;
  const mainRight = stubX - 20;
  const mainW = mainRight - leftInset;
  ctx.strokeStyle = TICKET_COLORS.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(leftInset, ty + 18, mainW, th - 36);
  ctx.strokeStyle = TICKET_COLORS.brass;
  ctx.lineWidth = 1;
  ctx.strokeRect(leftInset + 6, ty + 24, mainW - 12, th - 48);

  // Perforated vertical tear line between main ticket and QR stub
  ctx.save();
  ctx.strokeStyle = TICKET_COLORS.mutedInk;
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 7]);
  ctx.beginPath();
  ctx.moveTo(stubX, ty + 18);
  ctx.lineTo(stubX, ty + th - 18);
  ctx.stroke();
  ctx.restore();

  // ── Main Ticket Body Typography ──
  const mainCenterX = leftInset + mainW / 2;

  // Top marquee header strip (drawn vector stars — zero missing font glyphs!)
  ctx.fillStyle = TICKET_COLORS.ink;
  ctx.fillRect(leftInset + 6, ty + 24, mainW - 12, 36);
  ctx.font = '700 14px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = TICKET_COLORS.paper;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const marqueeText = 'THE TORN PAGES BIJOU CINEMA  ·  ADMIT ONE';
  ctx.fillText(marqueeText, mainCenterX, ty + 42);
  const marqueeHalfW = ctx.measureText(marqueeText).width / 2;
  for (const starX of [mainCenterX - marqueeHalfW - 18, mainCenterX + marqueeHalfW + 18]) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 6 : 2.6;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = starX + Math.cos(a) * r;
      const py = ty + 42 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  // Edition & Date sub-strip
  ctx.font = '600 13px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = TICKET_COLORS.mutedInk;
  const warIdLabel = reel.warId !== null ? `RANKED WAR #${String(reel.warId)}` : 'SILENT SEPIA NEWSREEL';
  ctx.fillText(
    `${warIdLabel}  ·  ${formatTicketDate(reel.warStart)}  ·  ${formatSerial(reel.warId, reel.totalWarHits)}`,
    mainCenterX,
    ty + 82,
  );

  // Thin press hairline
  ctx.strokeStyle = TICKET_COLORS.brass;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(leftInset + 28, ty + 98);
  ctx.lineTo(mainRight - 28, ty + 98);
  ctx.stroke();

  // Feature Film Title (Matchup)
  ctx.font = '800 34px "Newsreader", Georgia, serif';
  ctx.fillStyle = TICKET_COLORS.ink;
  const titleLines = wrapLines(
    ctx,
    `${reel.ourFactionName} vs. ${reel.opposingFactionName}`,
    mainW - 52,
    2,
  );
  const titleStartY = titleLines.length === 1 ? ty + 150 : ty + 134;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, mainCenterX, titleStartY + idx * 42);
  });

  // Final Score & Hit Count Strip
  const scoreY = ty + 228;
  ctx.font = '700 18px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = TICKET_COLORS.ink;
  ctx.fillText(
    `SCORE ${Math.round(reel.finalOurScore).toLocaleString('en-US')} — ${Math.round(reel.finalTheirScore).toLocaleString('en-US')}  ·  ${reel.totalWarHits.toLocaleString('en-US')} WAR HITS`,
    mainCenterX,
    scoreY,
  );

  // Pressed Crimson Winner / Status Stamp
  const stampText =
    reel.winnerSide === 'ongoing'
      ? 'LIVE WAR IN PROGRESS'
      : reel.winnerSide === 'draw'
        ? 'DEAD HEAT — DRAW'
        : `VICTORY: ${(reel.winnerName ?? '').toUpperCase()}`;

  const stampW = Math.min(mainW - 64, Math.max(260, stampText.length * 10.5 + 36));
  const stampY = ty + 264;
  ctx.save();
  ctx.strokeStyle = TICKET_COLORS.crimson;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(mainCenterX - stampW / 2, stampY, stampW, 38);
  ctx.font = '700 15px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = TICKET_COLORS.crimson;
  ctx.fillText(stampText.slice(0, 44), mainCenterX, stampY + 19);
  ctx.restore();

  // Bottom admission notice
  ctx.font = '700 11.5px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = forPdf ? TICKET_COLORS.ink : TICKET_COLORS.mutedInk;
  ctx.fillText(
    forPdf
      ? fullLinkIsHighlights
        ? 'CLICK ANYWHERE ON THIS PDF TICKET TO WATCH HIGHLIGHTS · OR SCAN QR'
        : 'CLICK ANYWHERE ON THIS PDF TICKET FOR FULL 100% REEL · OR SCAN QR'
      : 'SILENT SEPIA PICTURE · PROJECTOR & 1916 RAGTIME AUDIO · NO API KEY NEEDED',
    mainCenterX,
    ty + th - 46,
  );

  // ── Right QR Admission Stub ──
  const stubCenterX = stubX + (tx + tw - stubX - 24) / 2;

  ctx.font = '700 13px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = TICKET_COLORS.ink;
  ctx.textAlign = 'center';
  ctx.fillText(forPdf ? 'SCAN OR CLICK' : 'SCAN TO WATCH', stubCenterX, ty + 38);

  // Render crisp multi-segment QR code at exact native 2× resolution (576×576 device px)
  const logicalQrSize = 288;
  const deviceQrSize = logicalQrSize * CANVAS_SCALE;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, buildQrSegmentsForMovieUrl(qrUrl), {
    errorCorrectionLevel: 'L',
    margin: 2,
    width: deviceQrSize,
    color: {
      dark: TICKET_COLORS.ink,
      light: TICKET_COLORS.qrLight,
    },
  });

  const qrX = Math.round(stubCenterX - logicalQrSize / 2);
  const qrY = Math.round(ty + 54);

  // Crisp framed quiet zone around QR
  ctx.fillStyle = TICKET_COLORS.qrLight;
  ctx.fillRect(qrX - 6, qrY - 6, logicalQrSize + 12, logicalQrSize + 12);
  ctx.strokeStyle = TICKET_COLORS.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 6, qrY - 6, logicalQrSize + 12, logicalQrSize + 12);

  // Disable image smoothing so every Version 40-L QR module stays razor-sharp
  const prevSmooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrCanvas, qrX, qrY, logicalQrSize, logicalQrSize);
  ctx.imageSmoothingEnabled = prevSmooth;

  // Stub edition footer (plain English, no technical QR version jargon)
  ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = TICKET_COLORS.mutedInk;
  const stubNote = qrIsSampled
    ? `HIGHLIGHTS (${qrHitCount.toLocaleString('en-US')}/${reel.totalWarHits.toLocaleString('en-US')} HITS)`
    : `FULL WAR (${reel.totalWarHits.toLocaleString('en-US')} HITS)`;
  ctx.fillText(stubNote, stubCenterX, ty + th - 30);

  ctx.restore();
  ctx.restore();

  return canvas;
}

/**
 * Generates a high-resolution 2160×880 vintage Cinema Admission Ticket PNG data URL.
 */
export async function generateCinemaTicketPngDataUrl(
  input: CinemaTicketRenderInput,
): Promise<string> {
  const canvas = await renderCinemaTicketCanvas({ ...input, forPdf: false });
  return canvas.toDataURL('image/png');
}

// ── Zero-Dependency Clickable PDF 1.4 Ticket Builder ────────────────────────

function escapePdfLiteralString(input: string): string {
  return input
    .replace(/[\r\n\u0000]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

async function compressZlibDeflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new CompressionStream('deflate');
    const writer = stream.writable.getWriter();
    const writePromise = writer
      .write(data as unknown as BufferSource)
      .then(() => writer.close());
    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    await writePromise;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  } catch {
    return null;
  }
}

function concatUint8Arrays(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

export interface BuildSingleImageLinkPdfInput {
  /** Raw packed 24-bit RGB image bytes (length = width * height * 3). */
  rgbBytes: Uint8Array;
  width: number;
  height: number;
  /** Full clickable URI annotation target (zero QR byte limit!). */
  linkUrl: string;
  /** PDF document title metadata. */
  title: string;
}

/**
 * Pure, zero-dependency PDF 1.4 generator that produces a single-page landscape
 * Cinema Ticket PDF embedding a lossless FlateDecode RGB image and a full-page
 * clickable `/Subtype /Link` URI annotation pointing to the 100%-hits `#data` URL.
 */
export async function buildSingleImageLinkPdf(
  input: BuildSingleImageLinkPdfInput,
): Promise<Uint8Array> {
  const { rgbBytes, width, height, linkUrl, title } = input;
  const encoder = new TextEncoder();
  const ascii = (str: string) => encoder.encode(str);

  // Page size in PDF points (11 in wide × proportional height ~4.48 in)
  const pageWidthPt = 792;
  const pageHeightPt = Math.round((pageWidthPt * height) / width);

  const compressedRgb = await compressZlibDeflate(rgbBytes);
  const imageStream = compressedRgb ?? rgbBytes;
  const filterEntry = compressedRgb ? '/Filter /FlateDecode ' : '';

  const contentStreamStr = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentStreamBytes = ascii(contentStreamStr);

  const escapedUrl = escapePdfLiteralString(linkUrl);
  const escapedTitle = escapePdfLiteralString(title);

  // Assemble PDF objects while tracking exact byte offsets for xref table
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;
  const push = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteOffset += bytes.byteLength;
  };
  const pushStr = (s: string) => push(ascii(s));

  // Header with binary comment bytes (per PDF 1.4 spec §3.4.1)
  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const offsets: number[] = [0]; // object 0 is the free head entry

  const startObj = (id: number) => {
    offsets[id] = byteOffset;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  // 1: Catalog
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  // 2: Pages
  startObj(2);
  pushStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  endObj();

  // 3: Page
  startObj(3);
  pushStr(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] ` +
      `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>`,
  );
  endObj();

  // 4: Lossless RGB Image XObject
  startObj(4);
  pushStr(
    `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 ${filterEntry}/Length ${imageStream.byteLength} >>\nstream\n`,
  );
  push(imageStream);
  pushStr('\nendstream');
  endObj();

  // 5: Page content stream (draws image full-bleed)
  startObj(5);
  pushStr(`<< /Length ${contentStreamBytes.byteLength} >>\nstream\n`);
  push(contentStreamBytes);
  pushStr('endstream');
  endObj();

  // 6: Full-ticket clickable URI Link Annotation (points to 100%-hits fullUrl)
  startObj(6);
  pushStr(
    `<< /Type /Annot /Subtype /Link /Rect [0 0 ${pageWidthPt} ${pageHeightPt}] ` +
      `/Border [0 0 0] /H /I /A << /Type /Action /S /URI /URI (${escapedUrl}) >> >>`,
  );
  endObj();

  // 7: Info dictionary
  startObj(7);
  pushStr(
    `<< /Title (${escapedTitle}) /Creator (The Torn Pages) ` +
      `/Producer (The Torn Pages Static PDF Ticket Press) >>`,
  );
  endObj();

  // Cross-reference table
  const xrefOffset = byteOffset;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id < offsets.length; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  // Trailer
  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 7 0 R >>\n` +
      `startxref\n${xrefOffset}\n%%EOF\n`,
  );

  return concatUint8Arrays(chunks);
}

/**
 * Generates a downloadable clickable PDF Cinema Ticket Blob containing:
 * - High-resolution lossless 2160×880 Cinema Ticket artwork + Version 40-L scannable QR stub
 * - Full-ticket clickable hyperlink pointing to the 100%-hits `#data=M3.` movie URL
 */
export async function generateCinemaTicketPdfBlob(
  input: CinemaTicketRenderInput,
): Promise<Blob> {
  const canvas = await renderCinemaTicketCanvas({ ...input, forPdf: true });
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not read cinema ticket canvas pixels for PDF export.');
  }

  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const pixelCount = canvas.width * canvas.height;
  const rgbBytes = new Uint8Array(pixelCount * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgbBytes[j] = rgba[i];
    rgbBytes[j + 1] = rgba[i + 1];
    rgbBytes[j + 2] = rgba[i + 2];
  }

  const title = `The Torn Pages Cinema Ticket — ${input.reel.ourFactionName} vs. ${input.reel.opposingFactionName}`;
  const pdfBytes = await buildSingleImageLinkPdf({
    rgbBytes,
    width: canvas.width,
    height: canvas.height,
    linkUrl: input.fullUrl,
    title,
  });

  return new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
}

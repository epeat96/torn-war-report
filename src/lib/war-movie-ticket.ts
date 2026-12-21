import QRCode from 'qrcode';
import type { WarMovieReel } from './war-movie-timeline';

export const TICKET_WIDTH = 1080;
export const TICKET_HEIGHT = 440;

export interface CinemaTicketRenderInput {
  reel: WarMovieReel;
  qrUrl: string;
  qrIsSampled: boolean;
  qrHitCount: number;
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
  // Top edge with small notch at tear line
  ctx.lineTo(stubX - stubNotchR, y);
  ctx.arc(stubX, y, stubNotchR, Math.PI, 0, true);
  ctx.lineTo(x + w, y);
  // Right edge with concave cinema ticket cutout
  ctx.lineTo(x + w, midY - notchR);
  ctx.arc(x + w, midY, notchR, -Math.PI / 2, Math.PI / 2, true);
  ctx.lineTo(x + w, y + h);
  // Bottom edge with small notch at tear line
  ctx.lineTo(stubX + stubNotchR, y + h);
  ctx.arc(stubX, y + h, stubNotchR, 0, Math.PI, true);
  ctx.lineTo(x, y + h);
  // Left edge with concave cinema ticket cutout
  ctx.lineTo(x, midY + notchR);
  ctx.arc(x, midY, notchR, Math.PI / 2, -Math.PI / 2, true);
  ctx.closePath();
}

/**
 * Renders a complete downloadable vintage 1920s Cinema Admission Ticket PNG
 * containing the war title, matchup, final score, winner stamp, edition serial,
 * perforated stub, and crisp scannable QR code.
 */
export async function generateCinemaTicketPngDataUrl(
  input: CinemaTicketRenderInput,
): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('Cinema ticket PNG export requires a browser canvas.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = TICKET_WIDTH;
  canvas.height = TICKET_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for cinema ticket.');
  }

  const { reel, qrUrl, qrIsSampled, qrHitCount } = input;
  const pad = 20;
  const tx = pad;
  const ty = pad;
  const tw = TICKET_WIDTH - pad * 2;
  const th = TICKET_HEIGHT - pad * 2;
  const stubX = tx + tw - 332;

  // Dark noir outer mat
  ctx.fillStyle = TICKET_COLORS.backdrop;
  ctx.fillRect(0, 0, TICKET_WIDTH, TICKET_HEIGHT);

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

  // Top marquee header strip
  ctx.fillStyle = TICKET_COLORS.ink;
  ctx.fillRect(leftInset + 6, ty + 24, mainW - 12, 36);
  ctx.font = '700 14px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = TICKET_COLORS.paper;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★  THE TORN PAGES BIJOU CINEMA  ·  ADMIT ONE  ★', mainCenterX, ty + 42);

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
    mainW - 56,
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

  const stampW = Math.min(mainW - 72, Math.max(260, stampText.length * 10.5 + 36));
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
  ctx.font = '600 12px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = TICKET_COLORS.mutedInk;
  ctx.fillText(
    'SILENT SEPIA PICTURE · PROJECTOR & 1916 RAGTIME AUDIO · NO API KEY NEEDED',
    mainCenterX,
    ty + th - 46,
  );

  // ── Right QR Admission Stub ──
  const stubCenterX = stubX + (tx + tw - stubX - 24) / 2;

  ctx.font = '700 13px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = TICKET_COLORS.ink;
  ctx.textAlign = 'center';
  ctx.fillText('SCAN TO WATCH', stubCenterX, ty + 42);

  // Render crisp QR code directly onto a temporary canvas and stamp it into the stub
  const qrSize = 264;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, qrUrl, {
    errorCorrectionLevel: 'L',
    margin: 2,
    width: qrSize,
    color: {
      dark: TICKET_COLORS.ink,
      light: TICKET_COLORS.qrLight,
    },
  });

  const qrX = Math.round(stubCenterX - qrSize / 2);
  const qrY = Math.round(ty + 64);

  // Crisp framed quiet zone around QR
  ctx.fillStyle = TICKET_COLORS.qrLight;
  ctx.fillRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
  ctx.strokeStyle = TICKET_COLORS.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

  // Stub edition footer
  ctx.font = '600 12px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = TICKET_COLORS.mutedInk;
  const stubNote = qrIsSampled
    ? `QR HIGHLIGHTS (${qrHitCount}/${reel.totalWarHits} HITS)`
    : `FULL REEL (${reel.totalWarHits} HITS)`;
  ctx.fillText(stubNote, stubCenterX, ty + th - 44);

  ctx.restore();

  return canvas.toDataURL('image/png');
}

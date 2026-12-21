import type {
  WarMovieActiveHit,
  WarMovieFrameState,
  WarMovieIntertitleCard,
  WarMovieReel,
  WarMovieSide,
} from './war-movie-timeline';

export const WAR_MOVIE_WIDTH = 1280;
export const WAR_MOVIE_HEIGHT = 720;

export interface WarMovieRenderOptions {
  /** Disables rapid film flicker and scratch jitter for users preferring reduced motion. */
  reducedMotion?: boolean;
  /** Optional smooth interpolated rope position in [-1, 1] from animation loop. */
  smoothedRopePosition?: number;
  /** Reduces high-frequency dust/jitter while preserving sepia cinema look for razor-sharp video encoding. */
  recordingMode?: boolean;
}

// ── Vintage Sepia Celluloid Palette ─────────────────────────────────────────

const SEPIA = {
  gateBlack: '#120d08',
  cardBg: '#19120b',
  stageBgTop: '#2a1f14',
  stageBgBottom: '#1c140c',
  parchment: '#e7d5b1',
  cream: '#f5ead0',
  amber: '#c8a66e',
  midSepia: '#8f7249',
  darkInk: '#2e2114',
  mutedInk: '#6e5738',
  crimsonTint: '#9b3e2c',
  crimsonBright: '#c95a42',
  ropeLight: '#d8bc89',
  ropeDark: '#6b502c',
  oursBadge: '#e9d8b5',
  oursStroke: '#f7edd6',
  theirsBadge: '#3b2b1a',
  theirsStroke: '#c8a66e',
} as const;

// ── Pure Formatting & Layout Helpers ────────────────────────────────────────

function formatTctClock(tsSec: number): string {
  if (!Number.isFinite(tsSec) || tsSec <= 0) return '— TCT';
  const d = new Date(tsSec * 1000);
  if (Number.isNaN(d.getTime())) return '— TCT';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = months[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${day} ${mon} ${year} · ${hh}:${mm}:${ss} TCT`;
}

function formatShortTime(tsSec: number): string {
  const d = new Date(tsSec * 1000);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function truncateLabel(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4,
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
        const rest = [current, ...words.slice(i + 1)].join(' ');
        let clipped = rest;
        while (clipped.length > 3 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(clipped === rest ? rest : `${clipped.trimEnd()}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function actionTagForHit(result: string, isWin: boolean, isStealth: boolean): string {
  const lower = result.toLowerCase();
  if (isStealth && isWin) return 'STEALTH!';
  if (lower.includes('hosp')) return 'HOSP!';
  if (lower.includes('mug')) return 'MUG!';
  if (lower.includes('assist')) return 'ASSIST!';
  if (lower.includes('stale')) return 'STALEMATE';
  if (lower.includes('escape')) return 'ESCAPED';
  if (!isWin) return 'REPELLED';
  return 'STRIKE!';
}

function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// ── Vintage Silhouette Fighter Icons ────────────────────────────────────────

function drawFighterIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  side: WarMovieSide,
  options: {
    isAttacker: boolean;
    isStealth: boolean;
    scale: number;
    hitFlash: number;
  },
): void {
  const { isAttacker, isStealth, scale, hitFlash } = options;
  const r = 24 * scale;

  ctx.save();
  ctx.translate(x, y);

  // Outer vintage medallion ring
  ctx.beginPath();
  ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
  ctx.fillStyle = hitFlash > 0.1
    ? SEPIA.crimsonTint
    : side === 'ours'
      ? SEPIA.oursBadge
      : SEPIA.theirsBadge;
  ctx.fill();
  ctx.lineWidth = isAttacker ? 2.5 : 1.75;
  ctx.strokeStyle = hitFlash > 0.1
    ? SEPIA.cream
    : side === 'ours'
      ? SEPIA.oursStroke
      : SEPIA.theirsStroke;
  ctx.stroke();

  // Inner silhouette ink color
  const ink = hitFlash > 0.1
    ? SEPIA.cream
    : side === 'ours'
      ? SEPIA.darkInk
      : SEPIA.parchment;

  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;

  if (isStealth) {
    // Hooded stealth silhouette + mask eyes
    ctx.beginPath();
    ctx.arc(0, -4 * scale, 10 * scale, Math.PI, 0);
    ctx.lineTo(13 * scale, 14 * scale);
    ctx.lineTo(-13 * scale, 14 * scale);
    ctx.closePath();
    ctx.fill();

    // Glowing vintage eyes slit
    ctx.fillStyle = side === 'ours' ? SEPIA.oursBadge : SEPIA.theirsBadge;
    ctx.fillRect(-6 * scale, -4 * scale, 4.5 * scale, 2 * scale);
    ctx.fillRect(1.5 * scale, -4 * scale, 4.5 * scale, 2 * scale);
  } else {
    // Classic 1920s Noir Fighter: Fedora hat + head + broad trench-coat shoulders
    // Coat shoulders
    ctx.beginPath();
    ctx.moveTo(-14 * scale, 15 * scale);
    ctx.quadraticCurveTo(-12 * scale, 5 * scale, 0, 5 * scale);
    ctx.quadraticCurveTo(12 * scale, 5 * scale, 14 * scale, 15 * scale);
    ctx.closePath();
    ctx.fill();

    // Head
    ctx.beginPath();
    ctx.arc(0, -3 * scale, 6.2 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Fedora brim
    ctx.beginPath();
    ctx.ellipse(0, -8.5 * scale, 12.5 * scale, 2.3 * scale, side === 'ours' ? -0.08 : 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Fedora crown
    ctx.beginPath();
    ctx.moveTo(-7 * scale, -9 * scale);
    ctx.lineTo(-5 * scale, -16 * scale);
    ctx.lineTo(0, -14.5 * scale);
    ctx.lineTo(5 * scale, -16 * scale);
    ctx.lineTo(7 * scale, -9 * scale);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

// ── Vintage City Skyline Backdrop ───────────────────────────────────────────

function drawNoirSkyline(ctx: CanvasRenderingContext2D, horizonY: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(18, 13, 8, 0.55)';
  const buildings = [
    [0, 62, 58], [56, 98, 46], [100, 74, 52], [150, 122, 64], [212, 82, 48],
    [258, 56, 68], [324, 108, 54], [376, 66, 62], [436, 90, 50], [484, 52, 74],
    [556, 78, 56], [610, 44, 62], [670, 84, 54], [722, 62, 66], [786, 114, 58],
    [842, 72, 48], [888, 96, 64], [950, 58, 56], [1004, 118, 60], [1062, 80, 54],
    [1114, 104, 66], [1178, 68, 52], [1228, 86, 56],
  ];
  for (const [bx, bh, bw] of buildings) {
    ctx.fillRect(bx, horizonY - bh, bw, bh);
  }
  ctx.restore();
}

// ── Top Tug-of-War Score Arena ──────────────────────────────────────────────

function drawTugOfWarHeader(
  ctx: CanvasRenderingContext2D,
  reel: WarMovieReel,
  frame: WarMovieFrameState,
  ropePos: number,
): void {
  const w = WAR_MOVIE_WIDTH;
  const padX = 56;

  // Header panel background with double ink rule bottom
  ctx.save();
  ctx.fillStyle = 'rgba(20, 14, 9, 0.88)';
  ctx.fillRect(28, 26, w - 56, 148);
  ctx.strokeStyle = SEPIA.amber;
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 26, w - 56, 148);

  // Top meta bar: War title + live TCT clock + Hit counter
  ctx.font = '600 14px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = SEPIA.amber;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const warLabel =
    reel.warId !== null ? `RANKED WAR #${String(reel.warId)}` : 'RANKED WAR NEWSREEL';
  ctx.fillText(warLabel, padX, 48);

  ctx.textAlign = 'center';
  ctx.fillStyle = SEPIA.cream;
  ctx.fillText(formatTctClock(frame.currentTctTimestamp), w / 2, 48);

  ctx.textAlign = 'right';
  ctx.fillStyle = SEPIA.amber;
  ctx.fillText(
    `HIT ${frame.landedHitCount.toLocaleString('en-US')} / ${reel.totalWarHits.toLocaleString('en-US')}`,
    w - padX,
    48,
  );

  // Thin hairline under meta bar
  ctx.strokeStyle = 'rgba(200, 166, 110, 0.32)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, 64);
  ctx.lineTo(w - padX, 64);
  ctx.stroke();

  // Faction Names & Live Scores
  ctx.font = '700 22px "Newsreader", Georgia, serif';
  ctx.fillStyle = SEPIA.cream;
  ctx.textAlign = 'left';
  ctx.fillText(truncateLabel(reel.ourFactionName, 24), padX, 90);

  ctx.textAlign = 'right';
  ctx.fillStyle = SEPIA.parchment;
  ctx.fillText(truncateLabel(reel.opposingFactionName, 24), w - padX, 90);

  ctx.font = '600 26px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = SEPIA.cream;
  ctx.fillText(Math.round(frame.ourScore).toLocaleString('en-US'), padX, 124);

  ctx.textAlign = 'right';
  ctx.fillStyle = SEPIA.parchment;
  ctx.fillText(Math.round(frame.theirScore).toLocaleString('en-US'), w - padX, 124);

  // Center Tug-of-War Rope Track
  const trackLeft = 280;
  const trackRight = w - 280;
  const trackW = trackRight - trackLeft;
  const trackY = 114;
  const centerX = (trackLeft + trackRight) / 2;

  // Rope trough backdrop
  ctx.fillStyle = '#140e09';
  ctx.fillRect(trackLeft, trackY - 12, trackW, 24);
  ctx.strokeStyle = SEPIA.midSepia;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(trackLeft, trackY - 12, trackW, 24);

  // Lead fill bar pulling from center toward the winning side
  const knotX = centerX + ropePos * (trackW * 0.44);
  const fillStart = Math.min(centerX, knotX);
  const fillW = Math.abs(knotX - centerX);
  if (fillW > 1) {
    ctx.fillStyle = ropePos < 0 ? 'rgba(231, 213, 177, 0.35)' : 'rgba(155, 62, 44, 0.48)';
    ctx.fillRect(fillStart, trackY - 10, fillW, 20);
  }

  // Braided vintage rope line with subtle tension tremor when hits are landing
  const tension = frame.activeHits.length > 0 ? Math.sin(frame.timeSec * 42) * 1.4 : 0;
  ctx.strokeStyle = SEPIA.ropeLight;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(trackLeft + 6, trackY);
  ctx.quadraticCurveTo(knotX, trackY + tension, trackRight - 6, trackY);
  ctx.stroke();

  // Diagonal braided rope notches
  ctx.strokeStyle = SEPIA.ropeDark;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 7]);
  ctx.beginPath();
  ctx.moveTo(trackLeft + 8, trackY);
  ctx.quadraticCurveTo(knotX, trackY + tension, trackRight - 8, trackY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Centerline equilibrium marker
  ctx.strokeStyle = SEPIA.amber;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(centerX, trackY - 19);
  ctx.lineTo(centerX, trackY + 19);
  ctx.stroke();

  // Moving Tug-of-War Ribbon / Knot Flag
  ctx.save();
  ctx.translate(knotX, trackY + tension * 0.5);
  // Pennant flag hanging from knot
  ctx.fillStyle = ropePos <= 0 ? SEPIA.cream : SEPIA.crimsonBright;
  ctx.strokeStyle = SEPIA.darkInk;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.lineTo(10, 0);
  ctx.lineTo(0, 14);
  ctx.lineTo(-10, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Lead status label under the rope
  ctx.font = '600 13px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = SEPIA.parchment;
  const absLead = Math.round(Math.abs(frame.lead));
  const leadLabel =
    absLead === 0
      ? 'DEAD EVEN'
      : frame.lead > 0
        ? `${truncateLabel(reel.ourFactionName.toUpperCase(), 22)} LEADS BY +${absLead.toLocaleString('en-US')}`
        : `${truncateLabel(reel.opposingFactionName.toUpperCase(), 22)} LEADS BY +${absLead.toLocaleString('en-US')}`;
  ctx.fillText(leadLabel, centerX, 152);

  // Active chain badge if chaining
  if (frame.latestChain >= 5 && frame.latestChainSide) {
    const chainX = frame.latestChainSide === 'ours' ? padX : w - padX;
    ctx.textAlign = frame.latestChainSide === 'ours' ? 'left' : 'right';
    ctx.fillStyle = SEPIA.amber;
    ctx.font = '600 12px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(`CHAIN ×${frame.latestChain}`, chainX, 152);
  }

  ctx.restore();
}

// ── Center Animated Hit Lanes (Attacker vs. Defender Icons) ─────────────────

function drawActiveHitLane(
  ctx: CanvasRenderingContext2D,
  active: WarMovieActiveHit,
): void {
  const { event, progress, lane } = active;
  const isOurs = event.side === 'ours';

  // 6 evenly spaced lanes in the middle duel arena
  const laneYs = [245, 315, 385, 455, 280, 420];
  const baseY = laneYs[lane % laneYs.length];

  const leftHomeX = 185;
  const rightHomeX = WAR_MOVIE_WIDTH - 185;
  const clashLeftX = WAR_MOVIE_WIDTH / 2 - 110;
  const clashRightX = WAR_MOVIE_WIDTH / 2 + 110;

  // Smooth fade in & fade out across [0, 1]
  const alpha =
    progress < 0.12
      ? progress / 0.12
      : progress > 0.82
        ? Math.max(0, (1 - progress) / 0.18)
        : 1;

  // Attacker lunges forward during [0..0.45], holds clash, then steps back
  const lungeCurve =
    progress < 0.42
      ? Math.sin((progress / 0.42) * (Math.PI / 2))
      : progress < 0.72
        ? 1
        : 1 - (progress - 0.72) / 0.28;

  // Impact jolt at progress ~0.40..0.68
  const impactPhase =
    progress >= 0.36 && progress <= 0.76
      ? Math.sin(((progress - 0.36) / 0.4) * Math.PI)
      : 0;
  const recoilPx = impactPhase * (event.isWin ? 22 : 8);

  const attStartX = isOurs ? leftHomeX : rightHomeX;
  const attEndX = isOurs ? clashLeftX : clashRightX;
  const defBaseX = isOurs ? clashRightX + 120 : clashLeftX - 120;

  const attX = attStartX + (attEndX - attStartX) * lungeCurve;
  const defX = defBaseX + (isOurs ? recoilPx : -recoilPx);

  ctx.save();
  ctx.globalAlpha = alpha;

  // Curved strike trajectory line from attacker to defender
  const arcProgress = Math.min(1, progress / 0.45);
  const strikeTargetX = attX + (defX - attX) * arcProgress;
  const midX = (attX + strikeTargetX) / 2;
  const arcLift = -26 * Math.sin(arcProgress * Math.PI);

  ctx.strokeStyle = event.isWin
    ? isOurs
      ? SEPIA.cream
      : SEPIA.crimsonBright
    : SEPIA.midSepia;
  ctx.lineWidth = event.isWin ? 3 : 2;
  ctx.setLineDash(event.isWin ? [] : [6, 5]);
  ctx.beginPath();
  ctx.moveTo(attX, baseY);
  ctx.quadraticCurveTo(midX, baseY + arcLift, strikeTargetX, baseY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Impact starburst & action stamp when blow lands
  if (impactPhase > 0.08) {
    const burstX = (attX + defX) / 2 + (isOurs ? 28 : -28);
    const burstR = 16 + impactPhase * 18;
    const spikes = 10;

    ctx.save();
    ctx.translate(burstX, baseY);
    ctx.fillStyle = event.isWin
      ? isOurs
        ? SEPIA.parchment
        : SEPIA.crimsonTint
      : SEPIA.darkInk;
    ctx.strokeStyle = SEPIA.cream;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let s = 0; s < spikes * 2; s++) {
      const r = s % 2 === 0 ? burstR : burstR * 0.52;
      const angle = (s * Math.PI) / spikes;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Action text inside / above starburst
    const tag = actionTagForHit(event.result, event.isWin, event.isStealth);
    ctx.font = '700 13px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = SEPIA.cream;
    ctx.fillText(tag, 0, -burstR - 10);

    // Rising respect gain puff
    if (event.isWin && event.respectGain > 0) {
      const rise = (progress - 0.36) * 44;
      ctx.font = '700 15px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = isOurs ? SEPIA.cream : SEPIA.crimsonBright;
      ctx.fillText(`+${event.respectGain.toFixed(2)}`, 0, -burstR - 26 - rise * 0.5);
    }
    ctx.restore();
  }

  // Draw Attacker & Defender silhouette icons
  drawFighterIcon(ctx, attX, baseY, event.side, {
    isAttacker: true,
    isStealth: event.isStealth,
    scale: 1,
    hitFlash: 0,
  });

  const defenderSide: WarMovieSide = isOurs ? 'theirs' : 'ours';
  drawFighterIcon(ctx, defX, baseY, defenderSide, {
    isAttacker: false,
    isStealth: false,
    scale: 0.94,
    hitFlash: event.isWin ? impactPhase : 0,
  });

  // Nameplates beneath both fighters
  ctx.font = '600 13px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const drawTag = (cx: number, cy: number, text: string, accent: boolean) => {
    const label = truncateLabel(text, 16);
    const metrics = ctx.measureText(label);
    const boxW = metrics.width + 14;
    ctx.fillStyle = 'rgba(18, 13, 8, 0.85)';
    ctx.fillRect(cx - boxW / 2, cy, boxW, 20);
    ctx.strokeStyle = accent ? SEPIA.amber : SEPIA.mutedInk;
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - boxW / 2, cy, boxW, 20);
    ctx.fillStyle = accent ? SEPIA.cream : SEPIA.parchment;
    ctx.fillText(label, cx, cy + 3);
  };

  drawTag(attX, baseY + 29, event.attackerName, true);
  drawTag(defX, baseY + 29, event.defenderName, false);

  ctx.restore();
}

// ── Bottom Newsreel Chronicle Caption Strip ─────────────────────────────────

function drawBottomChronicle(
  ctx: CanvasRenderingContext2D,
  frame: WarMovieFrameState,
): void {
  const w = WAR_MOVIE_WIDTH;
  const h = WAR_MOVIE_HEIGHT;
  const barTop = h - 134;

  ctx.save();
  ctx.fillStyle = 'rgba(18, 13, 8, 0.92)';
  ctx.fillRect(28, barTop, w - 56, 108);
  ctx.strokeStyle = SEPIA.amber;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(28, barTop, w - 56, 108);

  ctx.font = '600 12px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = SEPIA.amber;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('WIRE DISPATCH LOG', 48, barTop + 10);

  if (frame.recentHits.length === 0) {
    ctx.font = 'italic 16px "Newsreader", Georgia, serif';
    ctx.fillStyle = SEPIA.parchment;
    ctx.fillText('Awaiting the opening salvo…', 48, barTop + 38);
  } else {
    const lines = [...frame.recentHits].reverse().slice(0, 3);
    lines.forEach((hit, idx) => {
      const y = barTop + 31 + idx * 24;
      const isNewest = idx === 0;
      ctx.font = `${isNewest ? '600' : '400'} 14px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.fillStyle = isNewest
        ? SEPIA.cream
        : idx === 1
          ? SEPIA.parchment
          : SEPIA.midSepia;

      const verb = hit.result.toLowerCase();
      const scoreText = hit.isWin && hit.respectGain > 0 ? ` (+${hit.respectGain.toFixed(2)})` : '';
      const sideMarker = hit.side === 'ours' ? '▶' : '◀';
      const line = `${sideMarker} [${formatShortTime(hit.timestamp)} TCT] ${hit.attackerName} ${verb} ${hit.defenderName}${scoreText}`;
      ctx.fillText(truncateLabel(line, 104), 48, y);
    });
  }

  ctx.restore();
}

// ── Ornate 1920s Silent-Cinema Intertitle Card ──────────────────────────────

function drawIntertitleCard(
  ctx: CanvasRenderingContext2D,
  card: WarMovieIntertitleCard & { progress: number },
): void {
  const w = WAR_MOVIE_WIDTH;
  const h = WAR_MOVIE_HEIGHT;

  // Smooth fade in and out
  const fade =
    card.progress < 0.14
      ? card.progress / 0.14
      : card.progress > 0.86 && card.kind !== 'finale'
        ? Math.max(0, (1 - card.progress) / 0.14)
        : 1;

  ctx.save();
  ctx.fillStyle = SEPIA.cardBg;
  ctx.fillRect(0, 0, w, h);

  ctx.globalAlpha = fade;

  // Ornate Art-Deco double silent-cinema border
  const m1 = 44;
  const m2 = 58;
  ctx.strokeStyle = SEPIA.parchment;
  ctx.lineWidth = 3;
  ctx.strokeRect(m1, m1, w - m1 * 2, h - m1 * 2);

  ctx.strokeStyle = SEPIA.amber;
  ctx.lineWidth = 1.25;
  ctx.strokeRect(m2, m2, w - m2 * 2, h - m2 * 2);

  // Corner Art-Deco geometric brackets
  const corners: Array<[number, number, number, number]> = [
    [m1, m1, 1, 1],
    [w - m1, m1, -1, 1],
    [m1, h - m1, 1, -1],
    [w - m1, h - m1, -1, -1],
  ];
  ctx.strokeStyle = SEPIA.cream;
  ctx.lineWidth = 2.5;
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 4, cy + dy * 36);
    ctx.lineTo(cx + dx * 4, cy + dy * 4);
    ctx.lineTo(cx + dx * 36, cy + dy * 4);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx + dx * 22, cy + dy * 22, 4, 0, Math.PI * 2);
    ctx.fillStyle = SEPIA.amber;
    ctx.fill();
  }

  // Kicker banner at top of card
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 17px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = SEPIA.amber;
  ctx.fillText(card.kicker, w / 2, 178);

  // Ornamental divider rule under kicker
  ctx.strokeStyle = SEPIA.midSepia;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 170, 206);
  ctx.lineTo(w / 2 + 170, 206);
  ctx.stroke();

  // Main silent-cinema serif headline (word-wrapped)
  ctx.font = card.kind === 'opening' || card.kind === 'finale'
    ? '800 50px "Newsreader", Georgia, serif'
    : '700 44px "Newsreader", Georgia, serif';
  ctx.fillStyle = SEPIA.cream;
  const lines = wrapTextLines(ctx, card.headline, w - 240, 3);
  const lineHeight = 62;
  const blockStartY = h / 2 - ((lines.length - 1) * lineHeight) / 2 + (card.subtext ? -12 : 10);
  lines.forEach((line, idx) => {
    ctx.fillText(line, w / 2, blockStartY + idx * lineHeight);
  });

  // Optional subtitle beneath headline
  if (card.subtext) {
    ctx.font = 'italic 24px "Newsreader", Georgia, serif';
    ctx.fillStyle = SEPIA.parchment;
    const subLines = wrapTextLines(ctx, card.subtext, w - 260, 2);
    const subY = blockStartY + lines.length * lineHeight + 22;
    subLines.forEach((sLine, idx) => {
      ctx.fillText(sLine, w / 2, subY + idx * 32);
    });
  }

  // Classic cinema endmark flourish
  ctx.font = '600 15px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = SEPIA.midSepia;
  ctx.fillText(card.kind === 'finale' ? '— FIN —' : '✦  THE TORN PAGES  ✦', w / 2, h - 104);

  ctx.restore();
}

// ── Sepia Film Grain, Scratches, Flicker & Cinema Vignette Overlay ──────────

function drawVintageFilmOverlay(
  ctx: CanvasRenderingContext2D,
  timeSec: number,
  reducedMotion: boolean,
  recordingMode: boolean,
): void {
  const w = WAR_MOVIE_WIDTH;
  const h = WAR_MOVIE_HEIGHT;
  // Quantize to authentic silent-cinema shutter cadence; slower cadence during recording prevents VP8/VP9 bit starvation
  const filmFrame = reducedMotion ? 1 : Math.floor(timeSec * (recordingMode ? 12 : 18));

  ctx.save();

  // 1. Subtle projector lamp luminance flicker
  if (!reducedMotion) {
    const flickerAmp = recordingMode ? 0.032 : 0.055;
    const flicker = (pseudoRandom(filmFrame * 1.37) - 0.5) * flickerAmp;
    if (flicker > 0) {
      ctx.fillStyle = `rgba(245, 234, 208, ${flicker.toFixed(4)})`;
      ctx.fillRect(0, 0, w, h);
    } else if (flicker < 0) {
      ctx.fillStyle = `rgba(12, 8, 4, ${Math.abs(flicker).toFixed(4)})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  // 2. Vertical celluloid hairlines & soft dust specks
  if (!reducedMotion) {
    const scratchCount = recordingMode ? 2 : 2 + Math.floor(pseudoRandom(filmFrame * 3.1) * 3);
    for (let i = 0; i < scratchCount; i++) {
      const sx = pseudoRandom(filmFrame * 7.3 + i * 19.1) * w;
      const alpha = (recordingMode ? 0.03 : 0.04) + pseudoRandom(filmFrame * 5.7 + i) * 0.06;
      ctx.strokeStyle = i % 2 === 0
        ? `rgba(245, 234, 208, ${alpha.toFixed(3)})`
        : `rgba(14, 9, 5, ${(alpha * 1.3).toFixed(3)})`;
      ctx.lineWidth = 0.75 + pseudoRandom(filmFrame + i * 11) * 0.6;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx + (pseudoRandom(filmFrame + i) - 0.5) * 2, h);
      ctx.stroke();
    }

    // Fine sepia dust specks (kept sparse during video capture so text remains crisp)
    const speckCount = recordingMode ? 10 : 24;
    for (let d = 0; d < speckCount; d++) {
      const dx = pseudoRandom(filmFrame * 13.7 + d * 41.3) * w;
      const dy = pseudoRandom(filmFrame * 23.1 + d * 17.9) * h;
      const dr = 0.8 + pseudoRandom(filmFrame + d * 5.3) * 1.4;
      ctx.fillStyle = d % 3 === 0 ? 'rgba(245, 234, 208, 0.12)' : 'rgba(18, 12, 6, 0.15)';
      ctx.fillRect(dx, dy, dr, dr);
    }
  }

  // 3. Warm sepia lens vignette
  const vignette = ctx.createRadialGradient(
    w / 2,
    h / 2,
    h * 0.36,
    w / 2,
    h / 2,
    w * 0.64,
  );
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(0.72, 'rgba(18, 12, 6, 0.28)');
  vignette.addColorStop(1, 'rgba(10, 6, 3, 0.76)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);

  // 4. Outer dark cinema projector gate frame
  ctx.strokeStyle = SEPIA.gateBlack;
  ctx.lineWidth = 18;
  ctx.strokeRect(0, 0, w, h);

  ctx.restore();
}

// ── Main Frame Renderer ─────────────────────────────────────────────────────

/**
 * Renders a complete silent-cinema sepia frame onto the provided Canvas 2D context,
 * automatically scaling from logical 1280×720 coordinates to the canvas's physical
 * resolution (e.g., 1920×1080 Full HD for crisp display and video recording).
 */
export function renderWarMovieFrame(
  ctx: CanvasRenderingContext2D,
  reel: WarMovieReel,
  frame: WarMovieFrameState,
  options: WarMovieRenderOptions = {},
): void {
  const reducedMotion = Boolean(options.reducedMotion);
  const recordingMode = Boolean(options.recordingMode);
  const ropePos = options.smoothedRopePosition ?? frame.ropePosition;
  const w = WAR_MOVIE_WIDTH;
  const h = WAR_MOVIE_HEIGHT;

  // Scale cleanly to physical canvas dimensions (e.g. 1920×1080 -> 1.5× Retina sharpness)
  const scaleX = (ctx.canvas?.width || w) / w;
  const scaleY = (ctx.canvas?.height || h) / h;

  ctx.save();
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) {
    ctx.imageSmoothingQuality = 'high';
  }

  // Subtle vertical gate weave jitter (authentic 1920s projector charm; steadied slightly when recording)
  const filmFrame = reducedMotion ? 0 : Math.floor(frame.timeSec * (recordingMode ? 12 : 18));
  const jitterAmp = reducedMotion ? 0 : recordingMode ? 0.55 : 1.3;
  const jitterX = (pseudoRandom(filmFrame * 2.17) - 0.5) * jitterAmp;
  const jitterY = (pseudoRandom(filmFrame * 4.83) - 0.5) * jitterAmp;

  ctx.save();
  ctx.fillStyle = SEPIA.gateBlack;
  ctx.fillRect(0, 0, w, h);
  ctx.translate(jitterX, jitterY);

  if (frame.activeCard) {
    drawIntertitleCard(ctx, frame.activeCard);
  } else {
    // Sepia stage gradient backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, SEPIA.stageBgTop);
    bgGrad.addColorStop(1, SEPIA.stageBgBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle Torn City silhouette skyline grounded above chronicle strip
    drawNoirSkyline(ctx, h - 134);

    // Center dividing battlefield line
    ctx.save();
    ctx.strokeStyle = 'rgba(200, 166, 110, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(w / 2, 184);
    ctx.lineTo(w / 2, h - 144);
    ctx.stroke();
    ctx.setLineDash([]);

    // Side camp watermarks
    ctx.font = '700 13px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(231, 213, 177, 0.42)';
    ctx.textAlign = 'left';
    ctx.fillText(`◀ ${truncateLabel(reel.ourFactionName.toUpperCase(), 26)}`, 56, 200);
    ctx.textAlign = 'right';
    ctx.fillText(`${truncateLabel(reel.opposingFactionName.toUpperCase(), 26)} ▶`, w - 56, 200);
    ctx.restore();

    // Top Tug-of-War Score Arena
    drawTugOfWarHeader(ctx, reel, frame, ropePos);

    // Center Animated Duel Stage
    if (frame.activeHits.length === 0) {
      // Quiet moment between bursts: show both factions facing off across the street
      drawFighterIcon(ctx, 220, 365, 'ours', {
        isAttacker: false,
        isStealth: false,
        scale: 1.15,
        hitFlash: 0,
      });
      drawFighterIcon(ctx, w - 220, 365, 'theirs', {
        isAttacker: false,
        isStealth: false,
        scale: 1.15,
        hitFlash: 0,
      });
      ctx.font = 'italic 19px "Newsreader", Georgia, serif';
      ctx.fillStyle = SEPIA.parchment;
      ctx.textAlign = 'center';
      ctx.fillText('Scouts watch the alleyways…', w / 2, 368);
    } else {
      for (const activeHit of frame.activeHits) {
        drawActiveHitLane(ctx, activeHit);
      }
    }

    // Bottom Wire Dispatch Caption Strip
    drawBottomChronicle(ctx, frame);
  }

  ctx.restore();

  // Vintage film overlay (flicker, scratches, dust, vignette, cinema gate)
  drawVintageFilmOverlay(ctx, frame.timeSec, reducedMotion, recordingMode);
  ctx.restore();
}

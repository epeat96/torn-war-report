import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WarMoviePlayer } from '../../src/components/war/WarMoviePlayer';
import {
  loadWhereItAllStartedMovie,
  WHERE_IT_ALL_STARTED_PAYLOAD,
} from '../../src/lib/easter-egg-where-it-all-started';
import { formatWarResultVerb } from '../../src/lib/war-movie-renderer';
import {
  getMovieExtensionForMime,
  sanitizeMovieFilename,
  WAR_MOVIE_QUALITY_PRESETS,
} from '../../src/lib/war-movie-recorder';
import {
  base41ToBytes,
  buildHighlightsReelFromReel,
  buildQrSegmentsForMovieUrl,
  buildReelFromDecodedMovie,
  buildShareableWarMovieLinks,
  bytesToBase41,
  decodeWarMovieDataPayload,
  encodeWarMoviePayload,
  extractMovieDataFromHash,
  generateMovieQrDataUrl,
  generateMovieQrSvg,
  getQrVersionForMovieUrl,
  HIGHLIGHTS_QR_MAX_VERSION,
  MAX_QR_VERSION,
  MOVIE_PAYLOAD_PREFIX_V3,
  MOVIE_PAYLOAD_PREFIX_V3_RAW,
} from '../../src/lib/war-movie-share';
import {
  buildSingleImageLinkPdf,
  generateCinemaTicketPdfBlob,
  generateCinemaTicketPngDataUrl,
  TICKET_HEIGHT,
  TICKET_WIDTH,
} from '../../src/lib/war-movie-ticket';
import {
  buildWarMovieReel,
  createDemoWarMovieInput,
  pickDefaultDurationSecForHits,
  sampleWarMovieFrame,
} from '../../src/lib/war-movie-timeline';
import type { RawAttack } from '../../src/lib/warMetrics';

const ROOT = resolve(import.meta.dirname, '..', '..');

function makeAttack(overrides: Partial<RawAttack> & { id: number }): RawAttack {
  return {
    started: 1760400000,
    ended: 1760400005,
    attacker_id: 101,
    attacker_name: 'Corvo',
    attacker_faction_id: 1000,
    defender_id: 201,
    defender_name: 'Rook',
    defender_faction_id: 2000,
    defender_faction_name: 'Iron Alibi',
    is_ranked_war: true,
    is_interrupted: false,
    is_raid: false,
    mod_war: 2,
    chain: 1,
    result: 'Hospitalized',
    respect_gain: 5.5,
    mod_fair_fight: 2.5,
    mod_group: 1,
    mod_retaliation: 1,
    mod_overseas: 1,
    mod_chain: 1,
    ...overrides,
  };
}

test('bundled open-license projector and ragtime audio files and CREDITS.md exist', () => {
  const projector = resolve(ROOT, 'public/audio/projector-loop.mp3');
  const ragtime = resolve(ROOT, 'public/audio/ragtime-piano.mp3');
  const credits = resolve(ROOT, 'public/audio/CREDITS.md');

  assert.equal(existsSync(projector), true, 'Expected public/audio/projector-loop.mp3');
  assert.equal(existsSync(ragtime), true, 'Expected public/audio/ragtime-piano.mp3');
  assert.equal(existsSync(credits), true, 'Expected public/audio/CREDITS.md');
  assert.ok(statSync(projector).size > 10_000, 'Expected non-empty projector MP3');
  assert.ok(statSync(ragtime).size > 10_000, 'Expected non-empty ragtime MP3');
});

test('buildWarMovieReel compiles chronological war hits, stealthed incoming strikes, tug-of-war scores, and winner finale', () => {
  const attacks: RawAttack[] = [
    // Outgoing non-war outside hit (must be excluded from war movie)
    makeAttack({
      id: 1,
      started: 1760400000,
      ended: 1760400004,
      defender_faction_id: 9999,
      defender_faction_name: 'Unrelated',
      is_ranked_war: false,
      mod_war: 1,
      respect_gain: 2.0,
    }),
    // Enemy stealthed war hit on us
    makeAttack({
      id: 2,
      started: 1760400010,
      ended: 1760400015,
      attacker_id: null,
      attacker_name: null,
      attacker_faction_id: null,
      defender_id: 101,
      defender_name: 'Corvo',
      defender_faction_id: 1000,
      defender_faction_name: 'Midnight Press',
      is_ranked_war: true,
      mod_war: 2,
      respect_gain: 8.0,
    }),
    // Our faction strikes back
    makeAttack({
      id: 3,
      started: 1760400030,
      ended: 1760400035,
      attacker_id: 102,
      attacker_name: 'Vesper',
      attacker_faction_id: 1000,
      defender_id: 201,
      defender_name: 'Rook',
      defender_faction_id: 2000,
      respect_gain: 12.5,
    }),
  ];

  const reel = buildWarMovieReel({
    attacks,
    ourFactionId: 1000,
    ourFactionName: 'Midnight Press',
    opposingFactionId: 2000,
    opposingFactionName: 'Iron Alibi',
    warId: 4040,
    warResult: 'victory',
    seed: 42,
  });

  assert.equal(reel.totalWarHits, 2);
  assert.equal(reel.totalOutsideHits, 1);
  assert.equal(reel.outsideHits.length, 1);
  assert.equal(reel.hits[0].side, 'theirs');
  assert.equal(reel.hits[0].isStealth, true);
  assert.equal(reel.hits[0].theirScoreAfter, 8);
  assert.equal(reel.hits[0].leadAfter, -8);

  assert.equal(reel.hits[1].side, 'ours');
  assert.equal(reel.hits[1].attackerName, 'Vesper');
  assert.equal(reel.hits[1].ourScoreAfter, 12.5);
  assert.equal(reel.hits[1].leadAfter, 4.5);

  assert.equal(reel.winnerSide, 'ours');
  assert.equal(reel.winnerName, 'Midnight Press');
  assert.equal(reel.mvpName, 'Vesper');
  assert.equal(reel.cards[0].kind, 'opening');
  const finaleCard = reel.cards.find(c => c.kind === 'finale');
  assert.ok(finaleCard, 'Expected finale verdict card');
  assert.match(finaleCard.headline, /VICTORY FOR MIDNIGHT PRESS/);
  assert.ok(reel.cards.some(c => c.kind === 'tug-of-war-graph'), 'Expected closing Tug-of-War graph card');
  assert.ok(reel.tugOfWarSeries.length >= 2, 'Expected sampled Tug-of-War series points');
  assert.equal(reel.tugOfWarSeries[reel.tugOfWarSeries.length - 1].rope, -1);
  assert.ok(reel.accolades.length >= 1, 'Expected derived accolade credits');
  assert.equal(reel.cards[reel.cards.length - 1].kind, 'accolades-credits');
});

test('createDemoWarMovieInput produces multi-scene reel with quiet-gap and lead-change intertitles and deterministic sampling', () => {
  const demoInput = createDemoWarMovieInput();
  const reel = buildWarMovieReel(demoInput);

  assert.ok(reel.totalWarHits >= 60);
  assert.ok(reel.cards.some(c => c.kind === 'gap'), 'Expected gap intertitle card');
  assert.ok(reel.cards.some(c => c.kind === 'lead-change'), 'Expected lead-change intertitle card');
  assert.equal(reel.winnerSide, 'ours');

  // Opening frame shows opening title card and zero landed hits
  const startFrame = sampleWarMovieFrame(reel, 0.5);
  assert.equal(startFrame.activeCard?.kind, 'opening');
  assert.equal(startFrame.landedHitCount, 0);
  assert.equal(startFrame.ropePosition, 0);

  // Mid-hit sampling returns active hit animation with bounded progress and normalized rope
  const midHit = reel.hits[Math.floor(reel.hits.length / 2)];
  const midFrame = sampleWarMovieFrame(reel, midHit.movieTimeSec + 0.15);
  assert.ok(midFrame.activeHits.length >= 1);
  assert.ok(midFrame.activeHits.length <= 6);
  assert.ok(midFrame.ropePosition >= -1 && midFrame.ropePosition <= 1);
  assert.ok(midFrame.landedHitCount >= midHit.index);

  // Closing sequence steps cleanly through finale -> tug-of-war-graph -> accolades-credits
  const demoFinale = reel.cards.find(c => c.kind === 'finale');
  const demoGraph = reel.cards.find(c => c.kind === 'tug-of-war-graph');
  const demoCredits = reel.cards.find(c => c.kind === 'accolades-credits');
  assert.ok(demoFinale && demoGraph && demoCredits, 'Expected finale, graph, and accolades credits cards');
  assert.equal(sampleWarMovieFrame(reel, demoFinale.startSec + 0.5).activeCard?.kind, 'finale');
  assert.equal(sampleWarMovieFrame(reel, demoGraph.startSec + 0.5).activeCard?.kind, 'tug-of-war-graph');

  // End frame lands on closing accolades credits card with final scores and tug-of-war pulled all the way to winner (-1)
  const endFrame = sampleWarMovieFrame(reel, reel.totalDurationSec);
  assert.equal(endFrame.activeCard?.kind, 'accolades-credits');
  assert.equal(endFrame.landedHitCount, reel.totalWarHits);
  assert.equal(endFrame.ourScore, reel.finalOurScore);
  assert.equal(endFrame.theirScore, reel.finalTheirScore);
  assert.equal(endFrame.ropePosition, -1);

  // Opponent victory must pull the tug-of-war all the way to the right end (+1) by the final hit
  const defeatReel = buildWarMovieReel({
    attacks: [
      makeAttack({ id: 1, ended: 1760400010, attacker_faction_id: 1000, defender_faction_id: 2000, respect_gain: 5 }),
      makeAttack({ id: 2, ended: 1760400030, attacker_faction_id: 2000, defender_faction_id: 1000, respect_gain: 18 }),
    ],
    ourFactionId: 1000,
    ourFactionName: 'Midnight Press',
    opposingFactionId: 2000,
    opposingFactionName: 'Iron Alibi',
    warTarget: 5000,
    warResult: 'defeat',
  });
  const defeatEnd = sampleWarMovieFrame(defeatReel, defeatReel.totalDurationSec);
  assert.equal(defeatEnd.ropePosition, 1);
});

test('rapid outside hits keep a single sidewalk outsider icon and stack an increasing combo counter without altering war score', () => {
  const attacks: RawAttack[] = [
    makeAttack({ id: 1, ended: 1760400000, attacker_faction_id: 1000, defender_faction_id: 2000, respect_gain: 5 }),
    // 5 rapid outside hits right after hit 1
    ...[0, 1, 2, 3, 4].map(k =>
      makeAttack({
        id: 50 + k,
        ended: 1760400005 + k * 2,
        attacker_id: 101 + k,
        attacker_name: `Chainer_${k}`,
        attacker_faction_id: 1000,
        defender_id: 9000 + k,
        defender_name: `Bystander_${k}`,
        defender_faction_id: 99999,
        is_ranked_war: false,
        mod_war: 1,
        chain: 10 + k,
        respect_gain: 2.5,
      }),
    ),
    // 3 rapid opposing-side outside hits right alongside ours
    ...[0, 1, 2].map(k =>
      makeAttack({
        id: 80 + k,
        ended: 1760400006 + k * 2,
        attacker_id: 201 + k,
        attacker_name: `EnemyChainer_${k}`,
        attacker_faction_id: 2000,
        defender_id: 9500 + k,
        defender_name: `EnemyBystander_${k}`,
        defender_faction_id: 88888,
        is_ranked_war: false,
        mod_war: 1,
        chain: 20 + k,
        respect_gain: 2.2,
      }),
    ),
    makeAttack({ id: 2, ended: 1760400200, attacker_faction_id: 1000, defender_faction_id: 2000, respect_gain: 8 }),
  ];

  const reel = buildWarMovieReel({
    attacks,
    ourFactionId: 1000,
    ourFactionName: 'Midnight Press',
    opposingFactionId: 2000,
    opposingFactionName: 'Iron Alibi',
    warResult: 'victory',
  });

  assert.equal(reel.totalWarHits, 2);
  assert.equal(reel.totalOutsideHits, 8);
  assert.equal(reel.finalOurScore, 13); // outside hits never inflate war score!

  const lastOutTime = reel.outsideHits[reel.outsideHits.length - 1].movieTimeSec;
  const frame = sampleWarMovieFrame(reel, lastOutTime + 0.05);
  assert.ok(frame.sidewalkOutside, 'Expected active left sidewalk outsider for our outside hits');
  assert.equal(frame.sidewalkOutside.side, 'ours');
  assert.equal(frame.sidewalkOutside.comboCount, 5);
  assert.ok(frame.sidewalkOutside.attackers.length >= 2);
  assert.ok(frame.sidewalkOutsideTheirs, 'Expected active right sidewalk outsider for opponent outside hits');
  assert.equal(frame.sidewalkOutsideTheirs.side, 'theirs');
  assert.equal(frame.sidewalkOutsideTheirs.comboCount, 3);
});

test('pickDefaultDurationSecForHits rounds to the nearest threshold from 1m (small) and 2m (500 hits) up to 10m (24k hits)', () => {
  assert.equal(pickDefaultDurationSecForHits(72), 60);
  assert.equal(pickDefaultDurationSecForHits(299), 60);
  assert.equal(pickDefaultDurationSecForHits(500), 120);
  assert.equal(pickDefaultDurationSecForHits(2000), 240);
  assert.equal(pickDefaultDurationSecForHits(6000), 360);
  assert.equal(pickDefaultDurationSecForHits(14000), 480);
  assert.equal(pickDefaultDurationSecForHits(24000), 600);
  assert.equal(pickDefaultDurationSecForHits(30000), 600);
});

test('buildWarMovieReel handles empty wars safely without NaN durations', () => {
  const reel = buildWarMovieReel({
    attacks: [],
    ourFactionId: 1000,
    ourFactionName: 'Quiet Faction',
    opposingFactionName: 'Ghost Squad',
  });

  assert.equal(reel.totalWarHits, 0);
  assert.ok(Number.isFinite(reel.totalDurationSec) && reel.totalDurationSec > 0);
  assert.equal(reel.cards.length, 2);
  const frame = sampleWarMovieFrame(reel, 0);
  assert.equal(frame.activeCard?.kind, 'opening');
});

test('sanitizeMovieFilename and quality presets provide 1080p HD high-bitrate MP4 defaults', () => {
  const name = sanitizeMovieFilename('Midnight Press!', 'The Iron Alibi #2', 9981);
  assert.equal(name, 'torn-war-movie-midnight-press-vs-the-iron-alibi-2-war-9981.mp4');
  assert.equal(sanitizeMovieFilename('A', 'B', 1, 'webm'), 'torn-war-movie-a-vs-b-war-1.webm');
  assert.equal(getMovieExtensionForMime('video/mp4;codecs=avc1.640028,mp4a.40.2'), 'mp4');
  assert.equal(getMovieExtensionForMime('video/webm;codecs=vp9,opus'), 'webm');
  assert.equal(WAR_MOVIE_QUALITY_PRESETS.high.width, 1920);
  assert.equal(WAR_MOVIE_QUALITY_PRESETS.high.height, 1080);
  assert.equal(WAR_MOVIE_QUALITY_PRESETS.high.fps, 60);
  assert.ok(WAR_MOVIE_QUALITY_PRESETS.high.videoBitsPerSecond >= 12_000_000);
});

test('WarMoviePlayer renders 1080p sepia cinema stage, controls, transcript, and audio credits in SSR', () => {
  const html = renderToStaticMarkup(
    <WarMoviePlayer movieInput={createDemoWarMovieInput()} baseUrl="/torn-war-report" />,
  );

  assert.match(html, /War Movie — Silent Sepia Newsreel/);
  assert.match(html, /<canvas[^>]*width="1920"[^>]*height="1080"/);
  assert.match(html, /Start Projector/);
  assert.match(html, /Full War/);
  assert.match(html, /Highlights/);
  assert.match(html, /When should I use Highlights vs\. Full War\?/);
  assert.match(html, /Share \/ QR Code/);
  assert.match(html, /Shuffle Intertitles/);
  assert.match(html, /Battle Length/);
  assert.match(html, /Keys: Space play\/pause/);
  assert.match(html, /Opening Title/);
  assert.match(html, /Graph/);
  assert.match(html, /Credits/);
  assert.match(html, /Projector/);
  assert.match(html, /Ragtime Piano/);
  assert.match(html, /Mute/);
  assert.match(html, /Fullscreen/);
  assert.match(html, /Accessible Reel Transcript/);
  assert.match(html, /Work With Sounds/);
  assert.match(html, /Scott Joplin/);
});

test('formatWarResultVerb produces natural past-tense phrasing for Torn attack results', () => {
  assert.equal(formatWarResultVerb('Escape'), 'escaped from');
  assert.equal(formatWarResultVerb('Stalemate'), 'stalemated with');
  assert.equal(formatWarResultVerb('Timeout'), 'timed out against');
  assert.equal(formatWarResultVerb('Lost'), 'lost to');
  assert.equal(formatWarResultVerb('Assist'), 'assisted against');
  assert.equal(formatWarResultVerb('Hospitalized'), 'hospitalized');
  assert.equal(formatWarResultVerb('Mugged'), 'mugged');
  assert.equal(formatWarResultVerb('Attacked'), 'attacked');
});

test('WarMoviePlayer renders sample demo CTA when loaded without raw attack timestamps', () => {
  const html = renderToStaticMarkup(<WarMoviePlayer movieInput={null} />);
  assert.match(html, /Play Sample Demo Reel/);
  assert.doesNotMatch(html, /<canvas/);
});

test('bytesToBase41 & base41ToBytes round-trip odd and even binary buffers using pure QR Alphanumeric chars', () => {
  const even = new Uint8Array([0, 1, 127, 128, 254, 255, 42, 99]);
  const odd = new Uint8Array([255, 0, 17, 128, 200]);

  const encEven = bytesToBase41(even);
  const encOdd = bytesToBase41(odd);
  assert.match(encEven, /^[0-9A-Z$+\-/:]+$/);
  assert.match(encOdd, /^[0-9A-Z$+\-/:]+$/);
  assert.deepEqual(base41ToBytes(encEven), even);
  assert.deepEqual(base41ToBytes(encOdd), odd);
});

test('encodeWarMoviePayload & decodeWarMovieDataPayload round-trip M3 max-compression QR Alphanumeric #data war movies', async () => {
  const demoReel = buildWarMovieReel(createDemoWarMovieInput());
  const { payload, hitCount, sampled, rawBinaryBytes, compressedBytes } =
    await encodeWarMoviePayload(demoReel, { seed: 1927 });

  assert.equal(sampled, false);
  assert.equal(hitCount, demoReel.totalWarHits);
  assert.ok(
    payload.startsWith(MOVIE_PAYLOAD_PREFIX_V3) || payload.startsWith(MOVIE_PAYLOAD_PREFIX_V3_RAW),
    `Expected v3 M3./M3R. payload prefix, got ${payload.slice(0, 8)}`,
  );
  assert.ok(rawBinaryBytes > 0);
  assert.ok(compressedBytes > 0 && compressedBytes <= rawBinaryBytes);
  assert.ok(payload.length < 600, `Expected ultra-tight M3 payload (<600 chars), got ${payload.length}`);

  const hash = `#data=${payload}`;
  assert.equal(extractMovieDataFromHash(hash), payload);
  assert.equal(extractMovieDataFromHash('#movie'), null);
  assert.equal(extractMovieDataFromHash('#share=abc'), null);

  const url = `https://epeat96.github.io/torn-war-report/${hash}`;
  const segments = buildQrSegmentsForMovieUrl(url);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].mode, 'byte');
  assert.equal(segments[1].mode, 'alphanumeric');
  const qrVer = getQrVersionForMovieUrl(url);
  assert.ok(qrVer !== null && qrVer <= 15, `Expected low QR version for demo reel, got v${qrVer}`);

  const decoded = await decodeWarMovieDataPayload(payload);
  assert.equal(decoded.isHighlightsEdition, false);
  assert.equal(decoded.includedHitCount, demoReel.totalWarHits);
  assert.equal(decoded.originalHitCount, demoReel.totalWarHits);

  const rebuilt = buildReelFromDecodedMovie(decoded);
  assert.equal(rebuilt.ourFactionName, demoReel.ourFactionName);
  assert.equal(rebuilt.opposingFactionName, demoReel.opposingFactionName);
  assert.equal(rebuilt.totalWarHits, demoReel.totalWarHits);
  assert.equal(rebuilt.winnerSide, demoReel.winnerSide);
  assert.ok(Math.abs(rebuilt.finalOurScore - demoReel.finalOurScore) < 3);
  assert.ok(Math.abs(rebuilt.finalTheirScore - demoReel.finalTheirScore) < 3);
});

test('decodeWarMovieDataPayload stays backwards compatible with legacy v1 m0. JSON links', async () => {
  const legacyObj = {
    v: 1,
    o: 'Midnight Press',
    e: 'Iron Alibi',
    w: 4040,
    s: 1760400000,
    t: 1760400120,
    g: 500,
    r: 1,
    d: 42,
    n: 1,
    p: ['Vesper', 'Rook'],
    h: [[30, 1 | 2 | (1 << 5), 0, 1, 1250]],
  };
  const b64url = Buffer.from(JSON.stringify(legacyObj), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  const decoded = await decodeWarMovieDataPayload(`m0.${b64url}`);
  const rebuilt = buildReelFromDecodedMovie(decoded);

  assert.equal(rebuilt.ourFactionName, 'Midnight Press');
  assert.equal(rebuilt.opposingFactionName, 'Iron Alibi');
  assert.equal(rebuilt.totalWarHits, 1);
  assert.equal(rebuilt.winnerSide, 'ours');
  assert.equal(rebuilt.finalOurScore, 12.5);
});

test('cinema ticket exports high-res 2160×880 dimensions and generates valid clickable PDF 1.4 with embedded full #data URI', async () => {
  assert.equal(TICKET_WIDTH, 2160);
  assert.equal(TICKET_HEIGHT, 880);
  assert.equal(typeof generateCinemaTicketPngDataUrl, 'function');
  assert.equal(typeof generateCinemaTicketPdfBlob, 'function');

  // Synthesize tiny 4×2 RGB buffer to verify spec-compliant PDF 1.4 structure & clickable URI link
  const rgb = new Uint8Array(4 * 2 * 3).fill(210);
  const fullUrl = 'https://epeat96.github.io/torn-war-report/#data=M3.TEST123456$+-/:';
  const pdfBytes = await buildSingleImageLinkPdf({
    rgbBytes: rgb,
    width: 4,
    height: 2,
    linkUrl: fullUrl,
    title: 'Midnight Press vs. Iron Alibi',
  });

  const pdfText = Buffer.from(pdfBytes).toString('latin1');
  assert.ok(pdfText.startsWith('%PDF-1.4\n'), 'Expected PDF 1.4 header');
  assert.ok(pdfText.includes('/Subtype /Image'), 'Expected embedded RGB image XObject');
  assert.ok(pdfText.includes('/Subtype /Link'), 'Expected clickable Link annotation');
  assert.ok(pdfText.includes(`/URI (${fullUrl})`), 'Expected full #data URI embedded in clickable PDF');
  assert.ok(pdfText.includes('xref\n0 8\n'), 'Expected valid cross-reference table for 7 objects');
  assert.ok(pdfText.trimEnd().endsWith('%%EOF'), 'Expected %%EOF trailer');
});

test('buildShareableWarMovieLinks fits 1,000-hit wars 100% lossless in a single QR and packs enormous 2,500-hit wars to QR Version 40-L', async () => {
  const buildNoisyWar = (count: number) => {
    const attacks: RawAttack[] = [];
    let cursorTs = 1760500000;
    let rng = 1234567;
    const nextRand = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng;
    };
    for (let i = 0; i < count; i++) {
      const r = nextRand();
      cursorTs += 3 + (r % 180);
      const isOurs = (r % 2) === 0;
      const attNum = nextRand() % 70;
      const defNum = nextRand() % 70;
      attacks.push(
        makeAttack({
          id: 10000 + i,
          started: cursorTs - 4,
          ended: cursorTs,
          attacker_id: isOurs ? 100 + attNum : 200 + attNum,
          attacker_name: isOurs ? `PressFighter_${attNum}` : `AlibiFighter_${attNum}`,
          attacker_faction_id: isOurs ? 1000 : 2000,
          defender_id: isOurs ? 200 + defNum : 100 + defNum,
          defender_name: isOurs ? `AlibiFighter_${defNum}` : `PressFighter_${defNum}`,
          defender_faction_id: isOurs ? 2000 : 1000,
          respect_gain: Math.round((2 + (nextRand() % 800) / 100) * 100) / 100,
        }),
      );
    }
    return buildWarMovieReel({
      attacks,
      ourFactionId: 1000,
      ourFactionName: 'Midnight Press',
      opposingFactionId: 2000,
      opposingFactionName: 'Iron Alibi',
      warId: 8888,
      warResult: 'victory',
    });
  };

  // 1,000-hit war MUST fit 100% of hits in a single QR code with ZERO sampling!
  const war1000 = buildNoisyWar(1000);
  const links1000 = await buildShareableWarMovieLinks(
    war1000,
    'https://epeat96.github.io/torn-war-report/',
  );
  assert.equal(links1000.totalHitCount, 1000);
  assert.equal(links1000.qrIsSampled, false, 'Expected 1,000-hit war to fit 100% lossless in QR V40-L');
  assert.equal(links1000.qrHitCount, 1000);
  assert.equal(links1000.qrUrl, links1000.fullUrl);
  assert.ok(links1000.qrVersion <= MAX_QR_VERSION);

  // Enormous 2,500-hit war keeps 100% of hits in fullUrl (for clickable PDF) and packs 1,000+ hits in QR V40-L!
  const war2500 = buildNoisyWar(2500);
  const links2500 = await buildShareableWarMovieLinks(
    war2500,
    'https://epeat96.github.io/torn-war-report/',
  );

  assert.equal(links2500.totalHitCount, 2500);
  assert.equal(links2500.qrIsSampled, true);
  assert.ok(links2500.qrHitCount >= 1000, `Expected >= 1,000 hits packed in QR V40-L, got ${links2500.qrHitCount}`);
  assert.ok(links2500.qrVersion <= MAX_QR_VERSION);
  assert.ok(links2500.fullUrl.includes('#data=M3.'));
  assert.ok(links2500.qrUrl.includes('#data=M3.'));

  const decodedFull = await decodeWarMovieDataPayload(links2500.fullPayload);
  assert.equal(decodedFull.includedHitCount, 2500);
  assert.equal(decodedFull.isHighlightsEdition, false);

  const decodedQr = await decodeWarMovieDataPayload(links2500.qrPayload);
  assert.equal(decodedQr.isHighlightsEdition, true);
  assert.equal(decodedQr.originalHitCount, 2500);
  assert.equal(decodedQr.includedHitCount, links2500.qrHitCount);

  const rebuiltQr = buildReelFromDecodedMovie(decodedQr);
  assert.equal(rebuiltQr.winnerSide, 'ours');
  assert.ok(Math.abs(rebuiltQr.finalOurScore - war2500.finalOurScore) < 2);

  const qrPng = await generateMovieQrDataUrl(links2500.qrUrl, 360);
  const qrSvg = await generateMovieQrSvg(links2500.qrUrl);
  assert.match(qrPng, /^data:image\/png;base64,/);
  assert.match(qrSvg, /<svg[\s\S]*<\/svg>/);

  // Explicit Highlights Only mode produces a faster-scanning compact QR (<= v28-L)
  const highlightsLinks = await buildShareableWarMovieLinks(
    war1000,
    'https://epeat96.github.io/torn-war-report/',
    { mode: 'highlights' },
  );
  assert.equal(highlightsLinks.fullLinkIsHighlights, true);
  assert.equal(highlightsLinks.qrIsSampled, true);
  assert.equal(highlightsLinks.fullUrl, highlightsLinks.qrUrl);
  assert.ok(
    highlightsLinks.qrVersion <= HIGHLIGHTS_QR_MAX_VERSION,
    `Expected compact Highlights QR <= v${HIGHLIGHTS_QR_MAX_VERSION}, got v${highlightsLinks.qrVersion}`,
  );
  assert.ok(highlightsLinks.qrHitCount < war1000.totalWarHits);

  // In-theater Highlights cut curates a shorter reel while preserving winner & exact final score
  const theaterHighlights = buildHighlightsReelFromReel(war1000);
  assert.ok(theaterHighlights.totalWarHits < war1000.totalWarHits);
  assert.ok(theaterHighlights.totalWarHits >= 24);
  assert.equal(theaterHighlights.winnerSide, war1000.winnerSide);
  assert.ok(Math.abs(theaterHighlights.finalOurScore - war1000.finalOurScore) < 3);
  assert.ok(Math.abs(theaterHighlights.finalTheirScore - war1000.finalTheirScore) < 3);
});

test('where-all-started easter egg decodes full Rosharan Alliance vs Unsupervised Adults archive reel', async () => {
  assert.ok(WHERE_IT_ALL_STARTED_PAYLOAD.startsWith('M3.'));
  const decoded = await loadWhereItAllStartedMovie();
  assert.equal(decoded.isHighlightsEdition, false);
  assert.equal(decoded.includedHitCount, 551);
  assert.equal(decoded.originalHitCount, 551);

  const reel = buildReelFromDecodedMovie(decoded);
  assert.equal(reel.ourFactionName, 'Rosharan Alliance');
  assert.equal(reel.opposingFactionName, 'Unsupervised Adults');
  assert.equal(reel.warId, 44445);
  assert.equal(reel.totalWarHits, 551);
  assert.equal(reel.winnerSide, 'ours');
  assert.equal(reel.winnerName, 'Rosharan Alliance');
  assert.equal(reel.finalOurScore, 2447.5);
  assert.equal(reel.finalTheirScore, 768.6);
  assert.doesNotMatch(JSON.stringify(decoded.movieInput), /Dark Covenant|Hotel Coalition/i);
});

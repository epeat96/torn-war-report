import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WarMoviePlayer } from '../../src/components/war/WarMoviePlayer';
import {
  getMovieExtensionForMime,
  sanitizeMovieFilename,
  WAR_MOVIE_QUALITY_PRESETS,
} from '../../src/lib/war-movie-recorder';
import {
  buildReelFromDecodedMovie,
  buildShareableWarMovieLinks,
  decodeWarMovieDataPayload,
  encodeWarMoviePayload,
  extractMovieDataFromHash,
  generateMovieQrDataUrl,
  generateMovieQrSvg,
  MAX_QR_URL_CHARS,
} from '../../src/lib/war-movie-share';
import {
  buildWarMovieReel,
  createDemoWarMovieInput,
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
  assert.equal(reel.cards[reel.cards.length - 1].kind, 'finale');
  assert.match(reel.cards[reel.cards.length - 1].headline, /VICTORY FOR MIDNIGHT PRESS/);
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

  // End frame lands on finale card with final scores
  const endFrame = sampleWarMovieFrame(reel, reel.totalDurationSec);
  assert.equal(endFrame.activeCard?.kind, 'finale');
  assert.equal(endFrame.landedHitCount, reel.totalWarHits);
  assert.equal(endFrame.ourScore, reel.finalOurScore);
  assert.equal(endFrame.theirScore, reel.finalTheirScore);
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
  assert.match(html, /Share \/ QR Code/);
  assert.match(html, /Shuffle Intertitles/);
  assert.match(html, /Projector/);
  assert.match(html, /Ragtime Piano/);
  assert.match(html, /Mute/);
  assert.match(html, /Fullscreen/);
  assert.match(html, /Accessible Reel Transcript/);
  assert.match(html, /Work With Sounds/);
  assert.match(html, /Scott Joplin/);
});

test('WarMoviePlayer renders sample demo CTA when loaded without raw attack timestamps', () => {
  const html = renderToStaticMarkup(<WarMoviePlayer movieInput={null} />);
  assert.match(html, /Play Sample Demo Reel/);
  assert.doesNotMatch(html, /<canvas/);
});

test('encodeWarMoviePayload & decodeWarMovieDataPayload round-trip compressed #data war movies losslessly', async () => {
  const demoReel = buildWarMovieReel(createDemoWarMovieInput());
  const { payload, hitCount, sampled } = await encodeWarMoviePayload(demoReel, { seed: 1927 });

  assert.equal(sampled, false);
  assert.equal(hitCount, demoReel.totalWarHits);
  assert.ok(payload.startsWith('m1.') || payload.startsWith('m0.'));

  const hash = `#data=${payload}`;
  assert.equal(extractMovieDataFromHash(hash), payload);
  assert.equal(extractMovieDataFromHash('#movie'), null);
  assert.equal(extractMovieDataFromHash('#share=abc'), null);

  const decoded = await decodeWarMovieDataPayload(payload);
  assert.equal(decoded.isHighlightsEdition, false);
  assert.equal(decoded.includedHitCount, demoReel.totalWarHits);
  assert.equal(decoded.originalHitCount, demoReel.totalWarHits);

  const rebuilt = buildReelFromDecodedMovie(decoded);
  assert.equal(rebuilt.ourFactionName, demoReel.ourFactionName);
  assert.equal(rebuilt.opposingFactionName, demoReel.opposingFactionName);
  assert.equal(rebuilt.totalWarHits, demoReel.totalWarHits);
  assert.equal(rebuilt.winnerSide, demoReel.winnerSide);
  assert.ok(Math.abs(rebuilt.finalOurScore - demoReel.finalOurScore) < 1);
  assert.ok(Math.abs(rebuilt.finalTheirScore - demoReel.finalTheirScore) < 1);
});

test('buildShareableWarMovieLinks fits huge noisy 1,500-hit wars into scannable QR codes and generates valid QR PNG/SVG', async () => {
  const attacks: RawAttack[] = [];
  let cursorTs = 1760500000;
  let rng = 1234567;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng;
  };
  for (let i = 0; i < 1500; i++) {
    const r = nextRand();
    cursorTs += 3 + (r % 210);
    const isOurs = (r % 5) !== 0;
    const attNum = nextRand() % 85;
    const defNum = nextRand() % 85;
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
        respect_gain: Math.round((2 + (nextRand() % 950) / 100) * 100) / 100,
      }),
    );
  }

  const giantReel = buildWarMovieReel({
    attacks,
    ourFactionId: 1000,
    ourFactionName: 'Midnight Press',
    opposingFactionId: 2000,
    opposingFactionName: 'Iron Alibi',
    warId: 8888,
    warResult: 'victory',
  });

  const links = await buildShareableWarMovieLinks(
    giantReel,
    'https://epeat96.github.io/torn-war-report/',
  );

  assert.equal(links.totalHitCount, 1500);
  assert.equal(links.qrIsSampled, true);
  assert.ok(
    links.qrUrl.length <= MAX_QR_URL_CHARS,
    `Expected QR URL <= ${MAX_QR_URL_CHARS} chars, got ${links.qrUrl.length}`,
  );
  assert.ok(links.fullUrl.includes('#data='));
  assert.ok(links.qrUrl.includes('#data='));

  const decodedQr = await decodeWarMovieDataPayload(links.qrPayload);
  assert.equal(decodedQr.isHighlightsEdition, true);
  assert.equal(decodedQr.originalHitCount, 1500);
  assert.equal(decodedQr.includedHitCount, links.qrHitCount);

  const rebuiltQr = buildReelFromDecodedMovie(decodedQr);
  assert.equal(rebuiltQr.winnerSide, 'ours');

  const qrPng = await generateMovieQrDataUrl(links.qrUrl, 240);
  const qrSvg = await generateMovieQrSvg(links.qrUrl);
  assert.match(qrPng, /^data:image\/png;base64,/);
  assert.match(qrSvg, /<svg[\s\S]*<\/svg>/);
});

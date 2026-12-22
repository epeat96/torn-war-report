import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CopyPlayerIdButton } from '../../src/components/community/CopyPlayerIdButton';
import { ReleaseToastBanner } from '../../src/components/community/ReleaseToastBanner';
import { APP_VERSION, getLatestRelease } from '../../src/lib/changelog';

const ROOT = resolve(import.meta.dirname, '..', '..');

describe('community React components', () => {
  test('CopyPlayerIdButton renders accessible button and aria-live status region for 3633222', () => {
    const html = renderToStaticMarkup(<CopyPlayerIdButton />);
    assert.match(html, /Copy Player ID/);
    assert.match(html, /3633222/);
    assert.match(html, /aria-label="Copy Epeat&#x27;s Torn Player ID 3633222"/);
    assert.match(html, /aria-live="polite"/);
    assert.match(html, /role="status"/);
  });

  test('ReleaseToastBanner stays hidden on default SSR render to prevent hydration flicker', () => {
    const html = renderToStaticMarkup(<ReleaseToastBanner />);
    assert.equal(html, '');
  });

  test('ReleaseToastBanner renders version, headline, /whats-new link, and Dismiss controls when visible', () => {
    const latest = getLatestRelease();
    assert.ok(latest, 'Expected latest release');

    const html = renderToStaticMarkup(
      <ReleaseToastBanner initialVisible={true} whatsNewHref="/whats-new" />,
    );
    assert.match(html, new RegExp(`v${APP_VERSION.replaceAll('.', '\\.')}`));
    assert.match(html, /Fresh Off the Press/);
    assert.match(html, /href="\/whats-new"/);
    assert.match(html, /Read What&#x27;s New/);
    assert.match(html, /Dismiss release notice/);
    assert.match(html, /Dismiss<\/button>/);
  });
});

describe('community Astro pages', () => {
  test('donate.astro places message commands above editorial prose with Torn CTA, CopyPlayerIdButton, and /thank-you callout', () => {
    const src = readFileSync(resolve(ROOT, 'src/pages/donate.astro'), 'utf8');
    assert.match(src, /CREATOR_TORN_PROFILE_URL/);
    assert.match(src, /target="_blank"/);
    assert.match(src, /rel="noopener noreferrer"/);
    assert.match(src, /CopyPlayerIdButton/);
    assert.match(src, /\/thank-you/);
    assert.match(src, /Xanax/);
    assert.match(src, /shoutout &lt;your text&gt;/);
    assert.match(src, /gift &lt;playerId&gt;/);
    assert.match(src, />anon</);
    assert.match(src, /Cloudflare Web Analytics/);

    const commandsIdx = src.indexOf('id="message-commands-heading"');
    const editorialIdx = src.indexOf('Our Pressroom Promise');
    assert.ok(commandsIdx > 0, 'Expected message commands section');
    assert.ok(editorialIdx > 0, 'Expected condensed editorial promise section');
    assert.ok(
      commandsIdx < editorialIdx,
      'Message commands clipping must appear above the condensed editorial prose',
    );
  });

  test('thank-you.astro consumes src/lib/donators.ts, pluralizes Patron/Patrons, and renders founding-supporters state cleanly', () => {
    const src = readFileSync(resolve(ROOT, 'src/pages/thank-you.astro'), 'utf8');
    assert.match(src, /from '\.\.\/lib\/donators'/);
    assert.match(src, /sortDonators\(TOP_DONATORS\)/);
    assert.match(src, /Founding Supporters Edition/);
    assert.match(src, /\/donate/);
    assert.match(src, /target="_blank"/);
    assert.match(src, /rel="noopener noreferrer"/);
    assert.match(src, /rankedDonators\.length === 1 \? 'Patron' : 'Patrons'/);
  });

  test('whats-new.astro renders APP_VERSION, CHANGELOG_RELEASES, pluralizes Dispatch/Dispatches, and marks version seen', () => {
    const src = readFileSync(resolve(ROOT, 'src/pages/whats-new.astro'), 'utf8');
    assert.match(src, /from '\.\.\/lib\/changelog'/);
    assert.match(src, /APP_VERSION/);
    assert.match(src, /CHANGELOG_RELEASES/);
    assert.match(src, /LAST_SEEN_VERSION_STORAGE_KEY/);
    assert.match(src, /window\.localStorage\.setItem/);
    assert.match(src, /latestRelease\.entries\.length === 1 \? 'Dispatch' : 'Dispatches'/);
  });
});

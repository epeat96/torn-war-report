import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as pagination from '../src/lib/torn-pagination';

test('non-string metadata cursors fail instead of being forwarded', () => {
  assert.throws(() => pagination.getNextUrl({ _metadata: { links: { next: { url: 'https://evil.test' } } } }), /pagination/i);
});

test('metadata URLs require the expected HTTPS Torn origin and endpoint', () => {
  for (const value of ['https://evil.test/v2/faction/attacks?from=2', 'http://api.torn.com/v2/faction/attacks?from=2', 'https://api.torn.com/v2/user?from=2', 'https://user:pass@api.torn.com/v2/faction/attacks?from=2', 'https://api.torn.com:444/v2/faction/attacks?from=2']) {
    assert.throws(() => pagination.validatePaginationUrl(value, 'attacks', { from: 1, to: 10 }), /Invalid Torn pagination/);
  }
});

test('valid relative cursors rebuild only trusted query parameters without keys', () => {
  const url = new URL(pagination.validatePaginationUrl('?from=2&to=999&key=stolen&sort=DESC&limit=999&extra=x', 'attacks', { from: 1, to: 10 }));
  assert.equal(url.origin, 'https://api.torn.com');
  assert.equal(url.pathname, '/v2/faction/attacks');
  assert.deepEqual(Object.fromEntries(url.searchParams), { from: '2', to: '10', sort: 'ASC', limit: '100' });
});

test('missing, repeated, malformed and out-of-range cursors are rejected', () => {
  for (const query of ['', '?from=1&from=2', '?from=2oops', '?from=-1', '?from=0', '?from=1.2', '?from=99999999999999999999']) {
    assert.throws(() => pagination.validatePaginationUrl(`https://api.torn.com/v2/faction/revives${query}`, 'revives', { from: 1, to: 10 }), /Invalid Torn pagination/);
  }
});

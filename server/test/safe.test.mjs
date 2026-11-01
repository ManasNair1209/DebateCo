import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, safeUrl, verificationBadgeHtml, quoteBadgeHtml } from '../../src/safe.js';

test('escapeHtml neutralises markup and attribute breakouts', () => {
  assert.equal(escapeHtml('<img src=x onerror="a()"> & \'q\''), '&lt;img src=x onerror=&quot;a()&quot;&gt; &amp; &#39;q&#39;');
  assert.equal(escapeHtml(null), '');
});

test('safeUrl only allows http(s) and escapes the result', () => {
  assert.equal(safeUrl('javascript:alert(1)'), '#');
  assert.equal(safeUrl('data:text/html,<script>'), '#');
  assert.equal(safeUrl('not a url'), '#');
  assert.equal(safeUrl('https://example.org/a?b="c"'), 'https://example.org/a?b=%22c%22');
});

test('verification badges are honest: unknown provenance is never shown as verified', () => {
  assert.match(verificationBadgeHtml({ verification: 'grounded' }), /Search-verified/);
  assert.match(verificationBadgeHtml({ verification: 'something-else' }), /Unverified/);
  assert.match(verificationBadgeHtml(undefined), /Unverified/);
});

test('quote badges: confirmed, paraphrase, and flagged figures', () => {
  assert.equal(quoteBadgeHtml({ quoteCheck: { status: 'unchecked' } }), '');
  assert.equal(quoteBadgeHtml({}), '');
  assert.match(quoteBadgeHtml({ quoteCheck: { status: 'confirmed', numbersMissing: [] } }), /Quote on page/);
  assert.match(quoteBadgeHtml({ quoteCheck: { status: 'partial', numbersMissing: [] } }), /Paraphrase/);
  const flagged = quoteBadgeHtml({ quoteCheck: { status: 'confirmed', numbersMissing: ['87%'] } });
  assert.match(flagged, /Figure not on page/);
  assert.match(flagged, /87%/);
});

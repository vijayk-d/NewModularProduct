import test from 'node:test';
import assert from 'node:assert/strict';
import {applicationName, applicationPageTitle, renderApplicationHeading} from '../../../src/interfaces/http/application-summary-view.js';

test('the heading names the role and organisation, with Application review as a label', () => {
  const html = renderApplicationHeading({role: 'Delivery Manager', organisation: 'Example Ltd'});
  assert.match(html, /<p class="application-heading__label">Application review<\/p>/);
  assert.match(html, /<h1 class="application-heading">Delivery Manager · Example Ltd<\/h1>/);
  assert.equal(applicationPageTitle({role: 'Delivery Manager', organisation: 'Example Ltd'}), 'Delivery Manager · Example Ltd — Application review');
});

test('missing or "Not specified" values fall back to the plain heading', () => {
  assert.equal(renderApplicationHeading({}), '<h1>Application review</h1>');
  assert.equal(applicationPageTitle({role: ' ', organisation: 'Not specified'}), 'Application review');
  assert.equal(applicationName({role: 'Delivery  Manager\n', organisation: ''}), 'Delivery Manager');
});

test('names are escaped', () => {
  assert.match(renderApplicationHeading({role: '<script>x</script>', organisation: 'A & B'}), /&lt;script&gt;x&lt;\/script&gt; · A &amp; B/);
});

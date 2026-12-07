import test from 'node:test';
import assert from 'node:assert/strict';
import { renderApplicationForm } from '../../../src/interfaces/http/rendering.js';

test('role codes have no visible text box: stored codes travel in a hidden field for the checkboxes', () => {
  const html = renderApplicationForm({ formData: { preferredRoleCodes: ['PM', 'ADL'] } });
  assert.match(html, /<input type="hidden" id="preferredRoleCodes" name="preferredRoleCodes" value="PM, ADL">/);
  assert.doesNotMatch(html, /preferred-role-fallback/);
  assert.doesNotMatch(html, /placeholder="SM, ADL"/);
  assert.match(html, /id="preferred-role-list"/);
});

test('job poster import is ticked by default and keeps an explicit untick after a validation error', () => {
  assert.match(renderApplicationForm(), /name="importJobPosters" value="true" checked>/);
  assert.match(renderApplicationForm({ formData: { importJobPosters: true } }), /name="importJobPosters" value="true" checked>/);
  assert.match(renderApplicationForm({ formData: { importJobPosters: false } }), /name="importJobPosters" value="true">/);
});

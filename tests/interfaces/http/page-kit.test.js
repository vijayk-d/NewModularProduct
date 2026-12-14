import test from 'node:test';
import assert from 'node:assert/strict';
import {renderPageHeader, renderStatus, renderCard, renderTable} from '../../../src/interfaces/http/page-kit.js';

test('page header: escaped title, optional lead and actions', () => {
  assert.equal(renderPageHeader({title: 'Jobs <&>'}), '<header class="nmp-page-header"><div class="nmp-page-header__text"><h1>Jobs &lt;&amp;&gt;</h1></div></header>');
  const full = renderPageHeader({title: 'Sending', lead: 'One email at a time.', actionsHtml: '<button class="nmp-button">Pause</button>'});
  assert.match(full, /<p class="nmp-page-header__lead">One email at a time\.<\/p>/);
  assert.match(full, /<div class="nmp-page-header__actions"><button class="nmp-button">Pause<\/button><\/div>/);
});

test('status: errors are alerts, others are polite; the level is said in words, not only colour', () => {
  assert.match(renderStatus({level: 'error', text: 'Gmail sign-in failed. Re-authorise Gmail on System check.'}), /^<div class="nmp-status nmp-status--error" role="alert">.*Problem: <\/span>Gmail sign-in failed/);
  assert.match(renderStatus({level: 'success', text: 'Saved'}), /role="status".*Done: <\/span>Saved/);
  assert.match(renderStatus({level: 'nonsense', text: 'x', id: 'msg'}), /nmp-status--info" role="status" id="msg"/);
  assert.match(renderStatus({text: '<b>'}), /&lt;b&gt;/);
});

test('card: plain section with a heading, or a folding details card', () => {
  assert.equal(renderCard({title: 'Today', bodyHtml: '<p>x</p>'}), '<section class="nmp-card"><h2>Today</h2><p>x</p></section>');
  assert.equal(renderCard({title: 'Earlier', bodyHtml: '<p>y</p>', fold: true, id: 'earlier'}), '<details class="nmp-card nmp-card--fold" id="earlier"><summary>Earlier</summary><p>y</p></details>');
  assert.match(renderCard({title: 'Open', fold: true, open: true}), /<details class="nmp-card nmp-card--fold" open>/);
});

test('table: caption, column headers, escaped cells, numeric alignment, labels for the phone layout', () => {
  const html = renderTable({caption: 'Sent', stack: true, columns: [{key: 'org', label: 'Organisation'}, {key: 'n', label: 'Emails', numeric: true}], rows: [{org: 'A&B', n: 3}]});
  assert.match(html, /^<div class="nmp-table-wrap"><table class="nmp-table nmp-table--stack"><caption>Sent<\/caption>/);
  assert.match(html, /<th scope="col" class="nmp-num">Emails<\/th>/);
  assert.match(html, /<td data-label="Organisation">A&amp;B<\/td><td class="nmp-num" data-label="Emails">3<\/td>/);
  assert.equal(renderTable({rows: [], empty: 'No emails yet.'}), '<p class="nmp-muted">No emails yet.</p>');
});

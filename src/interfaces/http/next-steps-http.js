// "Next steps" page (what to click next, across applications) and a JSON view of the same. Read-only.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const HEADINGS = {red: 'Act now', amber: 'Next step ready', green: 'Waiting or closed'};

// filter: null when career-portal applications are off; otherwise 'all' or 'apply-online' (kept in the address as ?show=).
export function renderNextStepsPage(summary, {filter = null, confirmations = false} = {}) {
  const only = filter === 'apply-online', shown = only ? summary.steps.filter(s => s.applyOnline) : summary.steps;
  const tab = (href, label, on) => `<a class="nmp-button" href="${href}"${on ? ' aria-current="page"' : ''}>${label}</a>`;
  const filters = filter ? `<nav aria-label="Show" data-next-filter>${tab('/next-steps', `All (${summary.steps.length})`, !only)} ${tab('/next-steps?show=apply-online', `Apply online (${summary.applyOnline || 0})`, only)}</nav>` : '';
  const also = s => s.applyOnline && s.action !== 'Apply online' ? ` Also: <a style="margin-left:0" href="/applications/${esc(encodeURIComponent(s.reviewId))}#portal-application">apply online</a>.` : '';
  const groups = ['red', 'amber', 'green'].map(level => {
    const items = shown.filter(s => s.level === level);
    if (!items.length) return '';
    return `<section class="nmp-card" data-next-group="${level}"><h2>${HEADINGS[level]} (${items.length})</h2><ul class="nmp-next-list">${items.map(s =>
      `<li data-next-level="${level}" data-review-id="${esc(s.reviewId)}"><span class="nmp-shell__dot" aria-hidden="true"></span><span class="nmp-next-name">${esc(s.name)}</span><span>${esc(s.action)}</span><a href="${esc(s.href)}">Go</a><span class="nmp-next-why">${esc(s.why)}${also(s)}</span></li>`).join('')}</ul></section>`;
  }).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Next steps</title>
</head>
<body class="nmp-page"><main class="nmp-main"><header class="nmp-page-header"><div class="nmp-page-header__text"><h1>Next steps</h1><p class="nmp-page-header__lead">What to click next, worked out from your saved applications, the outreach queue, sent emails, recruiter replies and outcomes. Red: act now. Amber: a next step is ready. Green: nothing to do. Applications quiet for over 60 days are left out.</p></div></header>
<p class="nmp-muted"><span data-notify-status></span> <button type="button" class="nmp-button" data-notify-toggle hidden>Turn on desktop notifications</button></p>
${filters}${only && confirmations ? '\n<p><a class="nmp-button" href="/portal-confirmations" data-portal-confirmations>Check Gmail for confirmations</a></p>' : ''}
${groups || `<p class="nmp-status nmp-status--info" data-next-empty>${only ? 'No online applications are waiting. An application appears here once its route is Career portal and you have emailed someone.' : 'Nothing to show yet: save an application to start.'}</p>`}</main></body></html>`;
}

export function createNextStepsHandler({service, applyOnline = () => false, confirmations = () => false, sendHtml, sendJson}) {
  return async (req, res, url) => {
    if ((req.method || 'GET') !== 'GET' || !['/next-steps', '/api/next-steps'].includes(url.pathname)) return false;
    const summary = service ? service.all() : {level: 'green', red: 0, amber: 0, green: 0, steps: [], label: 'All clear'};
    if (url.pathname === '/api/next-steps') sendJson(res, 200, {ok: true, ...summary});
    else sendHtml(res, 200, renderNextStepsPage(summary, {filter: !applyOnline() ? null : url.searchParams.get('show') === 'apply-online' ? 'apply-online' : 'all', confirmations: confirmations()}));
    return true;
  };
}

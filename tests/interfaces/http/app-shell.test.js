import test from 'node:test';import assert from 'node:assert/strict';import {once} from 'node:events';
import {injectShell,allowShellStyles,renderShell,shellEnvironment,NAV_GROUPS} from '../../../src/interfaces/http/app-shell.js';
import {createLocalServer} from '../../../src/interfaces/http/create-local-server.js';
const page='<!doctype html><html lang="en"><head><title>Outreach queue</title></head><body class="x"><main>Hi</main></body></html>';
test('evidence navigation follows the running environment toggle',()=>{
 assert.match(renderShell('/',{NMP_ENV:'development'}),/href="\/evidence-library"/);
 assert.doesNotMatch(renderShell('/',{NMP_ENV:'development',ENABLE_EVIDENCE_LIBRARY:'false'}),/href="\/evidence-library"/);
 assert.doesNotMatch(renderShell('/',{NMP_ENV:'production'}),/href="\/evidence-library"/);
 assert.match(renderShell('/',{NMP_ENV:'production',ENABLE_EVIDENCE_LIBRARY:'true'}),/href="\/evidence-library"/);
});
test('every main page is in the navigation once',()=>{const hrefs=NAV_GROUPS.flatMap(g=>g.items.map(i=>i.href));assert.equal(new Set(hrefs).size,hrefs.length);for(const h of ['/','/applications','/outreach-queue','/outreach-scheduling','/evidence-library','/cover-letter-library','/cv-library','/dashboard','/maintenance','/settings/features'])assert.ok(hrefs.includes(h),h);});
test('injects shell, stylesheet and environment marker once',()=>{const out=injectShell(page,'/outreach-queue',{NMP_ENV:'development',PORT:'3000'});assert.match(out,/<html data-nmp-env="development" lang="en">/);assert.match(out,/<link rel="stylesheet" href="\/app-shell.css"><\/head>/);assert.match(out,/<body class="x" data-nmp-env="development"><a class="nmp-skip" href="#nmp-main">Skip to content<\/a><header class="nmp-shell"/);assert.match(out,/href="\/outreach-queue" title="Outreach queue" aria-current="page"/);assert.match(out,/<title>Outreach queue<\/title>/);assert.equal(injectShell(out,'/outreach-queue',{}),out);});
test('production is labelled in the tab title and badge and links to development',()=>{const out=injectShell(page,'/dashboard',{NMP_ENV:'production',PORT:'3100'});assert.match(out,/<title>PRODUCTION · Outreach queue<\/title>/);assert.match(out,/data-nmp-env="production"/);assert.match(out,/>Production<\/strong>/);assert.match(out,/href="http:\/\/127.0.0.1:3000\/dashboard"/);});
test('verification has no environment switch link and unknown values fall back to development',()=>{assert.doesNotMatch(renderShell('/',{NMP_ENV:'verification',PORT:'3200'}),/nmp-shell__switch/);assert.equal(shellEnvironment({NMP_ENV:'weird'}).id,'development');});
test('fragments without head/body are untouched',()=>{assert.equal(injectShell('<tr><td>x</td></tr>','/',{}),'<tr><td>x</td></tr>');});
test('CSP gains self styles only where needed',()=>{assert.equal(allowShellStyles("default-src 'none'; style-src 'unsafe-inline'"),"default-src 'none'; style-src 'unsafe-inline' 'self'");assert.equal(allowShellStyles("default-src 'self'"),"default-src 'self'");assert.equal(allowShellStyles("default-src 'none'; script-src 'self'"),"default-src 'none'; script-src 'self'; style-src 'self'");assert.equal(allowShellStyles("style-src 'self' 'unsafe-inline'"),"style-src 'self' 'unsafe-inline'");});
test('server adds the shell to HTML pages, serves the CSS and leaves JSON alone',async t=>{const server=createLocalServer();server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});const url='http://127.0.0.1:'+server.address().port;
 for(const p of ['/maintenance','/settings/features','/outreach-queue','/dashboard']){const r=await fetch(url+p);const html=await r.text();assert.equal(r.status,200,p);assert.equal((html.match(/data-nmp-shell=/g)||[]).length,1,p);assert.match(r.headers.get('content-security-policy')||"style-src 'self'",/style-src[^;]*'self'|default-src 'self'/,p);const len=r.headers.get('content-length');if(len)assert.equal(Number(len),Buffer.byteLength(html),p);}
 const css=await fetch(url+'/app-shell.css');assert.equal(css.status,200);assert.match(css.headers.get('content-type'),/text\/css/);assert.match(await css.text(),/data-nmp-env=production/);
 const json=await fetch(url+'/healthz');assert.equal((await json.json()).ok,true);});
test('Sending is in the Outreach menu only when the background send queue is on',()=>{
 assert.doesNotMatch(renderShell('/',{NMP_ENV:'production'}),/href="\/sending"/);
 assert.doesNotMatch(renderShell('/',{NMP_ENV:'production',ENABLE_BACKGROUND_SEND_QUEUE:'false'}),/href="\/sending"/);
 const on=renderShell('/sending',{NMP_ENV:'production',ENABLE_BACKGROUND_SEND_QUEUE:'true'});
 assert.match(on,/href="\/sending"[^>]*aria-current="page"/);
 assert.ok(NAV_GROUPS.find(g=>g.label==='Outreach').items.some(i=>i.href==='/sending'));
});
test('Portal confirmations is in the Outreach menu only when its toggle is on',()=>{
 assert.doesNotMatch(renderShell('/',{NMP_ENV:'production'}),/href="\/portal-confirmations"/);
 const on=renderShell('/portal-confirmations',{NMP_ENV:'production',ENABLE_PORTAL_CONFIRMATIONS:'true'});
 assert.match(on,/href="\/portal-confirmations" title="Portal confirmations" aria-current="page"/);
 assert.ok(NAV_GROUPS.find(g=>g.label==='Outreach').items.some(i=>i.href==='/portal-confirmations'));
});

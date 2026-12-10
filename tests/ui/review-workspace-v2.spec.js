import {test as base,expect} from '@playwright/test';import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';import {createDurableReviewStore,createMemoryReviewRepository} from '../../src/application/durable-review-store.js';import {POLISHING_MODELS,DEFAULT_POLISHING_MODEL} from '../../src/application/polishing-model-catalog.js';import {newApplicationPolishingModel} from '../../src/application/new-review-defaults.js';
const subject='Application for Delivery Manager | A sufficiently long subject that should retain all its content';
const test=base.extend({workspaceApp:async({},use)=>{
 const store=createDurableReviewStore(createMemoryReviewRepository()),cv={role_code:'PM',role_name:'Project Manager',local_path:'PM/fixture.pdf'},body='Dear Hiring Manager,\n\nI led delivery.\n\nWarm regards,\nTest Candidate';let paidCalls=0,toneCalls=0;
 const prepared={jobDescription:{role:'Delivery Manager',location:['London']},coverLetter:{subject,plainText:body},recommendation:{bestCv:cv,alternativeCv:null,ats:{score:75}},rankedCvs:[{cv,ats:{score:75,matchedKeywords:['delivery'],missingKeywords:[]}}]};
 const contact={id:'fixture-contact',firstName:'Alex',lastName:'Example',fullName:'Alex Example',role:'Recruiter',linkedinUrl:'https://www.linkedin.com/in/synthetic-person/',selectedEmail:'alex@business.test',emailCandidates:['alex@business.test'],emailSource:'inferred'};
 const contacts={async listAll(){return [{...contact,lastImportedAt:Date.now(),linkedApplicationReviewIds:['new-review']}];},async listByReview(){return [contact];}};
 const repository={list:()=>[],listDraftOperations:()=>[],listSendAttempts:()=>[],listSentEmails:()=>[0,1].map(i=>({id:'send-'+i,fullName:'Alex Example',email:'alex@business.test',subject:subject+' #'+i,action:'send_again',sentAt:'2026-10-17T12:00:00Z',messageId:'fixture-message-'+i,linkedinUrl:contact.linkedinUrl}))};
 const server=createLocalServer({applicationReviewStore:store,recruiterContactStore:contacts,outreachRepository:repository,prepareApplication:async()=>prepared,cvEvidenceLoader:async()=>({selectedCvText:'I led delivery.',jobDescriptionText:'Lead delivery.'}),coverLetterRefinementPort:{async refine(){paidCalls++;return {proposedDraft:'I led delivery.',warnings:[]};}},toneTiebreakReader:{available:true,model:'fixture',async choose(){toneCalls++;return {tone:'professional',evidence:[{quote:'Lead delivery',why:'The advert is short and plain.'}],rationale:'Little to go on.',model:'fixture'};}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');const url='http://127.0.0.1:'+server.address().port;
 const legacy={formData:{jobTitle:'Delivery Manager',organisationName:'Example',jobDescriptionText:'Lead delivery.',jobAdvertLink:'https://business.test/job',advertiserRelationship:'unknown'},prepared,currentDraftPlainText:body,currentDraftSubject:subject,selectedCvRoleCode:'PM',polishingModel:DEFAULT_POLISHING_MODEL,letterTone:'concise',createdAt:Date.now()};store.set('legacy',legacy);
 try{await use({url,store,get paidCalls(){return paidCalls;},get toneCalls(){return toneCalls;},async create(){const r=await fetch(url+'/applications',{method:'POST',body:new URLSearchParams({jobTitle:'Delivery Manager',organisationName:'Example',jobDescriptionText:'Lead delivery.',jobAdvertLink:'https://business.test/job',advertiserRelationship:'unknown'})});if(r.status!==200)throw new Error('Fixture preparation failed '+r.status);const html=await r.text(),id=html.match(/name="reviewId"\s+value="([^"]+)"/)?.[1];if(!id)throw new Error('Fixture review ID missing');return id;}});}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}});
test('new applications default to catalogue Luna and expose single model/tone cards without paid calls',async({page,workspaceApp})=>{
 const id=await workspaceApp.create(),luna=newApplicationPolishingModel(POLISHING_MODELS);expect(workspaceApp.store.get(id).polishingModel).toBe(luna);await page.goto(workspaceApp.url+'/applications/'+id);
 const models=page.locator('[data-choice-kind="model"]');await expect(models).toBeVisible();await expect(models.locator('input:checked')).toHaveCount(1);await expect(models.locator('input:checked')).toHaveValue(luna);
 const other=POLISHING_MODELS.find(x=>x.id!==luna);await models.locator('input[value="'+other.id+'"]').check();await expect(page.locator('select[name="polishingModel"]')).toHaveValue(other.id);await expect(models.locator('input:checked')).toHaveCount(1);
 const tones=page.locator('[data-choice-kind="tone"]');await expect(tones).toBeVisible();await tones.locator('input[value="warm"]').check();await expect(page.locator('select[name="letterTone"]')).toHaveValue('warm');await expect(tones.locator('input:checked')).toHaveCount(1);expect(workspaceApp.paidCalls).toBe(0);
});
test('legacy saved model and tone selections are retained',async({page,workspaceApp})=>{await page.goto(workspaceApp.url+'/applications/legacy');await expect(page.locator('[data-choice-kind="model"] input:checked')).toHaveValue(DEFAULT_POLISHING_MODEL);await expect(page.locator('[data-choice-kind="tone"] input:checked')).toHaveValue('concise');expect(workspaceApp.store.get('legacy').polishingModel).toBe(DEFAULT_POLISHING_MODEL);expect(workspaceApp.paidCalls).toBe(0);});
test('vacancy/domain layout, section rail, adjacent Save/Delete and contact toolbars are visible',async({page,workspaceApp})=>{
 await page.setViewportSize({width:1440,height:1000});const id=await workspaceApp.create();await page.goto(workspaceApp.url+'/applications/'+id);await expect(page.getByRole('navigation',{name:'Application sections'})).toBeVisible();await expect(page.getByRole('link',{name:'Vacancy details',exact:true})).toHaveAttribute('href',/#/);
 const row=page.locator('.workspace-vacancy-row');await expect(row).toBeVisible();const a=await row.locator('.panel--vacancy').boundingBox(),b=await row.locator('#email-domain-resolution').boundingBox();expect(Math.abs(a.y-b.y)).toBeLessThan(8);expect(b.x).toBeGreaterThan(a.x);
 const bar=page.locator('.application-save-bar');await expect(bar.getByRole('button',{name:'Save application',exact:true})).toBeVisible();await expect(bar.getByRole('button',{name:'Delete application',exact:true})).toBeVisible();expect(await bar.evaluate(e=>{const save=[...e.querySelectorAll('button')].find(b=>b.textContent==='Save application');return save.nextElementSibling?.hasAttribute('data-delete-saved-review');})).toBe(true);
 await expect(page.locator('.workspace-rating-line')).toBeVisible();await expect(page.locator('.workspace-available-toolbar')).toBeVisible();
 expect(await page.locator('.available-imported-contacts-body').evaluate(e=>{const table=e.closest('table'),toolbar=e.closest('form').querySelector('.workspace-available-toolbar');return Boolean(toolbar.compareDocumentPosition(table)&Node.DOCUMENT_POSITION_FOLLOWING);})).toBe(true);
 expect(await page.locator('.linked-imported-contacts-body').evaluate(e=>{const table=e.closest('table'),toolbar=e.closest('section').querySelector('.workspace-contact-toolbar');return Boolean(toolbar.compareDocumentPosition(table)&Node.DOCUMENT_POSITION_FOLLOWING);})).toBe(true);
});
test('vacancy fields form a tidy responsive grid with truncated long links and no horizontal scrolling',async({page,workspaceApp})=>{
 const longUrl='https://www.linkedin.com/jobs/view/1234567890/?trackingId=abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnop&refId=zyxwvutsrqponmlkjihgfedcba';
 const r=await fetch(workspaceApp.url+'/applications',{method:'POST',body:new URLSearchParams({jobTitle:'Delivery Manager',organisationName:'Example',jobDescriptionText:'Lead delivery.',jobAdvertLink:longUrl,stakeholderSource:longUrl,advertiserRelationship:'unknown'})});expect(r.status).toBe(200);const id=(await r.text()).match(/name="reviewId"\s+value="([^"]+)"/)?.[1];expect(id).toBeTruthy();
 for(const width of [1440,380]){await page.setViewportSize({width,height:900});await page.goto(workspaceApp.url+'/applications/'+id);
  const grid=page.locator('.panel--vacancy .workspace-vacancy-fields');await expect(grid).toBeVisible();expect(await grid.evaluate(e=>getComputedStyle(e).display)).toBe('grid');
  const link=grid.locator('a[href^="https://www.linkedin.com/jobs/view/"]').first();await expect(link).toHaveAttribute('title',longUrl);expect(await link.evaluate(e=>getComputedStyle(e).textOverflow)).toBe('ellipsis');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
  expect(await page.locator('.panel--vacancy').evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);}
 expect(workspaceApp.paidCalls).toBe(0);
});
test('history retains full subjects and distinct send events, wrapping the subject in its own column so the other columns keep their width',async({page,workspaceApp})=>{await page.goto(workspaceApp.url+'/outreach-queue');const cells=page.locator('.sent-history-table .history-subject');await expect(cells).toHaveCount(2);await expect(cells.first()).toHaveText(subject+' #0');await expect(cells.first()).toHaveAttribute('title',subject+' #0');expect(await cells.first().evaluate(e=>getComputedStyle(e).whiteSpace)).toBe('normal');const widths=await page.locator('.sent-history-table tbody tr').first().locator('td').evaluateAll(tds=>tds.map(td=>td.getBoundingClientRect().width));expect(widths[0]).toBeGreaterThan(200);expect(widths[2]).toBeGreaterThan(110);expect(widths[3]).toBeGreaterThan(90);});

test('late imported-advert content gains a grid and section link without losing its description',async({page,workspaceApp})=>{const id=await workspaceApp.create();await page.goto(workspaceApp.url+'/applications/'+id);await page.evaluate(()=>{const section=document.createElement('section');section.className='review-section';const heading=document.createElement('h2');heading.textContent='Imported LinkedIn advert';const preview=document.createElement('div');for(const text of ['Job: Synthetic role','Advertised by: Synthetic advertiser']){const p=document.createElement('p');p.textContent=text;preview.appendChild(p);}const details=document.createElement('details'),summary=document.createElement('summary'),text=document.createElement('pre');summary.textContent='Description preview';text.textContent='Full synthetic description retained verbatim.';details.append(summary,text);preview.appendChild(details);section.append(heading,preview);document.querySelector('main').appendChild(section);});await expect(page.locator('.workspace-imported-grid')).toBeVisible();await expect(page.getByRole('navigation',{name:'Application sections'}).getByRole('link',{name:'Imported advert',exact:true})).toBeVisible();await page.locator('.workspace-imported-grid summary').click();await expect(page.locator('.workspace-imported-grid pre')).toHaveText('Full synthetic description retained verbatim.');expect(workspaceApp.paidCalls).toBe(0);});

test('length choices and live counters preserve saved text without paid calls',async({page,workspaceApp})=>{await page.goto(workspaceApp.url+'/applications/legacy');const before=workspaceApp.store.get('legacy').currentDraftPlainText,modes=page.locator('[data-choice-kind="length"]');await expect(modes).toBeVisible();await expect(modes.locator('input[value="standard"]')).toBeChecked();await expect(page.locator('[data-letter-quality-for="cover-letter-draft"]')).toContainText('Page fit not checked');await modes.locator('input[value="extended"]').check();await expect(modes.locator('input:checked')).toHaveCount(1);expect(workspaceApp.store.get('legacy').currentDraftPlainText).toBe(before);expect(workspaceApp.paidCalls).toBe(0);});
test('retained length-rejected proposal is reassessed locally, not accepted or regenerated',async({page,workspaceApp})=>{const r=workspaceApp.store.get('legacy'),candidate=Array.from({length:450},()=> 'delivery').join(' ');workspaceApp.store.set('legacy',{...r,rejectedRefinementProposal:{proposedDraft:candidate,lengthCheckFailed:true,letterLengthMode:'standard',warnings:['Above standard limit.']}});await page.goto(workspaceApp.url+'/applications/legacy');await page.locator('[data-rejected-quality-proposal] summary').click();await page.getByRole('button',{name:'Review retained proposal in Extended mode — no AI call'}).click();await expect(page.locator('#proposed-cover-letter')).toHaveText(candidate);await expect(page.locator('[data-letter-quality-for="proposed-cover-letter"]')).toContainText('Extended strategic target 450–500');expect(workspaceApp.store.get('legacy').currentDraftPlainText).toBe(r.currentDraftPlainText);expect(workspaceApp.paidCalls).toBe(0);});
test('export pack offers a CV format choice and summarises the pack',async({page,workspaceApp})=>{await page.goto(workspaceApp.url+'/applications/legacy');const choice=page.getByRole('combobox',{name:'CV to include in export'});await expect(choice).toHaveValue('none');const summary=page.locator('[data-export-summary]');await expect(summary).toContainText('career-portal cover letter');await expect(summary).toContainText('and no CV.');await choice.selectOption('both');await expect(summary).toContainText('CV PM as PDF and DOCX');await choice.selectOption('docx');await expect(summary).toContainText('CV PM as DOCX');});
test('email background is a radio group with swatches that previews and saves without changing the letter',async({page,workspaceApp})=>{await page.goto(workspaceApp.url+'/applications/legacy');const group=page.getByRole('radiogroup',{name:'Email background'});await expect(group.getByRole('radio')).toHaveCount(6);await expect(group.getByRole('radio',{name:'Sky blue'})).toBeChecked();await expect(page.locator('.email-palette-swatch')).toHaveCount(6);const before=workspaceApp.store.get('legacy').currentDraftPlainText;await group.getByRole('radio',{name:'Mint green'}).check();await expect(page.locator('#cover-letter-draft')).toHaveCSS('background-color','rgb(241, 250, 244)');await expect(page.locator('.email-palette-controls [role=status]')).toContainText('Unsaved background preview');await group.getByRole('radio',{name:'Mint green'}).press('ArrowRight');await expect(group.getByRole('radio',{name:'Lavender'})).toBeChecked();await page.getByRole('button',{name:'Save email background'}).click();await expect(page.locator('.email-palette-controls [role=status]')).toContainText('Background saved');await page.reload();await expect(page.getByRole('radiogroup',{name:'Email background'}).getByRole('radio',{name:'Lavender'})).toBeChecked();await expect(page.getByRole('radiogroup',{name:'Email background'}).getByRole('radio',{checked:true})).toHaveCount(1);expect(workspaceApp.store.get('legacy').currentDraftPlainText).toBe(before);expect(workspaceApp.paidCalls).toBe(0);});
test('custom letter length selects itself, snaps to 25-word steps and reaches the cost estimate without a paid call',async({page,workspaceApp})=>{await page.goto(workspaceApp.url+'/applications/legacy');const words=page.getByRole('spinbutton',{name:'Custom letter length in words'});await expect(page.locator('input[name=letterLengthMode]')).toHaveCount(3);await words.fill('283');await words.press('Tab');await expect(words).toHaveValue('275');const custom=page.locator('input[data-custom-length]');await expect(custom).toBeChecked();await expect(custom).toHaveValue('custom-275');await expect(page.locator('[data-custom-length-range]')).toHaveText('235–275');const estimate=await page.evaluate(async()=>{const fd=new FormData(document.querySelector('input[data-custom-length]').form);const r=await fetch('/cover-letter-refinement/estimate',{method:'POST',body:new URLSearchParams(fd)});return {status:r.status,body:await r.json()};});expect(estimate.status).toBe(200);expect(estimate.body.letterLengthMode).toBe('custom-275');expect(estimate.body.fullLetterMaximumWords).toBe(275);expect(workspaceApp.paidCalls).toBe(0);});
test('action bar groups export, unsent messages and email background into labelled rows',async({page,workspaceApp})=>{await page.goto(workspaceApp.url+'/applications/legacy');const bar=page.locator('.application-save-bar');const exportGroup=bar.getByRole('group',{name:'Export pack'});await expect(exportGroup.getByRole('button',{name:'Export pack'})).toBeVisible();await expect(exportGroup.getByRole('combobox',{name:'CV to include in export'})).toBeVisible();const unsent=bar.getByRole('group',{name:'Unsent messages'});await expect(unsent.getByRole('button',{name:'Apply latest letter to unsent messages'})).toBeVisible();await expect(unsent.getByText('Include edited subject')).toBeVisible();const top=async l=>(await l.boundingBox()).y;expect(await top(exportGroup)).toBeLessThan(await top(unsent));expect(await top(unsent)).toBeLessThan(await top(bar.getByRole('radiogroup',{name:'Email background'})));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);});
test('section rail links land on each section\'s main control, not just its heading',async({page,workspaceApp})=>{
 await page.setViewportSize({width:1440,height:900});const id=await workspaceApp.create();await page.goto(workspaceApp.url+'/applications/'+id);
 const rail=page.getByRole('navigation',{name:'Application sections'});
 const focused=()=>page.evaluate(()=>{const e=document.activeElement;return (e?.textContent||e?.id||e?.tagName||'').trim();});
 await rail.getByRole('link',{name:'Polishing',exact:true}).click();
 await expect.poll(focused).toBe('Polish cover letter');
 await expect(page.getByRole('button',{name:'Polish cover letter'})).toBeInViewport();
 await expect(page.getByRole('button',{name:'Polish cover letter'})).toHaveClass(/workspace-focus-flash/);
 await rail.getByRole('link',{name:'Research',exact:true}).click();
 await expect.poll(focused).toBe('Research organisation');
 await rail.getByRole('link',{name:'Email domain',exact:true}).click();
 await expect.poll(focused).toBe('Find email domain');
 await rail.getByRole('link',{name:'Current letter',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>document.activeElement?.id)).toBe('cover-letter-draft');
 expect(new URL(page.url()).hash).toMatch(/^#/);
});
test('rail sub-sections show under the current section and land on their own controls',async({page,workspaceApp})=>{
 await page.setViewportSize({width:1440,height:900});const id=await workspaceApp.create();await page.goto(workspaceApp.url+'/applications/'+id);
 const rail=page.getByRole('navigation',{name:'Application sections'});
 await rail.getByRole('link',{name:'Polishing',exact:true}).click();
 await expect(page.locator('.workspace-subsections[data-parent="polishing"]')).toHaveAttribute('data-current','true');
 await rail.hover();
 const tone=rail.getByRole('link',{name:'Polishing: Tone',exact:true});
 await expect(tone).toBeVisible();
 await expect(rail.getByRole('link',{name:'Polishing: Model',exact:true})).toBeVisible();
 await expect(page.locator('.workspace-subsections[data-parent="letter"]')).toBeHidden();
 await tone.click();
 await expect.poll(()=>page.evaluate(()=>Boolean(document.activeElement?.closest('[data-choice-kind="tone"]')))).toBe(true);
 await rail.getByRole('link',{name:'Current letter',exact:true}).click();
 await rail.hover();
 await rail.getByRole('link',{name:'Current letter: Subject',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>document.activeElement?.id)).toBe('current-cover-letter-subject');
});
test('rail links for Application questions and Outcome open and focus those sections',async({page,workspaceApp})=>{
 await page.setViewportSize({width:1440,height:900});const id=await workspaceApp.create();await page.goto(workspaceApp.url+'/applications/'+id);
 const rail=page.getByRole('navigation',{name:'Application sections'});
 await expect(rail.getByRole('link',{name:'Application questions',exact:true})).toHaveCount(1);
 await rail.getByRole('link',{name:'Application questions',exact:true}).click();
 await expect(page.locator('#application-questions details.questions-panel')).toHaveAttribute('open','');
 await expect.poll(()=>page.evaluate(()=>document.activeElement?.id)).toBe('question-text');
 await rail.getByRole('link',{name:'Outcome',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>document.activeElement?.id)).toBe('outcome-choice');
});
test('the widened rail fits the window without its own scrollbar; sub-sections are compact chips',async({page,workspaceApp})=>{
 await page.setViewportSize({width:1440,height:900});const id=await workspaceApp.create();await page.goto(workspaceApp.url+'/applications/'+id);
 const rail=page.getByRole('navigation',{name:'Application sections'});
 await rail.getByRole('link',{name:'Polishing',exact:true}).click();
 await rail.hover();
 await expect(rail.getByRole('link',{name:'Polishing: Tone',exact:true})).toBeVisible();
 await expect(rail.getByRole('link',{name:'Reply assistant',exact:true})).toHaveCount(1);
 expect(await rail.evaluate(n=>n.scrollHeight<=n.clientHeight+1)).toBe(true);
 const rows=await page.locator('.workspace-subsections[data-parent="polishing"] a').evaluateAll(as=>new Set(as.map(a=>Math.round(a.getBoundingClientRect().top))).size);
 const count=await page.locator('.workspace-subsections[data-parent="polishing"] a').count();
 expect(rows).toBeLessThan(count);
 await page.screenshot({path:'test-results/rail-expanded.png',clip:{x:0,y:0,width:520,height:900}});
});
test('sections and their rail groups share a colour by group',async({page,workspaceApp})=>{
 await page.setViewportSize({width:1440,height:900});const id=await workspaceApp.create();await page.goto(workspaceApp.url+'/applications/'+id);
 await expect(page.locator('.panel--vacancy')).toHaveAttribute('data-section-group','role');
 await expect(page.locator('.refinement-panel')).toHaveAttribute('data-section-group','letter');
 const rail=page.getByRole('navigation',{name:'Application sections'});
 await expect(rail.getByRole('link',{name:'Polishing',exact:true})).toHaveAttribute('data-group','letter');
 const edge=await page.locator('.refinement-panel').evaluate(e=>getComputedStyle(e).boxShadow);
 expect(edge).toContain('rgb(217, 119, 6)');
 await rail.hover();
 await expect(rail.locator('.workspace-section-group[data-group="outreach"]')).toHaveCSS('color','rgb(5, 150, 105)');
 await page.screenshot({path:'test-results/section-colours.png',clip:{x:0,y:80,width:1100,height:700}});
});

test('Outreach rail items show their contact counts in brackets and follow the page', async ({page, workspaceApp}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  const id = await workspaceApp.create();
  await page.goto(workspaceApp.url + '/applications/' + id);
  await page.waitForLoadState('networkidle'); // the page redraws the organisation table once its contacts load
  const rail = page.getByRole('navigation', {name: 'Application sections'});
  const organisation = rail.locator('a[data-section-key="organisation"]');
  await expect(organisation).toHaveAttribute('aria-label', /^Organisation contacts \(\d+\)$/);
  const before = Number((await organisation.getAttribute('aria-label')).match(/\((\d+)\)/)[1]);
  await page.evaluate(() => { const body = document.querySelector('.organisation-contact-summary-body'); const tr = body.insertRow(); tr.dataset.contactId = 'rail-count-test'; tr.insertCell().textContent = 'Synthetic person'; });
  await expect(organisation).toHaveAttribute('aria-label', `Organisation contacts (${before + 1})`);
  await expect(organisation).toContainText(`Organisation contacts (${before + 1})`);
});
test('the tone advisor suggests a tone with its reasons, follows your tone choice, and never changes it',async({page,workspaceApp})=>{
 await page.setViewportSize({width:1440,height:900});const id=await workspaceApp.create();await page.goto(workspaceApp.url+'/applications/'+id);
 const advice=page.locator('[data-tone-advice]');
 await expect(advice).toContainText('Suggested tone:');
 const tone=page.locator('select[name="letterTone"]');
 const before=await tone.inputValue();
 const suggested=await advice.getAttribute('data-tone-advice-primary');
 expect(before).toBe('professional');
 await page.locator('[data-choice-kind="tone"]').getByText('Warm and conversational').click();
 await expect(tone).toHaveValue('warm');
 await expect(advice.locator('[data-tone-advice-choice]')).toHaveText(suggested==='warm'?'Your Letter tone matches the suggestion.':'Your Letter tone is Warm and conversational. The suggestion is advice only: it does not change your choice.');
 await advice.getByText('Why this tone').click();
 await expect(advice).toContainText('no provider call and no cost');
});
test('a close tone call offers one AI tie-break click that shows its checked answer and leaves the tone alone',async({page,workspaceApp})=>{
 await page.setViewportSize({width:1440,height:900});const id=await workspaceApp.create();await page.goto(workspaceApp.url+'/applications/'+id);
 const ask=page.getByRole('button',{name:/Ask AI to break the tie \(up to \$0\.\d{4}\)/});
 await expect(ask).toBeVisible();
 await ask.click();
 await expect(page.locator('[data-tone-ai-result]')).toContainText('AI tie-break: Professional and evidence-led');
 await expect(page.locator('[data-tone-ai-result]')).toContainText('“Lead delivery”');
 await expect(page.locator('[data-tone-ai-status]')).toHaveText('Done. Your Letter tone is unchanged.');
 await expect(ask).toBeDisabled();
 await expect(page.locator('select[name="letterTone"]')).toHaveValue('professional');
 expect(workspaceApp.toneCalls).toBe(1);
});

import {test as base,expect} from '@playwright/test';import {once} from 'node:events';import {randomUUID} from 'node:crypto';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';import {createDurableReviewStore,createMemoryReviewRepository} from '../../src/application/durable-review-store.js';import {createJobImportService,createMemoryJobImportRepository} from '../../src/application/linkedin-job-import.js';import {DEFAULT_POLISHING_MODEL} from '../../src/application/polishing-model-catalog.js';
// Synthetic data, in-memory adapters and no network calls.
const advert={schemaVersion:1,source:'linkedin',requestId:randomUUID(),jobId:'4242',jobAdvertLink:'https://www.linkedin.com/jobs/view/4242/',jobTitle:'Synthetic Delivery Lead',jobDescriptionText:'Synthetic description for a delivery role.',advertiser:{name:'Example Advertiser',linkedinUrl:'https://www.linkedin.com/company/example/'},location:{text:'London, United Kingdom',workplaceType:'hybrid'},jobPosters:[],extraction:{readerVersion:'test',extractedAt:'2026-10-21T12:00:00.000Z',descriptionStatus:'unknown'}};
const test=base.extend({app:async({},use)=>{
 const store=createDurableReviewStore(createMemoryReviewRepository()),jobs=createJobImportService(createMemoryJobImportRepository()),stored=jobs.receive(advert),cv={role_code:'PM',role_name:'Project Manager',local_path:'PM/fixture.pdf'},body='Dear Hiring Manager,\n\nI led delivery.\n\nWarm regards,\nTest Candidate',subject='Application for Synthetic Delivery Lead';
 const prepared={jobDescription:{role:'Synthetic Delivery Lead',location:['London']},coverLetter:{subject,plainText:body},recommendation:{bestCv:cv,alternativeCv:null,ats:{score:75}},rankedCvs:[{cv,ats:{score:75,matchedKeywords:['delivery'],missingKeywords:[]}}]};
 const repository={list:()=>[],listDraftOperations:()=>[],listSendAttempts:()=>[],listSentEmails:()=>[]},contacts={async listAll(){return [];},async listByReview(){return [];}};
 const review=formData=>({formData:{jobTitle:'Synthetic Delivery Lead',organisationName:'Example',jobDescriptionText:'Lead delivery.',advertiserRelationship:'unknown',...formData},prepared,currentDraftPlainText:body,currentDraftSubject:subject,selectedCvRoleCode:'PM',polishingModel:DEFAULT_POLISHING_MODEL,letterTone:'concise',createdAt:Date.now()});
 store.set('linked',review({jobAdvertLink:advert.jobAdvertLink,jobImportId:stored.importId,jobImportRevision:stored.revision}));store.set('manual',review({jobAdvertLink:'https://business.test/job'}));
 const server=createLocalServer({applicationReviewStore:store,jobImportService:jobs,recruiterContactStore:contacts,outreachRepository:repository,prepareApplication:async()=>prepared});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{await use({url:'http://127.0.0.1:'+server.address().port,jobs});}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}});
test('Mark selected advert complete sits beside Save and Delete and marks, then undoes, the linked advert',async({page,app})=>{
 await page.goto(app.url+'/applications/linked');const bar=page.locator('.application-save-bar'),button=bar.getByRole('button',{name:'Mark selected advert complete',exact:true});
 await expect(button).toBeEnabled();await expect(bar.getByRole('button',{name:'Delete application',exact:true})).toBeVisible();
 expect(await bar.evaluate(e=>{const save=[...e.querySelectorAll('button')].find(b=>b.textContent==='Save application'),del=e.querySelector('[data-delete-saved-review]');return save.nextElementSibling===del&&del.nextElementSibling?.hasAttribute('data-advert-complete');})).toBe(true);
 const prompts=[];page.on('dialog',d=>{prompts.push(d.message());d.dismiss();});await button.click();await expect.poll(()=>prompts.length).toBe(1);expect(prompts[0]).toMatch(/^Mark "Synthetic Delivery Lead" complete\?/);expect(app.jobs.completedIds().has('4242')).toBe(false);
 page.removeAllListeners('dialog');page.on('dialog',d=>d.accept());await button.click();
 await expect(bar.locator('[role="status"]').first()).toContainText('Marked complete: Synthetic Delivery Lead.');expect(app.jobs.completedIds().has('4242')).toBe(true);
 const undo=bar.getByRole('button',{name:'Undo complete',exact:true});await expect(undo).toBeEnabled();await undo.click();
 await expect(bar.locator('[role="status"]').first()).toContainText('Complete undone: Synthetic Delivery Lead.');expect(app.jobs.completedIds().has('4242')).toBe(false);await expect(button).toBeVisible();
});
test('an application without a stored advert shows no Mark complete button',async({page,app})=>{
 await page.goto(app.url+'/applications/manual');const bar=page.locator('.application-save-bar');await expect(bar.getByRole('button',{name:'Delete application',exact:true})).toBeVisible();
 await page.waitForLoadState('networkidle');await expect(page.locator('[data-advert-complete]')).toHaveCount(0);
});

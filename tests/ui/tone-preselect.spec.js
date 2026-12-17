import {test as base,expect} from '@playwright/test';import {once} from 'node:events';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';import {createDurableReviewStore,createMemoryReviewRepository} from '../../src/application/durable-review-store.js';import {DEFAULT_POLISHING_MODEL} from '../../src/application/polishing-model-catalog.js';
// Letter tone starts on the suggested tone until the application is polished (tone-preselect.js, rendering.js).
// Synthetic data, in-memory adapters and no network calls.
const test=base.extend({app:async({},use)=>{
 const store=createDurableReviewStore(createMemoryReviewRepository()),cv={role_code:'PM',role_name:'Project Manager',local_path:'PM/fixture.pdf'},body='Dear Hiring Manager,\n\nI led delivery.\n\nWarm regards,\nTest Candidate',subject='Application for Synthetic Delivery Lead';
 const prepared={jobDescription:{role:'Synthetic Delivery Lead',location:['London']},coverLetter:{subject,plainText:body},recommendation:{bestCv:cv,alternativeCv:null,ats:{score:75}},rankedCvs:[{cv,ats:{score:75,matchedKeywords:['delivery'],missingKeywords:[]}}]};
 const repository={list:()=>[],listDraftOperations:()=>[],listSendAttempts:()=>[],listSentEmails:()=>[]},contacts={async listAll(){return [];},async listByReview(){return [];}};
 const review=extra=>({formData:{jobTitle:'Synthetic Delivery Lead',organisationName:'Example',jobDescriptionText:'Lead delivery for a friendly, supportive team. You will collaborate with stakeholders.',advertiserRelationship:'unknown',jobAdvertLink:'https://business.test/job'},prepared,currentDraftPlainText:body,currentDraftSubject:subject,selectedCvRoleCode:'PM',polishingModel:DEFAULT_POLISHING_MODEL,createdAt:Date.now(),...extra});
 store.set('fresh',review({}));store.set('polished',review({letterTone:'technical'}));
 const server=createLocalServer({applicationReviewStore:store,recruiterContactStore:contacts,outreachRepository:repository,prepareApplication:async()=>prepared});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{await use({url:'http://127.0.0.1:'+server.address().port});}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}});
test('a never-polished application starts on the suggested Letter tone, marked as the suggestion',async({page,app})=>{
 await page.goto(app.url+'/applications/fresh');const advice=page.locator('[data-tone-advice]'),select=page.locator('select[name="letterTone"]');
 const primary=await advice.getAttribute('data-tone-advice-primary');expect(primary).toBeTruthy();
 await expect(select).toHaveValue(primary);await expect(page.locator('[data-tone-advice-choice]')).toHaveText('Your Letter tone matches the suggestion.');
 const marker=page.locator('form[action="/cover-letter-refinement"] input[name="toneSetBy"][data-tone-preselected]');await expect(marker).toHaveCount(1);await expect(marker).toHaveValue('suggestion');
});
test('an application with a saved Letter tone keeps it and has no suggestion marker',async({page,app})=>{
 await page.goto(app.url+'/applications/polished');await expect(page.locator('select[name="letterTone"]')).toHaveValue('technical');
 await expect(page.locator('[data-tone-preselected]')).toHaveCount(0);
});

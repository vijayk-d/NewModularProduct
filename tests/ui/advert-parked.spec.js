import {test as base,expect} from '@playwright/test';import {once} from 'node:events';import {randomUUID} from 'node:crypto';
import {createLocalServer} from '../../src/interfaces/http/create-local-server.js';import {createDurableReviewStore,createMemoryReviewRepository} from '../../src/application/durable-review-store.js';import {createJobImportService,createMemoryJobImportRepository} from '../../src/application/linkedin-job-import.js';
// Imported adverts: Park selected advert keeps an advert for later (job-import-controls.js, /api/job-imports/park).
// Synthetic data, in-memory adapters and no network calls.
const advert=(jobId,jobTitle)=>({schemaVersion:1,source:'linkedin',requestId:randomUUID(),jobId,jobAdvertLink:'https://www.linkedin.com/jobs/view/'+jobId+'/',jobTitle,jobDescriptionText:'Synthetic description for a delivery role.',advertiser:{name:'Example Advertiser',linkedinUrl:'https://www.linkedin.com/company/example/'},location:{text:'London, United Kingdom',workplaceType:'hybrid'},jobPosters:[],extraction:{readerVersion:'test',extractedAt:'2026-10-21T12:00:00.000Z',descriptionStatus:'unknown'}});
const test=base.extend({app:async({},use)=>{
 const jobs=createJobImportService(createMemoryJobImportRepository());jobs.receive(advert('5151','Synthetic Portal Role'));jobs.receive(advert('5252','Synthetic Other Role'));
 const repository={list:()=>[],listDraftOperations:()=>[],listSendAttempts:()=>[],listSentEmails:()=>[]},contacts={async listAll(){return [];},async listByReview(){return [];}};
 const server=createLocalServer({applicationReviewStore:createDurableReviewStore(createMemoryReviewRepository()),jobImportService:jobs,recruiterContactStore:contacts,outreachRepository:repository,prepareApplication:async()=>({})});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{await use({url:'http://127.0.0.1:'+server.address().port,jobs});}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}});
test('Park selected advert keeps it under the Parked filter with a note, then Unpark brings it back',async({page,app})=>{
 const prompts=[];let answer=null;page.on('dialog',d=>{prompts.push(d.message());if(/^(Park|Unpark) /.test(d.message())&&answer===null)d.dismiss();else if(/^Park /.test(d.message()))d.accept(answer);else d.accept();});
 await page.goto(app.url+'/');const filter=page.locator('#stored-advert-status-filter'),choice=page.locator('#stored-advert-choice'),status=page.locator('.stored-advert-preview').locator('xpath=preceding-sibling::p[@role="status"][1]');
 await filter.getByLabel('New',{exact:true}).check();await expect(choice.locator('option[value="5151"]')).toHaveCount(1);
 await choice.selectOption('5151');
 const park=page.getByRole('button',{name:'Park selected advert',exact:true});await expect(park).toBeEnabled();
 await park.click();await expect.poll(()=>prompts.at(-1)).toMatch(/^Park "Synthetic Portal Role" for later\?/);expect(app.jobs.parkedIds().size).toBe(0);
 answer='Apply at https://careers.example.org/5151';await park.click();
 await expect(status).toContainText('Parked for later: Synthetic Portal Role.');expect(app.jobs.parkedIds().get('5151').note).toBe('Apply at https://careers.example.org/5151');
 await expect(choice.locator('option[value="5151"]')).toHaveCount(0);await expect(status).toContainText('Parked: 1');
 await filter.getByLabel('Parked',{exact:true}).check();await expect(choice.locator('option[value="5151"]')).toContainText('[Parked — kept for later]');await expect(choice.locator('option[value="5252"]')).toHaveCount(0);
 await choice.selectOption('5151');
 await expect(page.locator('.advert-status-badge')).toHaveText('Parked — kept for later');await expect(page.locator('.advert-status-detail')).toContainText('careers.example.org/5151');
 const unpark=page.getByRole('button',{name:'Unpark selected advert',exact:true});await expect(unpark).toBeEnabled();
 await unpark.click();await expect.poll(()=>prompts.at(-1)).toMatch(/^Unpark "Synthetic Portal Role"\?/);
 await expect(status).toContainText('Unparked: Synthetic Portal Role.');expect(app.jobs.parkedIds().size).toBe(0);await expect(choice.locator('option[value="5151"]')).toHaveCount(0);
 await filter.getByLabel('New',{exact:true}).check();await expect(choice.locator('option[value="5151"]')).toHaveCount(1);
});

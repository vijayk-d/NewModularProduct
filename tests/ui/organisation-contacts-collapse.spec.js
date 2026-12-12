import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {renderRecruiterContacts} from '../../src/interfaces/http/rendering.js';

// Synthetic contact; every request is answered locally, nothing leaves the browser.
const contact={id:'c1',firstName:'Synthetic',lastName:'Person',fullName:'Synthetic Person',selectedEmail:'synthetic@company.test',emailCandidates:['synthetic@company.test','s.person@company.test'],emailSource:'supplied'};
async function fixture(page,initial=[]){
 const state={linked:initial};
 await page.route('http://127.0.0.1:31298/**',async route=>{
  const url=new URL(route.request().url()),name=url.pathname.slice(1);
  if(name.endsWith('.js')||name.endsWith('.css')){
   const file=name==='outreach-queue.js'?'outreach-queue-browser.js':name;
   await route.fulfill({contentType:name.endsWith('.css')?'text/css':'text/javascript',body:await readFile(file.startsWith('domain/')?path.resolve('src',file):path.resolve('src/interfaces/http',file),'utf8')});return;
  }
  let body;
  if(url.pathname==='/api/recruiter-contacts/linking')body={ok:true,linked:state.linked,unlinked:[]};
  else if(url.pathname==='/api/outreach-queue')body={ok:true,items:[]};
  else if(url.pathname==='/api/outreach-queue/send-history')body={ok:true,items:[],total:0,page:1,pages:1};
  else if(url.pathname.startsWith('/api/'))body={ok:true,sendingEnabled:false,draftCreationEnabled:false,configurationReady:false,blockedReasons:[],items:[]};
  else{
   await route.fulfill({contentType:'text/html',body:`<link rel="stylesheet" href="/review-workspace.css"><main><section class="review-section">
    <table><thead></thead><tbody class="linked-imported-contacts-body"></tbody></table><div class="linked-contact-actions"></div>
    <form action="/recruiter-contacts/link"><input type="hidden" name="reviewId" value="r1"><table><thead></thead><tbody class="available-imported-contacts-body"></tbody></table><button type="submit">Link selected contacts</button></form>
    <div id="cover-letter-draft" contenteditable="true">Dear Synthetic,<br><br>I led delivery.<br><br>Warm regards,<br>Test Candidate</div><input id="current-cover-letter-subject" value="Application"><input id="email-domain-input" value="company.test">
    </section>${renderRecruiterContacts([])}</main><script type="module" src="/outreach-queue.js"></script>`});return;
  }
  await route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.goto('http://127.0.0.1:31298/');
 const details=page.locator('details.organisation-contact-details');
 await expect(page.locator('.organisation-contact-actions')).toBeAttached();
 return {state,details,summary:details.locator('summary'),count:details.locator('.organisation-contact-count'),refresh:async()=>{await Promise.all([page.waitForResponse(r=>r.url().includes('/api/recruiter-contacts/linking')),page.getByRole('button',{name:'Refresh organisation contacts'}).click()]);await page.evaluate(()=>new Promise(r=>setTimeout(r,50)));}};
}

test('empty organisation contacts stay collapsed, show (0) and open on click',async({page})=>{
 const {details,summary,count}=await fixture(page);
 await expect(page.locator('.organisation-contact-summary')).toBeVisible();
 await expect(summary).toContainText('Organisation contacts (0)');
 await expect(details).not.toHaveAttribute('open');
 await expect(page.getByRole('button',{name:'Refresh organisation contacts'})).toBeHidden();
 await summary.click();
 await expect(details).toHaveAttribute('open','');
 await expect(page.getByRole('button',{name:'Refresh organisation contacts'})).toBeVisible();
 await expect(count).toHaveText('(0)');
});

test('panel opens when a contact is linked and collapses when it is removed',async({page})=>{
 const {state,details,count,refresh}=await fixture(page);
 state.linked=[contact];
 await page.evaluate(()=>import('/review-page.js').then(m=>m.refreshImportedContacts('r1')));
 await expect(details).toHaveAttribute('open','');
 await expect(count).toHaveText('(1)');
 await expect(page.locator('.organisation-contact-summary-body tr')).toHaveCount(2);
 state.linked=[];
 await refresh();
 await expect(count).toHaveText('(0)');
 await expect(details).not.toHaveAttribute('open');
});

test('a panel the user opened is not collapsed by a refresh or by losing its contacts',async({page})=>{
 const {state,details,summary,count,refresh}=await fixture(page);
 await summary.click();
 await expect(details).toHaveAttribute('open','');
 await refresh();
 await expect(details).toHaveAttribute('open','');
 state.linked=[contact];
 await refresh();
 await expect(count).toHaveText('(1)');
 state.linked=[];
 await refresh();
 await expect(count).toHaveText('(0)');
 await expect(details).toHaveAttribute('open','');
});

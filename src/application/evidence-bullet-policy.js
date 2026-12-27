// Local, zero-cost evidence selection and post-generation checks. Warnings only; never retries.
// At most four evidence bullets: one per organisation, the most relevant organisations first.
export const MAX_EVIDENCE_BULLETS=4;
// At most two scenarios per employer, so one bullet stays short: the two that fit the advert best.
export const MAX_SCENARIOS_PER_ORGANISATION=2;
// The bullet word limit lives in the domain so the live editor check and this post-polish check agree.
import {MAX_BULLET_WORDS,bulletWordCount} from '../domain/cover-letter/letter-quality-policy.js';
export {MAX_BULLET_WORDS,bulletWordCount};
const STOP=new Set('about above after again also and any are been being both but can could does doing each from have having into its more most other our ours over same should some such than that their them then there these they this those through under very was were what when where which while who will with within would your you'.split(' '));
const AI=/\b(?:AI|ML|LLM|GenAI|machine learning|artificial intelligence|copilot|agents?)\b/i;
const METRIC=/[£$€]\s?\d|\d[\d,.]*\s?(?:%|k\b|m\b|bn\b|x\b)|\d[\d,.]*\s?(?:per cent|percent)/i;
const WEAK=/\b(?:supported|supporting|helped|helping|contributed to|involved in|focused on|focusing on)\b/i;
const stems=t=>new Set(String(t||'').toLowerCase().match(/[a-z]{4,}/g)?.filter(w=>!STOP.has(w)).map(w=>w.slice(0,6))||[]);
// Latest year in a free-text period; present/current sorts first, unknown last.
export function periodEnd(period=''){const t=String(period||'');if(/\b(?:present|current|now|to date|ongoing)\b/i.test(t))return 9999;const ys=(t.match(/\b(?:19|20)\d{2}\b/g)||[]).map(Number);return ys.length?Math.max(...ys):-1;}
// Same employer despite suffixes or a blank field: first significant word of organisation, else of the 'At X,' opening.
const ORG_SUFFIX=/^(?:THE|UK|LTD|LIMITED|PLC|GROUP|INC)$/;
export const orgKey=s=>{const raw=String(s?.organisation||'').trim()||(/^At ([^,]{1,80}),/i.exec(String(s?.approvedWording||'').trim())?.[1]||'');return raw.toUpperCase().replace(/[^A-Z0-9 ]+/g,' ').split(/\s+/).filter(w=>w&&!ORG_SUFFIX.test(w))[0]||'';};
export function selectScenariosForRole(scenarios=[],jobDescriptionText='',max=MAX_EVIDENCE_BULLETS){
 if(!Array.isArray(scenarios)||!scenarios.length)return {kept:[],dropped:[],warnings:[]};
 // Evidence with no employer cannot be placed ('At ORGANISATION, I ...'), so it is left out with a note rather than printed unplaced.
 const placeless=scenarios.filter(s=>!orgKey(s));scenarios=scenarios.filter(s=>orgKey(s));
 const placelessWarnings=placeless.length?[placeless.length+' selected scenario(s) have no employer, so they were left out: "'+placeless.map(s=>String(s.approvedWording||'').trim().slice(0,50)+'…').join('", "')+'". Add the employer to that assignment in the evidence library, or unselect it.']:[];
 if(!scenarios.length)return {kept:[],dropped:placeless,warnings:placelessWarnings};
 const jd=stems(jobDescriptionText),jdAi=AI.test(jobDescriptionText);
 const ends=[...new Set(scenarios.map(s=>periodEnd(s.period)).filter(e=>e>0))].sort((a,b)=>b-a);
 const scored=scenarios.map((s,i)=>{let score=0;const r=ends.indexOf(periodEnd(s.period));if(r===0)score+=2;else if(r===1)score+=1;for(const w of stems(s.approvedWording))if(jd.has(w))score++;if(!jdAi&&AI.test(s.approvedWording))score-=2;if(METRIC.test(s.approvedWording))score+=1;return {s,i,score};})
  .sort((a,b)=>b.score-a.score||periodEnd(b.s.period)-periodEnd(a.s.period)||a.i-b.i);
 // Order: the best match for the advert first, then newest employment first, relevance breaks ties; same organisation kept adjacent for one combined bullet.
 const firstIndex=new Map();scored.forEach((x,i)=>{const k=orgKey(x.s)||('#'+x.i);if(!firstIndex.has(k))firstIndex.set(k,{i,end:periodEnd(x.s.period)});else firstIndex.get(k).end=Math.max(firstIndex.get(k).end,periodEnd(x.s.period));});
 const g=x=>firstIndex.get(orgKey(x.s)||('#'+x.i));
 // Keep the most relevant organisations (best-scoring scenario first), at most max of them; same organisation stays one bullet.
 const keptOrgs=[];for(const x of scored){const k=orgKey(x.s);if(!keptOrgs.includes(k)&&keptOrgs.length<max)keptOrgs.push(k);}
 const perOrg=new Map(),overflow=[];const fitting=scored.filter(x=>{const k=orgKey(x.s);if(!keptOrgs.includes(k))return false;const n=perOrg.get(k)||0;if(n>=MAX_SCENARIOS_PER_ORGANISATION){overflow.push(x.s);return false;}perOrg.set(k,n+1);return true;});
 const lead=x=>orgKey(x.s)===keptOrgs[0]?1:0;
 const kept=fitting.sort((a,b)=>lead(b)-lead(a)||g(b).end-g(a).end||g(a).i-g(b).i||periodEnd(b.s.period)-periodEnd(a.s.period)).map(x=>x.s),dropped=[...placeless,...scenarios.filter(s=>!keptOrgs.includes(orgKey(s))),...overflow];
 const left=[...new Set(scenarios.filter(s=>!keptOrgs.includes(orgKey(s))).map(s=>String(s.organisation||orgKey(s)).trim()))];
 const counts=new Map();for(const s of kept){const k=orgKey(s);if(k)counts.set(k,(counts.get(k)||0)+1);}
 const crowded=[...new Set(overflow.map(s=>String(s.organisation||orgKey(s)).trim()))];
 const warnings=[...placelessWarnings,...(crowded.length?['Only the '+MAX_SCENARIOS_PER_ORGANISATION+' best-matching scenarios per employer are used, so each bullet stays short; '+overflow.length+' more left out for: '+crowded.join(', ')+'.']:[]),...(left.length?['To keep the letter to '+max+' evidence bullets, the least relevant organisation(s) for this advert were left out: '+left.join(', ')+'. Unselect others to use them instead.']:[]),...[...counts].filter(([,n])=>n>1).map(([k,n])=>k+' has '+n+' selected scenarios; they are combined into one bullet for that organisation.')];
 return {kept,dropped,warnings};
}
const percentages=t=>new Set([...String(t||'').matchAll(/(\d+(?:\.\d+)?)\s*(?:%|per cent\b|percent\b)/gi)].map(m=>m[1]+'%'));
export function evidenceBulletWarnings(draft='',scenarios=[],evidenceText=''){
 const lines=String(draft).split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 const bullets=lines.filter(l=>l.startsWith('•')),plain=lines.filter(l=>/^At [A-Z][^,]{1,80},\s*I\b/.test(l));
 const w=[];
 if(plain.length)w.push(plain.length+' evidence line(s) lack the • bullet marker.');
 const ev=[...bullets,...plain];
 const body=String(draft).split(/^\s*(?:(?:warm|kind|best)\s+)?regards\b|^\s*yours (?:sincerely|faithfully)\b/im)[0],shouting=[...new Set(body.match(/\b[A-Z][A-Z&'-]{4,}(?:\s+[A-Z][A-Z&'-]{1,})*\b/g)||[])];if(shouting.length)w.push('Written in capitals: '+shouting.join(', ')+'. Use the organisation\'s own spelling (for example Rolls-Royce, LexisNexis), and fix the employer name in the evidence library.');
 const offPattern=bullets.filter(l=>!/^•\s*At [^,]{1,80},\s*I\b/.test(l));for(const l of offPattern)w.push('The bullet "'+l.replace(/^•\s*/,'').slice(0,50)+'…" does not read "At <Organisation>, I …". Reword it so it starts with what you did.');
 const allowed=MAX_EVIDENCE_BULLETS;if(ev.length>allowed)w.push(ev.length+' evidence items; expected at most '+allowed+'.');
 const orgOf=l=>orgKey({organisation:(/^(?:•\s*)?At ([^,]{1,80}),/.exec(l)?.[1]||'')});
 for(const k of new Set(scenarios.map(orgKey).filter(Boolean)))if(!ev.some(l=>orgOf(l)===k))w.push('Selected '+k+' scenario is missing from the letter.');
 const seen=new Map();for(const l of ev){const o=orgOf(l);if(o)seen.set(o,(seen.get(o)||0)+1);}
 for(const [o,n]of seen)if(n>1)w.push(o+' appears in '+n+' evidence items; use one per organisation.');
 // The same percentage for two employers looks like a copying error. Only flagged: the owner decides which one stays.
 const shares=new Map();for(const l of ev){const o=orgOf(l);if(o)for(const p of percentages(l))shares.set(p,new Set([...(shares.get(p)||[]),o]));}
 for(const [p,orgs]of shares)if(orgs.size>1)w.push(p+' appears in the '+[...orgs].join(' and ')+' bullets and can look like a copying error. Check both, and keep the figure in one.');
 const usedElsewhere=(s,o)=>[...percentages(s.approvedWording)].some(p=>[...(shares.get(p)||[])].some(x=>x!==o));
 for(const l of ev){const o=orgOf(l)||l.slice(0,30),n=bulletWordCount(l);if(n>MAX_BULLET_WORDS)w.push((/^(?:•\s*)?At ([^,]{1,80}),/.exec(l)?.[1]||o)+' bullet is '+n+' words; keep each to about 40 (at most '+MAX_BULLET_WORDS+'). Shorten it, or keep one scenario for that employer.');if(WEAK.test(l))w.push('Weak verb in '+o+' evidence ("'+WEAK.exec(l)[0]+'"); state the owned action or outcome if the source supports it.');
  if(!METRIC.test(l)&&scenarios.some(s=>s.organisation&&orgOf(l)&&orgKey(s)===orgOf(l)&&METRIC.test(s.approvedWording)&&!usedElsewhere(s,o)))w.push(o+' evidence is activity-only although its approved scenario states a metric.');}
 const ps=/\bmy (?:[\w-]+ )?(?:public[- ]sector|government)\b|\b(?:public[- ]sector|government) (?:delivery )?(?:background|experience)\b/i;
 if(ps.test(draft)&&!/\b(?:public[- ]sector|government|council|NHS|HMRC|DWP|civil service|ministry)\b/i.test([evidenceText,...scenarios.map(s=>s.approvedWording)].join(' ')))w.push('The letter claims public-sector or government experience that the supplied evidence does not state; remove it or add evidence.');
 return w;
}
export function polishParameters({request={},draft='',quality={},selection={kept:[],dropped:[]},toneLabel=''}){
 const lines=String(draft).split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 const ev=lines.filter(l=>l.startsWith('•')||/^At [A-Z][^,]{1,80},\s*I\b/.test(l));
 const orgs=ev.map(l=>(/^(?:•\s*)?At ([^,]{1,80}),/.exec(l)?.[1]||'?').trim());
 return {
  tone:toneLabel||request.letterTone||'professional',
  lengthMode:quality.mode||request.letterLengthMode||'standard',
  words:quality.wordCount??null,
  targetWords:quality.targetMinimum!=null&&quality.maximumWords!=null?quality.targetMinimum+'–'+quality.maximumWords:'',
  characters:String(draft).length,
  narrativeParagraphs:quality.narrativeParagraphs??null,
  evidenceItems:ev.length,
  bulletedItems:ev.filter(l=>l.startsWith('•')).length,
  itemsWithMetric:ev.filter(l=>METRIC.test(l)).length,
  evidenceOrder:orgs.join(' → '),
  scenariosSelected:(selection.kept?.length||0)+(selection.dropped?.length||0),
  scenariosUsed:selection.kept?.length||0,
  jobMentionsAi:AI.test(String(request.jobDescriptionText||'')),
  model:request.polishingModel||'default',
  webSearch:request.webSearchEnabled!==false,
  writingExamples:Array.isArray(request.writingReferenceExamples)?request.writingReferenceExamples.length:0,
  researchPoints:Array.isArray(request.selectedResearchPoints)?request.selectedResearchPoints.length:0,
  explicitAchievements:request.achievementSelectionExplicit===true,
  advertiserRelationship:request.advertiserRelationship||'direct-employer'
 };
}
// Deterministic formatting only: prefix '• ' to unbulleted 'At ORG, I …' evidence lines. Wording unchanged.
export function bulletEvidenceLines(draft=''){return String(draft).split('\n').map(l=>/^At [A-Z][^,]{1,80},\s*I\b/.test(l.trim())?'• '+l.trim():l).join('\n');}

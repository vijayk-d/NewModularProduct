import test from 'node:test';import assert from 'node:assert/strict';
import {preselectLetterTone,toneDecisionAction,NOT_YOUR_CHOICE} from '../../src/domain/cover-letter/tone-preselect.js';
import {latestChoices} from '../../src/domain/cover-letter/tone-tuning.js';
import {toneDecisionFor} from '../../src/infrastructure/tone-advisor/sqlite-tone-decision-store.js';
import {renderRefinementPanel} from '../../src/interfaces/http/rendering.js';

const advice={primary:'warm',secondary:'concise',confidence:'medium',version:'v1',reasons:[{tone:'warm',points:2,text:'Friendly advert',quotes:['friendly team']}]};

test('a never-polished application starts on the suggested tone; a saved tone always wins',()=>{
 assert.deepEqual(preselectLetterTone('',advice),{tone:'warm',suggested:true});
 assert.deepEqual(preselectLetterTone(undefined,advice),{tone:'warm',suggested:true});
 assert.deepEqual(preselectLetterTone('technical',advice),{tone:'technical',suggested:false});
 assert.deepEqual(preselectLetterTone('',null),{tone:'professional',suggested:false});
});

test('the decision action says who set the tone; only a changed or saved tone is your choice',()=>{
 assert.equal(toneDecisionAction('automation','warm',advice),'polish-auto');
 assert.equal(toneDecisionAction('suggestion','warm',advice),'polish-suggested');
 assert.equal(toneDecisionAction('suggestion','technical',advice),'polish','changing the preselected tone is your choice');
 assert.equal(toneDecisionAction(null,'warm',advice),'polish');
 assert.deepEqual(NOT_YOUR_CHOICE,['polish-auto','polish-suggested']);
 const row=toneDecisionFor({reviewId:'r',advice,chosenTone:'warm',setBy:'suggestion',now:1});assert.equal(row.action,'polish-suggested');assert.equal(row.followed,true);
});

test('Tone tuning learns only from your own choices',()=>{
 const d=(id,reviewId,chosenTone,action)=>({id,reviewId,chosenTone,action,suggestedPrimary:'warm',signals:[],decidedAt:id});
 const choices=latestChoices([d(1,'a','technical','polish'),d(2,'a','warm','polish-suggested'),d(3,'b','warm','polish-suggested'),d(4,'c','warm','polish-auto'),d(5,'e','concise','polish')]);
 assert.deepEqual(choices.map(c=>[c.reviewId,c.chosen]).sort(),[['a','technical'],['e','concise']]);
});

test('the Letter tone list starts on the suggestion with a marker; a saved tone has no marker',()=>{
 const pre=renderRefinementPanel({reviewId:'r1',research:null,refinementProposal:null,letterTone:'',toneAdvice:advice});
 assert.match(pre,/<option value="warm" selected>/);assert.match(pre,/name="toneSetBy" value="suggestion" data-tone-preselected/);assert.match(pre,/Your Letter tone matches the suggestion\./);
 const saved=renderRefinementPanel({reviewId:'r1',research:null,refinementProposal:null,letterTone:'technical',toneAdvice:advice});
 assert.match(saved,/<option value="technical" selected>/);assert.doesNotMatch(saved,/data-tone-preselected/);
 const none=renderRefinementPanel({reviewId:'r1',research:null,refinementProposal:null,letterTone:'',toneAdvice:null});
 assert.match(none,/<option value="professional" selected>/);assert.doesNotMatch(none,/data-tone-preselected/);
});

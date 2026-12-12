import assert from 'node:assert/strict';
import {challengeCard,verifyChallengeRevision,CHALLENGE_POLICY,CHALLENGE_SCOPE} from './src/pick-construction-challenge.js';
function make(n,depths,label,ps=null,offset=0){
 const base=[[30,25,20,15,10],[29,25,15,11,8,7,5],[29,25,24,12,10],[32,29,18,12,9],[52,23,15,10],[60,20,12,8]];
 const probs=(ps??base.slice(0,n)).map((p,i)=>Object.fromEntries(p.map((v,j)=>[String(j+1),v])));
 const fields=probs.map((p,i)=>({race_number:offset+i+1,programs:Object.keys(p)})),legs=fields.map((f,i)=>({race_number:f.race_number,programs:f.programs.slice(0,depths[i])}));
 const H=legs.reduce((h,l,i)=>h*l.programs.reduce((s,k)=>s+probs[i][k],0)/100,1),N=depths.reduce((a,b)=>a*b,1),hit=(H*100).toFixed(1)+'%';
 return {name:'Pick '+n,start_race:offset+1,end_race:offset+n,play_status:label,hit_rate_display:hit,recommendation:'',race_fields:fields,review_probabilities:Object.fromEntries(fields.map((f,i)=>[String(f.race_number),probs[i]])),tickets:[{role:'BEST_POSSIBLE',title:'Rail & Rye Ticket',unit_cents:50,combinations:N,total_cents:N*50,legs,hit_rate_display:hit,notes:''}]};
}
for(const label of ['PLAY','CONDITIONAL','PASS'])for(const n of [3,4,5,6]){
 const s=make(n,[2,5,2,2,1,1].slice(0,n),label),r=challengeCard([s]),v=r.reports[0];
 assert(v.fixedChecked>0&&v.checked>0);assert(v.after.combinations<=v.before.combinations);assert(v.after.coverage.every(x=>x>=.4-1e-9));assert.deepEqual(r.sequences[0].review_probabilities,s.review_probabilities);
}

const s=make(4,[2,5,2,2],'CONDITIONAL'),r=challengeCard([s]);assert(r.reports[0].before.weakest>.5);assert(r.reports[0].fixedBalanced);assert(r.reports[0].fixedChecked>1);
const strong=make(3,[1,2,2],'PLAY',[[60,25,15],[45,35,20],[50,30,20]]);assert.equal(challengeCard([strong]).sequences[0].tickets[0].legs[0].programs.length,1);
const a=make(3,[2,2,2],'PASS'),b=make(4,[2,5,2,2],'CONDITIONAL');const family=challengeCard([a,b]);assert.equal(family.reports.length,2);
const parent={formula_version:'core',sequences:[s]},card={...parent,sequences:r.sequences},approval={policy:CHALLENGE_POLICY,scope:CHALLENGE_SCOPE,review:r.reports,updated_indices:JSON.stringify(s)===JSON.stringify(r.sequences[0])?[]:[0]};
assert(verifyChallengeRevision(parent,card,approval));assert.throws(()=>verifyChallengeRevision(parent,card,{...approval,review:[]}));
const tamper=structuredClone(s);tamper.tickets[0].combinations++;assert.throws(()=>challengeCard([tamper]));
console.log('CHALLENGE_REGRESSION_PASS 3/4/5/6 all labels, above-50 imbalance, single preservation, overlap, arithmetic and tamper rejection');

import {challengeOpenCard,OPEN_CHALLENGE_POLICY,OPEN_CHALLENGE_SCOPE} from './src/pick-construction-challenge.js';
for(const label of ['PLAY','CONDITIONAL','PASS'])for(const n of [5,6]){
 const p=[[25,17,16,15,14,13],...Array.from({length:n-1},()=>[30,25,20,15,10])];
 const x=make(n,[2,5,...Array(n-2).fill(2)],label,p);
 const open=challengeOpenCard([x],[0]),closed=challengeOpenCard([x],[]);
 assert.deepEqual(closed.sequences[0],x);assert.equal(closed.reports[0].decision,'PRESERVE_STARTED_OR_IMMINENT');
 const z=open.reports[0];assert(z.coverage_floor_review.required);
 if(z.decision!=='HOLD_NO_DEFENSIBLE_COMPLIANT_REFERENCE')assert(z.after.coverage.every((v,j)=>z.after.depths[j]===1||v>=.5-1e-9));
 const parent={formula_version:'core',sequences:[x]},card={...parent,sequences:open.sequences},approval={policy:OPEN_CHALLENGE_POLICY,scope:OPEN_CHALLENGE_SCOPE,open_indices:[0],review:open.reports,updated_indices:JSON.stringify(x)===JSON.stringify(open.sequences[0])?[]:[0]};
 assert(verifyChallengeRevision(parent,card,approval));
 assert.throws(()=>verifyChallengeRevision(parent,card,{...approval,review:[]}));
}
console.log('OPEN_CHALLENGE_REGRESSION_PASS all labels, closed snapshot, exact coverage, no arbitrary increase, replay tamper rejection');

import {challengeDisplayCard,DISPLAY_CHALLENGE_POLICY} from './src/pick-construction-challenge.js';
for(const n of [5,6]){const x=make(n,[2,2,...Array(n-2).fill(2)],'CONDITIONAL',[[25,17,16,15,14,13],...Array.from({length:n-1},()=>[30,25,20,15,10])]);const y=challengeDisplayCard([x]);const r=y.reports[0];assert(r.after.coverage.every((v,j)=>r.after.depths[j]===1||v>=.5-1e-9));assert.equal(y.sequences[0].play_status,'PASS');assert(verifyChallengeRevision({formula_version:'core',sequences:[x]},{formula_version:'core',sequences:y.sequences},{policy:DISPLAY_CHALLENGE_POLICY,scope:CHALLENGE_SCOPE,review:y.reports,updated_indices:[0]}));}
console.log('DISPLAY_CHALLENGE_REGRESSION_PASS');

import {verifyDisplayDelivery} from './src/pick-construction-challenge.js';
for(const n of [5,6]){const x=make(n,[2,2,...Array(n-2).fill(2)],'CONDITIONAL',[[25,17,16,15,14,13],...Array.from({length:n-1},()=>[30,25,20,15,10])]);const y=challengeDisplayCard([x]),p={formula_version:'core',sequences:[x]},q={formula_version:'core',sequences:y.sequences},a={policy:DISPLAY_CHALLENGE_POLICY,scope:CHALLENGE_SCOPE,open_indices:[0],review:y.reports,updated_indices:[0]};assert(verifyDisplayDelivery(p,q,a));const bad=structuredClone(a);bad.review[0].after.hit+=.1;assert.throws(()=>verifyDisplayDelivery(p,q,bad));assert.throws(()=>verifyDisplayDelivery(p,q,{...a,updated_indices:[]}));}
console.log('DISPLAY_DELIVERY_REGRESSION_PASS');

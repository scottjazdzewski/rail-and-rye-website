import assert from 'node:assert/strict';
import {verifyReasonablenessTrack,EVERY_TICKET_REVIEW} from './src/pick-quality-gate.js';
const p={'1':65,'2':25,'3':10};
const s={name:'Pick 3',start_race:1,end_race:3,play_status:'PASS',hit_rate_display:'38.0%',race_fields:[1,2,3].map(race_number=>({race_number,programs:['1','2','3']})),review_probabilities:{1:p,2:p,3:p},tickets:[{role:'BEST_POSSIBLE',unit_cents:100,combinations:2,total_cents:200,hit_rate_display:'38.0%',legs:[{race_number:1,programs:['1','2']},{race_number:2,programs:['1']},{race_number:3,programs:['1']}]}]};
const H=.9*.65*.65; // 38.025%
const alt=(N,h,programs)=>({combinations:N,cost_cents:N*100,hit:h,programs});
const at=alt(2,H,[['1','2'],['1'],['1']]),below=alt(1,.65**3,[['1'],['1'],['1']]);
const obj=([k,h])=>Math.log(h)-k/15;
let best;for(let a=1;a<=3;a++)for(let b=1;b<=3;b++)for(let c=1;c<=3;c++){const N=a*b*c,h=[a,b,c].reduce((v,k)=>v*[0,.65,.9,1][k],1);if(!best||obj([N,h])>obj([best.combinations,best.hit])+1e-12)best=alt(N,h,[a,b,c].map(k=>['1','2','3'].slice(0,k)))}
const impact=(program,pwin,combinations,hit_delta)=>({program,pwin,combinations,cost_cents:combinations*100,hit_delta});
const a={minimum_depths:[1,1,1],reasonableness:{version:EVERY_TICKET_REVIEW,menu:['Pick 3',1,3,100],programs:at.programs,status:'PASS',combinations:2,cost_cents:200,hit:H,weakest_coverage:.65,legs:[{race:1,depth:2,field_size:3,coverage:.9,trim:impact('2',.25,1,.25*.65*.65),add:impact('3',.1,1,.1*.65*.65),rationale:'Synthetic fixture: comparison reviewed.'},...[2,3].map(race=>({race,depth:1,field_size:3,coverage:.65,trim:null,add:impact('2',.25,2,.25*.9*.65),rationale:'Synthetic fixture: single comparison reviewed.'}))],protected_at_budget:at,protected_cheaper:below,broad_at_budget:at,broad_cheaper:below,broad_objective_best:best,flags:best.combinations<2?['LOWER_COST_EXISTING_OBJECTIVE_WITHOUT_CORE_PROTECTION']:[],decision:'RETAIN',rationale:'Synthetic test decision only, not a real betting assessment.'}};
assert.equal(verifyReasonablenessTrack([s],[], '2026-12-06').required,false);
assert.throws(()=>verifyReasonablenessTrack([s],[], '2026-12-07'),/inventory/);
assert.equal(verifyReasonablenessTrack([s],[a], '2026-12-07').sequences,1);
for(const mutate of [x=>x.reasonableness.decision='REVIEW_REQUIRED',x=>x.reasonableness.legs[0].trim.cost_cents++,x=>x.reasonableness.legs.pop(),x=>x.reasonableness.programs[0]=['1'],x=>x.reasonableness.broad_at_budget.hit=.01,x=>x.reasonableness.rationale='all rules pass']){const y=structuredClone(a);mutate(y);assert.throws(()=>verifyReasonablenessTrack([s],[y],'2026-12-07'));}
console.log('Every-ticket release evidence: PASS, missing/incomplete/stale/incorrect evidence rejected.');

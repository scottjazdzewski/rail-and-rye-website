import assert from 'node:assert/strict';
import {borderlineSingleCandidates,verifyBorderlineSingles,familyEvidence,verifyFamilyReview,FAMILY_POLICY,SINGLE_EXCEPTION_POLICY} from './src/pick-family-review.js';
const fields={1:[49.4,14.5,11.3,8,7.5,4.7,3,1.6],2:[31,25,16,12,9,7],3:[40,17,15,12,9,7],4:[35,30,13,10,7,5],5:[49.5,13.1,12.2,10.1,8.1,7]};
function seq(rr,d,status='PASS'){const t={role:'BEST_POSSIBLE',title:'Rail & Rye Ticket',unit_cents:50,legs:rr.map((r,i)=>({race_number:r,programs:fields[r].slice(0,d[i]).map((_,j)=>String(j+1))}))};const N=d.reduce((a,b)=>a*b,1),H=d.reduce((a,k,i)=>a*fields[rr[i]].slice(0,k).reduce((x,y)=>x+y,0)/100,1),hit=(100*H).toFixed(1)+'%';Object.assign(t,{combinations:N,total_cents:N*50,hit_rate_display:hit});return {name:'Pick '+rr.length,start_race:rr[0],end_race:rr.at(-1),play_status:status,review_probabilities:Object.fromEntries(rr.map(r=>[r,Object.fromEntries(fields[r].map((p,i)=>[String(i+1),p]))])),race_fields:rr.map(r=>({race_number:r,programs:fields[r].map((_,i)=>String(i+1))})),hit_rate_display:hit,tickets:[t]};}
const b=[seq([1,2,3],[1,4,3],'PLAY'),seq([1,2,3,4,5],[2,4,2,3,2]),seq([2,3,4,5],[4,2,4,1],'CONDITIONAL')];
const n=structuredClone(b);n[1]=seq([1,2,3,4,5],[2,4,2,3,1]);const c={'1/1':'M','5/1':'H'};
function review(base,chosen=null,confidence=c){return {single_review:{policy:SINGLE_EXCEPTION_POLICY,candidates:borderlineSingleCandidates(base).map(e=>({evidence:e,confidence:confidence[e.race+'/'+e.program]??'UNAVAILABLE',decision:e.race===chosen?'EXCEPTION':'RETAIN',rationale:'Reviewed the exact shorter single, probability separation, hit retention and full ticket cost.'}))}};}
const opt={requireSingleReview:true,requireConfidence:true,confidenceByRunner:c,allowNewSingleExceptions:true};
const a=borderlineSingleCandidates(b);assert.equal(a.length,2);assert.ok(a.every(x=>x.eligible));assert.equal(a[1].old_cost_cents,4800);assert.equal(a[1].new_cost_cents,2400);assert.ok(a[1].new_hit/a[1].old_hit>.78);
assert.equal(verifyBorderlineSingles(n,b,review(b,5),opt).get(1),4);
assert.throws(()=>verifyBorderlineSingles(n,b,{},opt),/review missing/);
assert.throws(()=>verifyBorderlineSingles(n,b,review(b,5),{...opt,confidenceByRunner:{...c,'5/1':'L'}}),/confidence differs/);
assert.throws(()=>verifyBorderlineSingles(n,b,review(b,5,{...c,'5/1':'L'}),{...opt,confidenceByRunner:{...c,'5/1':'L'}}),/not qualified/);
assert.throws(()=>verifyBorderlineSingles(n,b,review(b,5),{...opt,confidenceByRunner:null}),/ledger required/);
assert.throws(()=>verifyBorderlineSingles(n,b,review(b,5),{...opt,allowNewSingleExceptions:false}),/not qualified/);
const both=structuredClone(b);both[1]=seq([1,2,3,4,5],[1,4,2,3,1]);assert.throws(()=>verifyBorderlineSingles(both,b,review(b,5),opt),/illegal depth or single/);
const other=structuredClone(n);other[1]=seq([1,2,3,4,5],[2,3,2,3,1]);assert.throws(()=>verifyBorderlineSingles(other,b,review(b,5),opt),/another leg/);
const forged=review(b,5);forged.single_review.candidates[1].evidence.new_hit=.9;assert.throws(()=>verifyBorderlineSingles(n,b,forged,opt),/evidence or decision/);
const missing=review(b,5);missing.single_review.candidates.pop();assert.throws(()=>verifyBorderlineSingles(n,b,missing,opt),/candidate inventory/);
const lost=structuredClone(n);lost[2].play_status='PASS';assert.throws(()=>verifyBorderlineSingles(lost,b,review(b,5),opt),/shorter single no longer supported/);
const e=familyEvidence(n),w={...review(b,5),policy:FAMILY_POLICY,evidence:e,decisions:n.map((s,i)=>({key:e.labels[i].key,baseline_status:b[i].play_status,prior_status:null,final_status:s.play_status,rationale:'Specific cost and coverage comparison examined for the exact race family.',construction_rationale:'The near 50 percent anchor saves half the total cost while preserving all other selected horses.'})),resolutions:e.comparisons.map(x=>({index:x.index,other:x.other,resolution:x.protected&&x.protected.hit>=x.current.hit-1e-9?'COMPETING_COVERAGE':x.flexible&&x.flexible.hit>=x.current.hit-1e-9?'CORE_TRADEOFF':'COST_COVERAGE_TRADEOFF',displaced:x.displaced,rationale:'The coverage and cost tradeoff is documented for the exact compared races.'}))};
verifyFamilyReview(n,w,{baseline:b,...opt});
console.log('BORDERLINE_SINGLE_REGRESSION_PASS: near threshold, exact cost, full family, missing witness, confidence, double single, forged evidence, other-leg preservation, shorter support');

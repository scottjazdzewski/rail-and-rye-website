import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {preflightReferenceEdition,preflightReferenceRevision,readReferencePreflightControl} from './src/pick-reference-preflight.js';
import {sequenceKey} from './src/pick-sequence-legs.js';
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const stable=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
const ctx={date:'2026-12-13',track:'Synthetic Track',revision:1,now:Date.parse('2026-12-13T17:00:00Z')};
const rr=[1,3,5],p={name:'Synthetic Pick 3',start_race:1,end_race:5,leg_races:rr,pool_id:'synthetic-a',reference_state:'NO_REFERENCE',play_status:'PASS',unit_cents:50,minimum_total_cents:100,currency:'USD',post_time_utc:'2026-12-13T18:00:00Z',tickets:[],race_fields:rr.map(race_number=>({race_number,programs:['1','2','3']})),review_probabilities:Object.fromEntries(rr.map(r=>[r,{'1':60,'2':25,'3':15}])),exact_review_probabilities:Object.fromEntries(rr.map(r=>[r,{'1':'60','2':'25','3':'15'}])),builder:{enabled:true,minimum_verified:true,preview_only:false}};
const q={...structuredClone(p),pool_id:'synthetic-b',reference_state:'RECTANGLE',play_status:'CONDITIONAL',hit_rate_display:'30.6%',tickets:[{role:'BEST_POSSIBLE',unit_cents:50,combinations:2,total_cents:100,hit_rate_display:'30.6%',legs:rr.map((race_number,i)=>({race_number,programs:i===1?['1','2']:['1']}))}]};
const candidate={schema_version:2,product_type:'pick_tickets',date:ctx.date,track:ctx.track,revision:1,mode:'morning',parent_sha256:null,formula_version:'SYNTHETIC-TEST-ONLY',policy_sha256:'a'.repeat(64),source_sha256:'b'.repeat(64),notice_sha256:'c'.repeat(64),tri_sha256:'d'.repeat(64),f4_sha256:'e'.repeat(64),private_audit_sha256:'f'.repeat(64),locked_history_keys:[],sequences:[p,q]};
function controlFor(c){
 return {kind:'RR_PICK_V2_PREFLIGHT_CONTROL',publication_qualified:true,private_replay_verified:true,date:c.date,track:c.track,revision:c.revision,mode:c.mode,policy:c.formula_version,policy_sha256:c.policy_sha256,source_sha256:c.source_sha256,notice_sha256:c.notice_sha256,tri_sha256:c.tri_sha256,f4_sha256:c.f4_sha256,private_audit_sha256:c.private_audit_sha256,candidate_sha256:hash(JSON.stringify(c)),parent_sha256:c.parent_sha256,unissued_morning_verified:true,checked_at:'2026-12-13T16:59:30Z',valid_until:'2026-12-13T17:01:00Z',expected_sequences:c.sequences.map(s=>({...structuredClone(s),maximum_status:s.play_status,field_state:'CURRENT'}))};
}
const good=controlFor(candidate),raw=JSON.stringify(candidate);
// Owner policy: PASS is not a missing reference. A complete, compliant PASS
// rectangle uses exactly the same eligibility and arithmetic gates as PLAY.
const passRef=structuredClone(candidate);passRef.sequences[1].play_status='PASS';
assert.equal((await preflightReferenceEdition(JSON.stringify(passRef),controlFor(passRef),ctx)).reference_count,1);
const badPass=structuredClone(passRef);badPass.sequences[1].tickets[0].legs[0].programs=['2'];
await assert.rejects(()=>preflightReferenceEdition(JSON.stringify(badPass),controlFor(badPass),ctx),/ranked positive selections/);
const expensivePass=structuredClone(passRef);expensivePass.sequences[1].tickets[0].total_cents=5000;
await assert.rejects(()=>preflightReferenceEdition(JSON.stringify(expensivePass),controlFor(expensivePass),ctx),/ticket cost/);
console.log('PASS_REFERENCE_SAME_CONSTRUCTION_GATE_PASS');

const r=await preflightReferenceEdition(raw,good,ctx);assert.equal(r.publication_eligible,false);assert.equal(r.menu_count,2);assert.equal(r.reference_count,1);
let rejected=0;
async function fail(change,changeControl=()=>{},repin=true){
 const c=structuredClone(candidate),a=structuredClone(good);change(c);changeControl(a);if(repin)a.candidate_sha256=hash(JSON.stringify(c));await assert.rejects(()=>preflightReferenceEdition(JSON.stringify(c),a,ctx));rejected++;
}
await fail(c=>c.qualification_only=true);
await fail(c=>c.release_eligible=false);
await fail(c=>c.sequences.pop());
await fail(c=>c.sequences[1].pool_id=c.sequences[0].pool_id);
await fail(c=>c.sequences[0].unit_cents=100);
await fail(c=>c.sequences[0].minimum_total_cents=150);
await fail(c=>c.sequences[0].currency='CAD');
await fail(c=>c.sequences[0].post_time_utc='2026-12-13T16:00:00Z');
await fail(c=>c.sequences[0].tickets=[{}]);
await fail(c=>c.sequences[0].play_status='PLAY');
await fail(c=>c.sequences[0].builder.preview_only=true);
await fail(c=>c.sequences[1].tickets[0].total_cents=50);
await fail(c=>c.sequences[1].tickets[0].legs[0].programs=['2']);
await fail(c=>c.sequences[1].hit_rate_display='99.9%');
await fail(c=>c.notice_sha256='1'.repeat(64));
await fail(c=>c.tri_sha256='1'.repeat(64));
await fail(c=>c.track='Other Track');
await fail(c=>c.sequences[0].review_probabilities['1']['1']=61);
await fail(c=>c.sequences[0].review_probabilities['1']['1']=61,a=>a.expected_sequences[0].review_probabilities['1']['1']=61);
await fail(()=>{},a=>a.checked_at='2026-12-13T16:00:00Z');
await fail(()=>{},a=>a.private_replay_verified=false);
await fail(c=>c.parent_sha256='0'.repeat(64));
await fail(c=>c.sequences[0].name='Tampered',()=>{},false);
// Exact threshold: both near-boundary source vectors round to the same Number values.
const long=structuredClone(candidate),legs=[1,2,3,4,5],prob={'1':'26','2':'24','3':'20','4':'16','5':'14'};
long.sequences=[{...structuredClone(q),name:'Synthetic Pick 5',pool_id:'synthetic-long',start_race:1,end_race:5,leg_races:legs,race_fields:legs.map(race_number=>({race_number,programs:Object.keys(prob)})),review_probabilities:Object.fromEntries(legs.map(r=>[r,Object.fromEntries(Object.entries(prob).map(([k,v])=>[k,Number(v)]))])),exact_review_probabilities:Object.fromEntries(legs.map(r=>[r,{...prob}])),hit_rate_display:'3.1%',tickets:[{role:'BEST_POSSIBLE',unit_cents:50,combinations:32,total_cents:1600,hit_rate_display:'3.1%',legs:legs.map(race_number=>({race_number,programs:['1','2']}))}]}];
assert.equal((await preflightReferenceEdition(JSON.stringify(long),controlFor(long),ctx)).reference_count,1);
const below=structuredClone(long);below.sequences[0].exact_review_probabilities['1']['2']='23.99999999999999999999';below.sequences[0].exact_review_probabilities['1']['5']='14.00000000000000000001';
assert.equal(Number(below.sequences[0].exact_review_probabilities['1']['2']),24);
await assert.rejects(()=>preflightReferenceEdition(JSON.stringify(below),controlFor(below),ctx),/coverage floor/);rejected++;
await fail(c=>delete c.sequences[0].exact_review_probabilities);
await fail(c=>c.sequences[0].exact_review_probabilities['1']['1']='60.00000000000000000001');
await fail(c=>c.sequences[0].exact_review_probabilities['1']['1']='61',a=>a.expected_sequences[0].exact_review_probabilities['1']['1']='61');
await fail(c=>c.sequences[0].exact_review_probabilities['1']['1']='60.0000000000001',a=>a.expected_sequences[0].exact_review_probabilities['1']['1']='60.0000000000001');
const correction=structuredClone(candidate);correction.mode='correction';correction.revision=2;correction.parent_sha256='9'.repeat(64);const ca=controlFor(correction);ca.parent_revision=1;ca.expected_sequences.forEach((s,i)=>{s.change_allowed=false;s.prior_sequence_sha256=hash(stable(correction.sequences[i]));});
assert.equal((await preflightReferenceEdition(JSON.stringify(correction),ca,{...ctx,revision:2})).menu_count,2);
const altered=structuredClone(correction);altered.sequences[0].name='Changed locked sequence';ca.candidate_sha256=hash(JSON.stringify(altered));await assert.rejects(()=>preflightReferenceEdition(JSON.stringify(altered),ca,{...ctx,revision:2}));rejected++;
// A started sequence retains its exact issued fields while an open sequence
// sharing a later leg may receive new probabilities after a scratch.
const mixed=structuredClone(correction);
mixed.mode='scratch';
mixed.sequences[0].post_time_utc='2026-12-13T16:00:00Z';
mixed.sequences[1].review_probabilities['3']={'1':65,'2':20,'3':15};
mixed.sequences[1].exact_review_probabilities['3']={'1':'65','2':'20','3':'15'};
mixed.locked_history_keys=[sequenceKey(mixed.sequences[0])];
const ma=controlFor(mixed);
ma.parent_revision=1;ma.expected_sequences[0].field_state='ISSUED_HISTORY';
ma.expected_sequences[0].official_started=true;ma.expected_sequences[0].change_allowed=false;
ma.expected_sequences[0].prior_sequence_sha256=hash(stable(mixed.sequences[0]));
ma.expected_sequences[1].change_allowed=true;
const mixedResult=await preflightReferenceEdition(JSON.stringify(mixed),ma,{...ctx,revision:2});
assert.equal(mixedResult.history_count,1);assert.equal(mixedResult.reference_count,1);
for(const mutate of [
 (c,a)=>{c.locked_history_keys=[];},
 (c,a)=>{a.expected_sequences[0].field_state='CURRENT';},
 (c,a)=>{a.expected_sequences[0].official_started=false;},
 (c,a)=>{a.expected_sequences[0].change_allowed=true;},
 (c,a)=>{c.sequences[0].name='Changed original';},
 (c,a)=>{a.expected_sequences[1].field_state='ISSUED_HISTORY';},
]){
 const c=structuredClone(mixed),a=structuredClone(ma);mutate(c,a);a.candidate_sha256=hash(JSON.stringify(c));
 await assert.rejects(()=>preflightReferenceEdition(JSON.stringify(c),a,{...ctx,revision:2}));rejected++;
}
const controlRaw=JSON.stringify(good),digest=hash(controlRaw),controlKey='pick-tickets/v2-preflight/2026-12-13/synthetic-track/r00001.json';
const env={CARDS_BUCKET:{async get(k){assert.equal(k,controlKey);return {customMetadata:{control_only:'true',sha256:digest},text:async()=>controlRaw};}}};
assert.deepEqual(await readReferencePreflightControl(env,{...ctx,controlKey,expectedControlSha256:digest}),good);
for(const opts of [{...ctx,controlKey,expectedControlSha256:'0'.repeat(64)},{...ctx,controlKey:'different/key',expectedControlSha256:digest}]){
 await assert.rejects(()=>readReferencePreflightControl(env,opts));rejected++;
}
console.log('V2_REFERENCE_SOURCE_PREFLIGHT_PASS',rejected,'faults rejected; no publish authority');

// Actual-parent controls must be checked against the original raw bytes,
// not just mutually consistent candidate and control hashes.
const parent=structuredClone(candidate);
parent.sequences[0].post_time_utc='2026-12-13T16:00:00Z';
const parentRaw=JSON.stringify(parent),parentDigest=hash(parentRaw);
const revised=structuredClone(mixed);
revised.parent_sha256=parentDigest;
revised.source_sha256='1'.repeat(64);revised.notice_sha256='2'.repeat(64);
revised.tri_sha256='3'.repeat(64);revised.f4_sha256='4'.repeat(64);
const rc=controlFor(revised);rc.parent_revision=1;rc.affected_races=[3];
rc.expected_sequences[0].field_state='ISSUED_HISTORY';
rc.expected_sequences[0].official_started=true;rc.expected_sequences[0].change_allowed=false;
rc.expected_sequences[0].prior_sequence_sha256=hash(stable(parent.sequences[0]));
rc.expected_sequences[1].change_allowed=true;
const rctx={...ctx,revision:2};
const revisionResult=await preflightReferenceRevision(JSON.stringify(revised),rc,rctx,parentRaw);
assert.equal(revisionResult.actual_parent_verified,true);
assert.equal(revisionResult.changed_sequence_count,1);
let revisionFaults=0;
for(const mutate of [
 (c,a)=>{a.affected_races=[];},
 (c,a)=>{a.affected_races=[1];},
 (c,a)=>{a.affected_races=[99];},
 (c,a)=>{c.tri_sha256=parent.tri_sha256;a.tri_sha256=c.tri_sha256;},
 (c,a)=>{c.notice_sha256=parent.notice_sha256;a.notice_sha256=c.notice_sha256;},
 (c,a)=>{c.sequences[1].play_status='PLAY';a.expected_sequences[1].maximum_status='PLAY';},
 (c,a)=>{c.sequences[1].name='Different pool';},
 (c,a)=>{c.sequences[1].minimum_total_cents=50;a.expected_sequences[1].minimum_total_cents=50;},
 (c,a)=>{c.sequences[0].name='False original';a.expected_sequences[0].prior_sequence_sha256=hash(stable(c.sequences[0]));},
 (c,a)=>{c.sequences[1].review_probabilities['5']={'1':60,'2':24,'3':16};c.sequences[1].exact_review_probabilities['5']={'1':'60','2':'24','3':'16'};a.expected_sequences[1].review_probabilities=c.sequences[1].review_probabilities;a.expected_sequences[1].exact_review_probabilities=c.sequences[1].exact_review_probabilities;},
]){
 const c=structuredClone(revised),a=structuredClone(rc);mutate(c,a);a.candidate_sha256=hash(JSON.stringify(c));
 await assert.rejects(()=>preflightReferenceRevision(JSON.stringify(c),a,rctx,parentRaw));revisionFaults++;
}
await assert.rejects(()=>preflightReferenceRevision(JSON.stringify(revised),rc,rctx,parentRaw+' '));revisionFaults++;
console.log('V2_ACTUAL_PARENT_REVISION_PREFLIGHT_PASS',revisionFaults,'faults rejected');

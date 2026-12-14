// Exact synthetic launcher wire + source-only output bytes, no paid data or private audit contents.
// Compressed solely to preserve exact bytes of the three independently pinned fixtures.
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {verifyControllerHandoff} from './scripts/verify_pick_controller_shadow.mjs';
import {preflightReferenceControllerShadow,preflightReferenceEdition,preflightReferenceRevision} from './src/pick-reference-preflight.js';
const fixtures=JSON.parse(inflateSync(Buffer.from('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','base64')).toString('utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const run=(phase,parent=null)=>preflightReferenceControllerShadow(phase.wire,phase.source,phase.pins,phase.clock,parent);
const initial=await run(fixtures.initial),correction=await run(fixtures.correction,fixtures.initial.wire),scratch=await run(fixtures.scratch,fixtures.initial.wire);
for(const r of [initial,correction,scratch]){assert.equal(r.menu_count,2);assert.equal(r.publication_eligible,false);assert.equal(r.qualification_only,true);}
assert.equal(correction.actual_parent_verified,true);
assert.equal(scratch.actual_parent_verified,true);assert.equal(scratch.history_count,1);assert.equal(scratch.changed_sequence_count,1);
let rejected=0;
async function reject(phase,parent){await assert.rejects(()=>run(phase,parent));rejected++;}
const sf=fixtures.scratch,pf=fixtures.initial.wire;
await reject({...sf,source:sf.source+' '},pf);
await reject({...sf,wire:sf.wire+' '},pf);
await reject({...sf,pins:{...sf.pins,private_audit_sha256:'0'.repeat(64)}},pf);
await reject(sf,pf+' ');
await reject({...sf,clock:{...sf.clock,checked_at:'2026-11-30T17:40:00Z'}},pf);
const mutate=(raw,fn)=>{const v=JSON.parse(raw);fn(v);return JSON.stringify(v);};
for(const fn of [c=>c.sequences[0].name='Tampered',c=>c.sequences[1].exact_review_probabilities['3']['1']='81',c=>c.locked_history_keys=[],c=>c.release_eligible=true]){
 const wire=mutate(sf.wire,fn);await reject({...sf,wire,pins:{...sf.pins,candidate_sha256:sha(wire)}},pf);
}
await assert.rejects(()=>preflightReferenceEdition(fixtures.initial.wire,{},{}));
await assert.rejects(()=>preflightReferenceRevision(sf.wire,{}, {},pf));
console.log('PYTHON_SOURCE_ONLY_TO_JS_RECEIVER_PASS 3 modes',rejected,'faults rejected; no publication authority');

// Local file-command contract. A small synthetic audit (not a private solver
// receipt) exercises the file binding; exact private audit bodies stay private.
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rr-controller-shadow-'));
try{
 const fixture=fixtures.initial,wire=JSON.parse(fixture.wire);
 const audit=wire.sequences.map(s=>({pool:{id:s.pool_id},status:s.play_status,house_ticket:s.tickets.length?{combinations:s.tickets[0].combinations,cost_cents:s.tickets[0].total_cents,programs:s.tickets[0].legs.map(l=>l.programs)}:null}));
 const ar=JSON.stringify(audit)+'\n';wire.private_audit_sha256=sha(ar.slice(0,-1));
 function put(name,raw){fs.writeFileSync(path.join(tmp,name),raw);return {path:name,sha256:sha(raw)};}
 const job={kind:'RR_PICK_CONTROLLER_HANDOFF_SHADOW',qualification_only:true,release_eligible:false,candidate:put('wire.json',JSON.stringify(wire)),source_expectation:put('source.json',fixture.source),private_audit:put('audit.json',ar),private_audit_sha256:wire.private_audit_sha256,clock:fixture.clock};
 function jobRef(j){const raw=JSON.stringify(j);fs.writeFileSync(path.join(tmp,'job.json'),raw);return [path.join(tmp,'job.json'),sha(raw)];}
 const receipt=await verifyControllerHandoff(...jobRef(job));assert.equal(receipt.private_audit_bound,true);assert.equal(receipt.publication_eligible,false);
 let fileFaults=0;
 async function bad(j){await assert.rejects(()=>verifyControllerHandoff(...jobRef(j)));fileFaults++;}
 await bad({...job,qualification_only:false});
 await bad({...job,private_audit_sha256:'0'.repeat(64)});
 await bad({...job,source_expectation:{...job.source_expectation,path:'../outside.json'}});
 await bad({...job,candidate:{...job.candidate,sha256:'0'.repeat(64)}});
 const changed=structuredClone(audit);changed[0].house_ticket.cost_cents+=50;
 const tampered=JSON.stringify(changed)+'\n';const forged=structuredClone(wire);forged.private_audit_sha256=sha(tampered.slice(0,-1));
 await bad({...job,candidate:put('forged-wire.json',JSON.stringify(forged)),private_audit:put('bad-audit.json',tampered),private_audit_sha256:forged.private_audit_sha256});
 console.log('CONTROLLER_FILE_HANDOFF_PASS',fileFaults,'faults rejected; read only');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}

// New competitive selector must not suppress a feasible PASS reference.
const phase=fixtures.initial,pass=JSON.parse(phase.wire);pass.sequences[0].play_status='PASS';
const passRaw=JSON.stringify(pass);
assert.equal((await run({...phase,wire:passRaw,pins:{...phase.pins,candidate_sha256:sha(passRaw)}})).reference_count,2);
const hidden=structuredClone(pass);hidden.sequences[0].reference_state='NO_REFERENCE';hidden.sequences[0].reference_reason='NO_LEGAL_NONTRIVIAL_RECTANGLE';hidden.sequences[0].tickets=[];delete hidden.sequences[0].hit_rate_display;
const hiddenRaw=JSON.stringify(hidden);await assert.rejects(()=>run({...phase,wire:hiddenRaw,pins:{...phase.pins,candidate_sha256:sha(hiddenRaw)}}),/competitive reference omitted/);
console.log('ADAPTIVE_COMPETITIVE_WIRE_AND_PASS_REFERENCE_PASS');

// Exact bytes from the new Python legacy-correction qualification producer.
const migration=JSON.parse(inflateSync(Buffer.from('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','base64')).toString('utf8'));
const migrationResult=await run(migration,migration.parent);
assert.equal(migrationResult.legacy_parent_verified,true);assert.equal(migrationResult.actual_parent_verified,true);assert.equal(migrationResult.reference_count,2);assert.equal(migrationResult.publication_eligible,false);
let migrationFaults=0;
async function badMigration(phase,parent){await assert.rejects(()=>run(phase,parent));migrationFaults++;}
await badMigration(migration,migration.parent+' ');
for(const mutate of [
 x=>x.legacy_parent_authority.started_pool_ids=['p1'],
 x=>x.legacy_parent_authority.parent_sha256='0'.repeat(64),
 x=>x.legacy_parent_authority.tri_sha256='0'.repeat(64),
 x=>x.expected_sequences[0].maximum_status='PLAY',
 x=>x.legacy_parent_authority.checked_at_utc='2026-11-30T16:00:00Z',
 x=>x.parent_schema_version=2
]){
 const source=JSON.parse(migration.source);mutate(source);const raw=JSON.stringify(source);
 await badMigration({...migration,source:raw,pins:{...migration.pins,source_expectation_sha256:sha(raw)}},migration.parent);
}
console.log('ADAPTIVE_LEGACY_PARENT_HANDOFF_PASS',migrationFaults,'faults rejected; shadow only');

// Actual Python-produced synthetic pre-off changed-field legacy handoff. No live authority.
const changedFixture=JSON.parse(inflateSync(Buffer.from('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','base64')).toString('utf8'));
const cardPair={prior:changedFixture.prior_card,current:changedFixture.current_card};
const changedRun=(f=changedFixture,cards=cardPair)=>preflightReferenceControllerShadow(f.wire,f.source,f.pins,f.clock,f.parent,cards);
const changedResult=await changedRun();assert.equal(changedResult.legacy_parent_verified,true);assert.equal(changedResult.reference_count,2);assert.equal(changedResult.publication_eligible,false);
let changedFaults=0;
for(const pair of [null,{prior:cardPair.prior+' ',current:cardPair.current},{prior:cardPair.prior,current:cardPair.current+' '},{prior:cardPair.current,current:cardPair.prior}]){await assert.rejects(()=>changedRun(changedFixture,pair));changedFaults++;}
for(const fn of [x=>x.legacy_parent_authority.prior_tri_sha256='0'.repeat(64),x=>x.legacy_parent_authority.started_pool_ids=['p1'],x=>{x.affected_races=[2];x.legacy_parent_authority.affected_races=[2]}]){const s=JSON.parse(changedFixture.source);fn(s);const raw=JSON.stringify(s);await assert.rejects(()=>changedRun({...changedFixture,source:raw,pins:{...changedFixture.pins,source_expectation_sha256:sha(raw)}}));changedFaults++;}
console.log('LEGACY_CHANGED_FIELD_HANDOFF_PASS',changedFaults,'faults rejected; pre-off shadow only');

// Full-day scratch review uses the actual post-time clock, never a fabricated pre-off check.
const fullDay=structuredClone(changedFixture),fullSource=JSON.parse(fullDay.source),fullWire=JSON.parse(fullDay.wire),fullScope='OWNER_AUTHORIZED_FULL_DAY_SCRATCH';
fullSource.release_scope=fullWire.release_scope=fullScope;fullSource.legacy_parent_authority.release_scope=fullScope;fullSource.legacy_parent_authority.started_pool_ids=['p1'];fullSource.legacy_parent_authority.checked_at_utc='2026-11-30T18:01:00Z';fullSource.expected_sequences[0].official_started=true;
fullDay.clock={...fullDay.clock,now:'2026-11-30T18:01:00Z',checked_at:'2026-11-30T18:01:00Z',valid_until:'2026-11-30T18:02:00Z'};
fullDay.source=JSON.stringify(fullSource);fullDay.wire=JSON.stringify(fullWire);fullDay.pins={...fullDay.pins,candidate_sha256:sha(fullDay.wire),source_expectation_sha256:sha(fullDay.source)};
assert.equal((await changedRun(fullDay)).reference_count,2);
for(const mutate of [x=>delete x.release_scope,x=>x.legacy_parent_authority.started_pool_ids=[],x=>x.legacy_parent_authority.started_pool_ids=['unknown']]){const s=structuredClone(fullSource);mutate(s);const raw=JSON.stringify(s);await assert.rejects(()=>changedRun({...fullDay,source:raw,pins:{...fullDay.pins,source_expectation_sha256:sha(raw)}}));}
console.log('FULL_DAY_SCRATCH_CURRENT_FIELDS_PASS no fabricated pre-off clock; qualification only');

// Existing scratch publication adapter: synthetic sealed control and synthetic audit binding fixture.
const {acceptCompetitiveScratch,verifyCompetitiveScratchSeal,COMPETITIVE_SCRATCH_SCOPE,COMPETITIVE_SCRATCH_POLICY}=await import('./src/pick-competitive-scratch.js');
const f=structuredClone(fullDay),w=JSON.parse(f.wire),src=JSON.parse(f.source),parent=JSON.parse(f.parent),current=JSON.parse(changedFixture.current_card);
const menu={date:w.date,track:w.track,source_card_sha256:w.source_sha256,status:'VERIFIED_MENU',pools:w.sequences.map(s=>({id:s.pool_id,name:s.name,races:s.leg_races,unit_cents:s.unit_cents,minimum_total_cents:s.minimum_total_cents,currency:s.currency,post_time_utc:s.post_time_utc,minimum_evidence:'synthetic official minimum',currency_evidence:'synthetic official currency'}))};
const notice={date:w.date,track:w.track,status:'VERIFIED_ROSTER',source_card_sha256:w.source_sha256,parent_sha256:w.parent_sha256,prior_source_sha256:parent.source_input_sha256,affected_races:src.affected_races,started_pool_ids:src.legacy_parent_authority.started_pool_ids,official_changes_sha256:'e'.repeat(64),active_programs:Object.fromEntries(current.races.map(r=>[String(r.race_number),r.entries.map(h=>h.program_number)]))};
const confidence={date:w.date,track:w.track,status:'VERIFIED_CONFIDENCE',source_card_sha256:w.source_sha256,model_receipts:current.model_receipts,ratings:Object.fromEntries(current.races.map(r=>[String(r.race_number),Object.fromEntries(r.entries.map(h=>[h.program_number,'H']))]))};
const rawMenu=JSON.stringify(menu),rawNotice=JSON.stringify(notice),rawConfidence=JSON.stringify(confidence);
src.source.menu_sha256=sha(rawMenu);src.source.notice_sha256=w.notice_sha256=src.legacy_parent_authority.notice_sha256=sha(rawNotice);src.source.pci_sha256=sha(rawConfidence);
const auditFixture=w.sequences.map(s=>({pool:{id:s.pool_id},status:s.play_status,legal_rectangles:1,house_ticket:{programs:s.tickets[0].legs.map(l=>l.programs),combinations:s.tickets[0].combinations,cost_cents:s.tickets[0].total_cents},omitted_contender_challenges:s.tickets[0].legs.flatMap(l=>s.race_fields.find(f=>f.race_number===l.race_number).programs.filter(k=>!l.programs.includes(k)&&s.review_probabilities[String(l.race_number)][k]>0).map(k=>({race:l.race_number,program:k}))),field_profile:s.tickets[0].legs.map(l=>({race:l.race_number})),marginals:[]}));
const auditFixtureRaw=JSON.stringify(auditFixture)+'\n';w.private_audit_sha256=sha(auditFixtureRaw.slice(0,-1));
const review={kind:COMPETITIVE_SCRATCH_POLICY,scope:COMPETITIVE_SCRATCH_SCOPE,policy_sha256:w.policy_sha256,audit_file_sha256:sha(auditFixtureRaw),wire_raw:JSON.stringify(w),source_raw:JSON.stringify(src),audit_raw:auditFixtureRaw,official_menu_raw:rawMenu,official_notice_raw:rawNotice,confidence_raw:rawConfidence,clock:f.clock,pins:{candidate_sha256:sha(JSON.stringify(w)),source_expectation_sha256:sha(JSON.stringify(src)),private_audit_sha256:w.private_audit_sha256}};
const approvedPins={...review.pins,scope:COMPETITIVE_SCRATCH_SCOPE,policy_sha256:w.policy_sha256,audit_file_sha256:review.audit_file_sha256,parent_sha256:w.parent_sha256,prior_source_card_sha256:parent.source_input_sha256,source_card_sha256:w.source_sha256,official_changes_sha256:notice.official_changes_sha256,tri_sha256:w.tri_sha256,f4_sha256:w.f4_sha256,menu_sha256:sha(rawMenu),notice_sha256:sha(rawNotice),pci_sha256:sha(rawConfidence)};
const pciLevels=current.races.flatMap(r=>r.entries.map(h=>r.race_number+'/'+h.program_number+'=H')).join(',');
const expected=parent.sequences.map((s,i)=>({...s,race_fields:w.sequences[i].race_fields,review_probabilities:w.sequences[i].review_probabilities}));
const args={review,approvedPins,parentRaw:f.parent,parentMetadata:{customer_publish_approved:'true',content_sha256:sha(f.parent)},priorCardRaw:changedFixture.prior_card,currentCardRaw:changedFixture.current_card,proof:{dashboard_sha256:w.source_sha256,official_changes_sha256:notice.official_changes_sha256,races:current.races.map(r=>({race_number:r.race_number,coupled_interests:[]}))},expected,pciMetadata:{pci_parent_sha256:w.source_sha256,pci_levels:pciLevels,pci_levels_sha256:sha(pciLevels)},publishedAt:f.clock.now};
const accepted=await acceptCompetitiveScratch(args);assert.equal(accepted.sequences.length,2);assert.equal(accepted.parentSha256,w.parent_sha256);assert.ok(accepted.sequences.every(s=>!s.race_fields.find(z=>z.race_number===3).programs.includes('3')));
for(const bad of [{...args,parentRaw:args.parentRaw+' '},{...args,approvedPins:{...approvedPins,official_changes_sha256:'0'.repeat(64)}},{...args,review:{...review,official_menu_raw:rawMenu+' '}},{...args,pciMetadata:{...args.pciMetadata,pci_levels_sha256:'0'.repeat(64)}},{...args,publishedAt:'2026-11-30T18:03:00Z'},{...args,review:{...review,scope:'WRONG'}}])await assert.rejects(()=>acceptCompetitiveScratch(bad));
// Queue-safe scratch approval must preserve the exact qualified ticket bytes
// and all source, audit, parent, minimum and PCI gates after transport.
const sortedClock=x=>Array.isArray(x)?x.map(sortedClock):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sortedClock(x[k])])):x;
const pinnedClock=sha(JSON.stringify(sortedClock(review.clock)));
const queueProof={...args.proof,verified_at:review.clock.now,latest_notice_received_at:'2026-11-30T18:00:00Z'};
const queueArgs={...args,approvedPins:{...approvedPins,review_clock_sha256:pinnedClock},proof:queueProof,publishedAt:'2026-11-30T18:16:00Z'};
assert.deepEqual(await acceptCompetitiveScratch(queueArgs),accepted);
for(const a of [
 {...queueArgs,approvedPins},
 {...queueArgs,approvedPins:{...queueArgs.approvedPins,review_clock_sha256:'0'.repeat(64)}},
 {...queueArgs,review:{...review,clock:{...review.clock,checked_at:'2026-11-30T18:00:59Z'}}},
 {...queueArgs,parentRaw:args.parentRaw+' '},
 {...queueArgs,proof:{...queueProof,official_changes_sha256:'0'.repeat(64)}},
 {...queueArgs,proof:{...queueProof,verified_at:'2026-11-30T17:44:00Z'}},
 {...queueArgs,proof:{...queueProof,latest_notice_received_at:'2026-11-30T18:02:00Z'}},
 {...queueArgs,publishedAt:'2026-11-30T18:31:01Z'},
 {...queueArgs,publishedAt:'2026-11-30T18:00:59Z'},
 {...queueArgs,review:{...review,official_notice_raw:rawNotice+' '}},
 {...queueArgs,pciMetadata:{...args.pciMetadata,pci_levels_sha256:'0'.repeat(64)}}
])await assert.rejects(()=>acceptCompetitiveScratch(a));
console.log('QUEUE_SAFE_SCRATCH_FULL_RECEIVER_PASS identical tickets after 15 minutes; 11 faults rejected');
const customer={...parent,revision:w.revision,formula_version:COMPETITIVE_SCRATCH_POLICY,status:'scratch_updated',publication_mode:'owner-approved-gpt',source_input_sha256:w.source_sha256,sequences:accepted.sequences};const customerRaw=JSON.stringify(customer),md={pick_competitive_scratch_policy:COMPETITIVE_SCRATCH_SCOPE,pick_competitive_scratch_review_sha256:accepted.reviewSha256,pick_competitive_parent_sha256:accepted.parentSha256,content_sha256:sha(customerRaw),source_sha256:w.source_sha256,revision:String(w.revision),published_at:args.publishedAt};assert.equal(await verifyCompetitiveScratchSeal(customer,customerRaw,md),true);await assert.rejects(()=>verifyCompetitiveScratchSeal(customer,customerRaw,{...md,content_sha256:'0'.repeat(64)}));
// A subsequent scratch edition may consume an already approved competitive v1 parent.
const later=structuredClone(fullDay),laterParent=JSON.parse(later.parent);laterParent.formula_version=COMPETITIVE_SCRATCH_POLICY;later.parent=JSON.stringify(laterParent);
const laterWire=JSON.parse(later.wire),laterSource=JSON.parse(later.source);laterWire.parent_sha256=laterSource.parent_sha256=laterSource.legacy_parent_authority.parent_sha256=sha(later.parent);later.wire=JSON.stringify(laterWire);later.source=JSON.stringify(laterSource);later.pins={...later.pins,candidate_sha256:sha(later.wire),source_expectation_sha256:sha(later.source)};
assert.equal((await changedRun(later)).actual_parent_verified,true);
await assert.rejects(()=>acceptCompetitiveScratch({...args,parentMetadata:{...args.parentMetadata,customer_publish_approved:'false'}}));
console.log('COMPETITIVE_SUCCESSIVE_SCRATCH_PARENT_PASS');
console.log('COMPETITIVE_FULL_DAY_SCRATCH_PUBLISHER_ADAPTER_PASS exact source, audit, menu, PCI and actual clock; six faults rejected; synthetic no live authority');

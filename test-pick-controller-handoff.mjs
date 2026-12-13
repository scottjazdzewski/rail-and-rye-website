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

// Independent pre-rollover comparison of old/new approved stage and public output.
import fs from 'node:fs';import {createHash,webcrypto} from 'node:crypto';
import {validateStagedPickBatch} from '../src/pick-tickets-staging.js';
import {publicPick} from '../src/product-tab-content.js';
import {sequenceKey,sequenceRaceNumbers,sequenceMenu} from '../src/pick-sequence-legs.js';
import {verifyWholeSequenceRevision,verifyReasonablenessTrack,verifyQualityTrack,CORE_PASS_POLICY} from '../src/pick-quality-gate.js';
import {completePickMenu} from '../src/pick-ticket-menu-completeness.js';
import {verifyPickAgainstFinalField} from '../src/pick-final-field-gate.js';
globalThis.crypto??=webcrypto;
const {old,next,canonical,control}=JSON.parse(fs.readFileSync(0,'utf8'));
const need=(x,m)=>{if(!x)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),sha=s=>createHash('sha256').update(s).digest('hex');
// The superseded parent is immutable archival evidence only, never staged again.
import {normalizePickTickets,requireCustomerPickPwin} from '../src/pick-tickets.js';
const before=old.tracks.map(r=>{verifyQualityTrack(r.card.sequences,r.quality_audit,old.finished_output_authority,old.date);verifyReasonablenessTrack(r.card.sequences,r.quality_audit,old.date);return requireCustomerPickPwin(normalizePickTickets(r.card));}),after=validateStagedPickBatch(next);
need(old.date===next.date&&old.source_archive_sha256===next.source_archive_sha256&&old.release_at===next.release_at&&before.length===after.length&&next.revision===old.revision&&old.finished_output_authority===CORE_PASS_POLICY,'Same source/release authority');
let priorCost=0,newCost=0,changed=0,total=0,special=0;const customers=[];
for(const [i,b] of before.entries()){
 const c=after[i],o=old.tracks[i],z=next.tracks[i],canonicalCard=canonical.find(q=>q.track_name===c.track);
 need(c.track===b.track&&eq(o.canonical_source,z.canonical_source)&&eq(o.runner_pwin,z.runner_pwin)&&eq(o.proof,z.proof)&&eq(o.receipt,z.receipt)&&c.source_input_sha256===b.source_input_sha256&&c.revision===b.revision&&c.status===b.status,'Immutable source differs '+c.track);
 verifyReasonablenessTrack(z.card.sequences,z.quality_audit,next.date);
 const original=new Map(o.card.sequences.map((s,j)=>[sequenceKey(s),{s,a:o.quality_audit[j]}]));const seen=new Set();
 for(const [j,q] of z.card.sequences.entries()){
  const key=sequenceKey(q),a=z.quality_audit[j],p=original.get(key),t=q.tickets[0];total++;
  if(p){
   need(eq(p.s,a.whole_sequence.baseline_sequence)&&eq(p.a,a.whole_sequence.baseline_audit),'Exact prior audit binding '+c.track+' '+j);
   const r=verifyWholeSequenceRevision(p.s,q);need(q.play_status===p.s.play_status,'Classification changed');changed+=Number(r.objective_gain>1e-12);priorCost+=p.s.tickets[0].total_cents;newCost+=t.total_cents;seen.add(key);
  }else{
   need(q.leg_races&&a.explicit_leg_policy==='RR-PICK-EXPLICIT-LEGS-V1'&&control.explicit_pick_specs[c.track]?.some(m=>eq(m,sequenceMenu(q)))&&sha(canonicalCard.races.find(r=>r.race_number===q.start_race).timeform_wagers)===a.source_wager_text_sha256,'Unsupported added wager '+c.track);
   special++;
  }
 }
 need(seen.size===original.size,'Old menu lost');
 const view=publicPick(completePickMenu(c,c,[],Date.parse(next.release_at)));
 need(view&&view.sequences.length===c.sequences.length,'Public serializer lost a sequence');
 for(const q of view.sequences.filter(q=>q.leg_races)){
  need(eq(q.tickets[0].legs.map(l=>l.race_number),q.leg_races)&&eq(q.race_fields.map(l=>l.race_number),q.leg_races),'Public explicit legs drift');
 }
 // Exercise the exact scratch-final field join with a synthetic final status and
 // unchanged canonical probabilities. It must accept actual selected legs only.
 verifyPickAgainstFinalField({...c,status:'scratch_updated',scratches_by_race:{}},{fields:new Map(canonicalCard.races.map(r=>[r.race_number,new Map(r.entries.map(e=>[e.program_number,e.win_probability_exact]))])),scratches:new Map(canonicalCard.races.map(r=>[r.race_number,new Set()]))});
 customers.push({slug:z.canonical_source.key.split('/').at(-1).replace('.json',''),old:JSON.stringify(b),next:JSON.stringify(c)});
}
need(total===control.counts.sequences&&special>0&&changed>0&&newCost<=priorCost,'Refinement count/cost');
process.stdout.write(JSON.stringify({summary:{tracks:after.length,sequences:total,explicit_pools:special,refined:changed,prior_reference_cost_cents:priorCost,new_reference_cost_cents:newCost},customers}));

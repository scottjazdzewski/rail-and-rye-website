// Independent validation adapter; private qualification only until wired into the
// existing atomic scratch receiver. No scoring algorithm or private inputs.
import {createHash} from 'node:crypto';
const sha=x=>createHash('sha256').update(x).digest('hex');
const need=(ok,msg)=>{if(!ok)throw Error(msg)};
const rank={PASS:0,CONDITIONAL:1,PLAY:2};
const key=r=>JSON.stringify([r.name,r.races,r.unit_cents]);
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
export function qualifyNativePickRevision({originalStageRaw,originalStageSha,originalCardRaw,finalCardRaw,revision,affectedRaces,customerReference,previousAcceptedTrack=null,previousCardRaw=null,previousAcceptedSha=null}){
 need(sha(originalStageRaw)===originalStageSha,'Original stage seal');
 const packet=JSON.parse(originalStageRaw),original=JSON.parse(originalCardRaw),final=JSON.parse(finalCardRaw);
 need(packet.edition==='OWNER_TIMEFORM_COMPETITIVE_PICK_V2'&&packet.policy==='OWNER_DEFAULT_MINIMUM_50_CENTS_V1','Native stage policy');
 const t=packet.tracks.filter(x=>x.slug===revision.slug);need(t.length===1,'Unique original track');
 const base=t[0];need(base.source_card_sha256===sha(originalCardRaw)&&revision.source_card_sha256===sha(finalCardRaw)&&base.track===revision.track&&original.track_name===final.track_name&&final.track_name===base.track&&original.race_date===final.race_date&&final.race_date===packet.date,'Canonical lineage');
 // A follow-up correction must be anchored to the previous authenticated receipt.
 let prior=base,priorCard=original;
 if(previousAcceptedTrack!==null){
  need(typeof previousCardRaw==='string'&&typeof previousAcceptedSha==='string'&&sha(previousCardRaw)===previousAcceptedTrack.source_card_sha256&&sha(JSON.stringify(previousAcceptedTrack))===previousAcceptedSha,'Prior accepted revision seal');
  prior=previousAcceptedTrack;priorCard=JSON.parse(previousCardRaw);
  need(prior.track===base.track&&prior.slug===base.slug&&priorCard.track_name===base.track&&priorCard.race_date===packet.date,'Prior identity');
 }
 const changed=new Set(affectedRaces);
 const old=new Map(priorCard.races.map(r=>[r.race_number,r])),next=new Map(final.races.map(r=>[r.race_number,r]));
 need(old.size===priorCard.races.length&&next.size===final.races.length&&old.size===next.size&&[...changed].every(n=>old.has(n)),'Affected scope');
 for(const [n,r] of old){need(next.has(n),'Race omitted');if(!changed.has(n))need(same(r,next.get(n)),'Unaffected race changed');}
 const keys=x=>x.rows.map(key);
 need(new Set(keys(base)).size===base.rows.length&&same(keys(prior),keys(base))&&same(keys(revision),keys(base)),'Previously issued menu closure');
 for(let i=0;i<base.rows.length;i++){
  const p=prior.rows[i],r=revision.rows[i];
  need(Object.hasOwn(rank,p.play_status)&&Object.hasOwn(rank,r.play_status)&&rank[r.play_status]<=rank[p.play_status],'Correction classification');
  need(r.unit_basis===p.unit_basis&&r.minimum_total_cents===p.minimum_total_cents&&r.minimum_verified===p.minimum_verified,'Original unit policy');
  if(!r.races.some(n=>changed.has(n)))need(same(p,r),'Unaffected ticket changed');
 }
 // This is the actual customer renderer, which independently checks full field
 // mass, selected interest membership, per-leg coverage, cost and hit arithmetic.
 const display=customerReference(revision,final,packet.date,true);
 need(display.sequences.length===base.rows.length,'Customer sequence closure');
 return {status:'PRIVATE_NATIVE_PICK_RECEIVER_VALIDATION_PASS',release_eligible:false,originalStageSha,finalCardSha:sha(finalCardRaw),sequences:display.sequences.length,display};
}

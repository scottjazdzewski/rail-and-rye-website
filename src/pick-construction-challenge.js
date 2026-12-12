// Private numerical construction challenge; exact certified field, no scoring or payout model.
import {sequenceRaceNumbers,sequenceKey} from './pick-sequence-legs.js';
import {verifyFinishedSequence} from './finished-pick-delivery.js';
import {assertTicketFloor} from './pick-ticket-hard-floor.js';
import {sequenceQuality} from './pick-tickets-sqr.js';
export const CHALLENGE_POLICY='RR-PICK-CONSTRUCTION-CHALLENGE-V1';
export const CHALLENGE_AUTHORITY='RR-PICK-CHALLENGE-FULL-SLATE-V1';
export const CHALLENGE_SCOPE='OWNER_AUTHORIZED_FULL_DAILY_DISPLAY_WITH_ISSUED_ARCHIVE';
const EPS=1e-9,rank={PASS:0,CONDITIONAL:1,PLAY:2},single={3:[.4,.12],4:[.45,.15],5:[.5,.20],6:[.5,.20]},scales={3:15,4:30,5:60,6:120};
const sum=a=>a.reduce((x,y)=>x+y,0),prod=a=>a.reduce((x,y)=>x*y,1),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const need=(v,m)=>{if(!v)throw Error('CONSTRUCTION_CHALLENGE: '+m)};
function prep(s){
 verifyFinishedSequence(s,s);assertTicketFloor(s);
 const rr=sequenceRaceNumbers(s),t=s.tickets[0],n=rr.length;
 const ranked=rr.map(r=>Object.entries(s.review_probabilities[String(r)]).sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:a[0]>b[0]?1:0)));
 const mass=ranked.map(p=>[0,...p.map((_,i)=>sum(p.slice(0,i+1).map(x=>x[1]))/100)]);
 const d=t.legs.map(l=>l.programs.length);
 need(d.every((k,i)=>eq(t.legs[i].programs,ranked[i].slice(0,k).map(x=>x[0]))),'ranked selection identity');
 const legal=(i,k)=>k>=1&&k<mass[i].length&&mass[i][k]>=.4-EPS&&(k!==1||mass[i][1]>=single[n][0]-EPS&&(ranked[i][0][1]-(ranked[i][1]?.[1]??0))/100>=single[n][1]-EPS||d[i]===1&&k===1);
 const core=ranked.map((p,i)=>{let b=-Infinity,k0=1;for(let k=1;k<=p.length;k++){if(!legal(i,k)||k===1&&(mass[i][1]<single[n][0]-EPS||(p[0][1]-(p[1]?.[1]??0))/100<single[n][1]-EPS))continue;const v=k<p.length?(mass[i][k]-k/p.length)**2/(k*(p.length-k)):0;if(v>b+1e-12){b=v;k0=k;}}return d[i]===1?1:Math.min(d[i],Math.max(2,k0));});
 const unit=t.unit_cents,eff=(n===3?1:.5)*Math.pow(unit/100/(n===3?1:.5),.25);
 function metrics(ds){const coverage=ds.map((k,i)=>mass[i][k]),combinations=prod(ds),hit=prod(coverage),cost_cents=unit*combinations;return {depths:[...ds],coverage,combinations,cost_cents,hit,weakest:Math.min(...coverage),spread:Math.max(...coverage)-Math.min(...coverage),dollars_per_hit:cost_cents/100/hit,objective:Math.log(hit)-combinations*eff/scales[n],joint_single:prod(ds.map((k,i)=>k===1?coverage[i]:1))};}
 return {s,rr,t,n,ranked,mass,d,core,legal,metrics,base:metrics(d)};
}
function betterHit(a,b){return !b||a.hit>b.hit+EPS||Math.abs(a.hit-b.hit)<=EPS&&a.combinations<b.combinations;}
function betterBalance(a,b){return !b||a.weakest>b.weakest+EPS||Math.abs(a.weakest-b.weakest)<=EPS&&(a.hit>b.hit+EPS||Math.abs(a.hit-b.hit)<=EPS&&a.combinations<b.combinations);}
function dominance(a,b){return a.hit>=b.hit-EPS&&(a.hit>b.hit+EPS||a.combinations<b.combinations);}
function balance(a,b){return a.weakest>b.weakest+EPS&&a.spread<b.spread-EPS;}
function candidateEvidence(a,others){
 const {base,d,core,rr,ranked,mass}=a;let checked=0,fixedChecked=0,protectedChecked=0,broadBest=null,fixedBest=null,fixedBalanced=null,protectedBest=null,protectedBalanced=null,protectedObjective=null,selected=null;
 const shared=rr.map((r,i)=>Math.max(0,...others.filter(b=>b.rr.includes(r)).map(b=>b.d[b.rr.indexOf(r)])));
 const overlapLoss=q=>sum(q.depths.map((k,i)=>Math.max(0,mass[i][Math.min(d[i],shared[i])]-mass[i][Math.min(k,shared[i])])));
 const overlapGain=q=>sum(q.depths.map((k,i)=>Math.max(0,mass[i][Math.min(k,shared[i])]-mass[i][Math.min(d[i],shared[i])])));
 const qualifies=q=>dominance(q,base)||balance(q,base)&&q.dollars_per_hit<base.dollars_per_hit-EPS&&q.objective>base.objective+EPS;
 const choose=(q,b)=>!b||Number(dominance(q,base))>Number(dominance(b,base))||Number(dominance(q,base))===Number(dominance(b,base))&&(dominance(q,base)?betterHit(q,b):q.objective>b.objective+EPS||Math.abs(q.objective-b.objective)<=EPS&&betterBalance(q,b));
 function walk(i,ds,count){
  if(i===a.n){
   const q=a.metrics(ds),fixed=ds.every((k,j)=>(k===1)===(d[j]===1));
   // Exactly mirror V1 fixed-mask challenger, then independently expand the
   // legal single masks for comparison without silently creating a new single.
   if(fixed){fixedChecked++;if(!eq(ds,d)){if(dominance(q,base)&&betterHit(q,fixedBest))fixedBest=q;if(balance(q,base)&&(!fixedBalanced||q.hit>fixedBalanced.hit+EPS||Math.abs(q.hit-fixedBalanced.hit)<=EPS&&betterBalance(q,fixedBalanced)))fixedBalanced=q;}}
   if(!ds.every((k,j)=>a.legal(j,k))||a.n>=5&&q.joint_single<.4-EPS)return;
   checked++;if(betterHit(q,broadBest))broadBest=q;
   if(!fixed||ds.some((k,j)=>k<core[j]))return;
   protectedChecked++;if(betterHit(q,protectedBest))protectedBest=q;
   if(balance(q,base)&&betterBalance(q,protectedBalanced))protectedBalanced=q;
   if(!protectedObjective||q.objective>protectedObjective.objective+EPS)protectedObjective=q;
   // Preserve shared coverage unless the same rectangle gains at least as
   // much shared probability elsewhere, or dominates in total modeled hit.
   if(qualifies(q)&&!eq(ds,d)&&(overlapLoss(q)<=overlapGain(q)+EPS||dominance(q,base))&&choose(q,selected))selected=q;
   return;
  }
  for(let k=1;k<mass[i].length;k++)if(mass[i][k]>=.4-EPS&&count*k<=base.combinations)walk(i+1,[...ds,k],count*k);
 }
 walk(0,[],1);
 const final=selected??base, marginals=final.depths.map((k,i)=>({race:rr[i],old_depth:d[i],new_depth:k,core_depth:core[i],shared_depth:shared[i],old_coverage:base.coverage[i],new_coverage:final.coverage[i],last_selected:ranked[i][k-1][1]/100,next_omitted:(ranked[i][k]?.[1]??0)/100,removed:ranked[i].slice(k,d[i]).map(([program,pwin])=>({program,pwin})),added:ranked[i].slice(d[i],k).map(([program,pwin])=>({program,pwin}))}));
 return {key:sequenceKey(a.s),before:base,after:final,checked,fixedChecked,protectedChecked,fixedBest,fixedBalanced,broadBest,protectedBest,protectedBalanced,protectedObjective,shared_loss:overlapLoss(final),shared_gain:overlapGain(final),marginals,decision:selected?(dominance(final,base)?'DOMINANCE':'BALANCED_LOWER_COST_OBJECTIVE'):(fixedBest||fixedBalanced?'RETAIN_NUMERICAL_CORE_OR_COST_TRADEOFF':'RETAIN_NO_FIXED_MASK_CHALLENGER')};
}
export function challengeCard(sequences){
 need(Array.isArray(sequences)&&sequences.length>0,'empty menu');
 const aa=sequences.map(prep),seen=new Map(),menus=new Set();
 for(const a of aa){const key=sequenceKey(a.s);need(!menus.has(key),'duplicate menu');menus.add(key);for(let i=0;i<a.rr.length;i++){const r=a.rr[i];need(!seen.has(r)||eq(seen.get(r),a.ranked[i]),'shared field drift');seen.set(r,a.ranked[i]);}}
 const reports=aa.map((a,i)=>candidateEvidence(a,aa.filter((_,j)=>i!==j)));
 const output=aa.map((a,i)=>{
  const r=reports[i],s=structuredClone(a.s),t=s.tickets[0],q=r.after;
  const quality=sequenceQuality(a.rr.map((race_number,j)=>({race_number,entries:a.ranked[j].map(([program_number,p])=>({program_number,pwin:p/100}))})),{total_cents:q.cost_cents,hit_probability:q.hit});
  const label=rank[quality.classification]<rank[s.play_status]?quality.classification:s.play_status;
  r.sqr_score=quality.score;r.before_status=s.play_status;r.after_status=label;
  if(!eq(q.depths,a.d)){
   t.legs=t.legs.map((l,j)=>({...l,programs:a.ranked[j].slice(0,q.depths[j]).map(x=>x[0])}));t.combinations=q.combinations;t.total_cents=q.cost_cents;t.hit_rate_display=(q.hit*100).toFixed(1)+'%';s.hit_rate_display=t.hit_rate_display;
  }
  s.play_status=label;
  verifyFinishedSequence(s,a.s);assertTicketFloor(s);
  return s;
 });
 return {policy:CHALLENGE_POLICY,reports,sequences:output};
}
// Prospective review scope: legacy V1 receipts continue to replay exactly.
export const OPEN_CHALLENGE_POLICY='RR-PICK-CONSTRUCTION-CHALLENGE-V2-OPEN';
export const OPEN_CHALLENGE_SCOPE='OWNER_AUTHORIZED_UNSTARTED_PICK_ONLY';
export function challengeOpenCard(sequences,openIndices){
 const opened=new Set(openIndices);
 need(Array.isArray(openIndices)&&opened.size===openIndices.length&&[...opened].every(i=>Number.isInteger(i)&&i>=0&&i<sequences.length),'open index inventory');
 const legacy=challengeCard(sequences),aa=sequences.map(prep),reports=legacy.reports,output=legacy.sequences;
 for(const [i,a] of aa.entries()){
  const r=reports[i],base=a.base,old=a.s;
  const below=a.n>=5&&base.depths.some((d,j)=>d>1&&base.coverage[j]<.5-EPS);
  const floorOK=q=>a.n<5||q.depths.every((d,j)=>d===1||q.coverage[j]>=.5-EPS);
  const floorOptions={required:below,minimum:null,bestWithinBudget:null,bestHigherCost:null,disposition:'NOT_REQUIRED',tested:0};
  let chosen=r.after;
  if(below||!floorOK(chosen)){
   const lo=a.d.map((d,j)=>d===1?1:Math.max(a.core[j],2,a.mass[j].findIndex(v=>v>=.5-EPS)));
   need(lo.every((d,j)=>a.legal(j,d)),'minimum compliant core not legal');
   const min=a.metrics(lo);floorOptions.minimum=min;
   let best=null;
   // All same/lower-cost rectangles with the already approved single mask and core.
   function visit(j,ds,count){
    if(j===a.n){const q=a.metrics(ds);floorOptions.tested++;if(!best||q.objective>best.objective+EPS||Math.abs(q.objective-best.objective)<=EPS&&betterHit(q,best))best=q;return}
    for(let d=lo[j];d<=(a.d[j]===1?1:a.ranked[j].length);d++)if(count*d<=base.combinations&&a.legal(j,d))visit(j+1,[...ds,d],count*d);
   }visit(0,[],1);
   floorOptions.bestWithinBudget=best;
   // At higher cost only the minimum feasible rectangle is automatically considered.
   // A cost increase requires a genuine gain in the existing approved objective,
   // not a claim that coverage alone establishes profitability.
   if(best){chosen=best;floorOptions.disposition='COMPLIANT_SAME_OR_LOWER_BUDGET';}
   else if(min.objective>base.objective+EPS&&min.dollars_per_hit<=base.dollars_per_hit+EPS){chosen=min;floorOptions.bestHigherCost=min;floorOptions.disposition='MINIMUM_COMPLIANT_COST_OBJECTIVE_GAIN';}
   else{chosen=base;floorOptions.bestHigherCost=min;floorOptions.disposition='HOLD_NO_DEFENSIBLE_COMPLIANT_REFERENCE';}
  }
  r.open=opened.has(i);r.coverage_floor_review=floorOptions;
  if(!r.open){r.after=base;r.after_status=old.play_status;r.decision='PRESERVE_STARTED_OR_IMMINENT';output[i]=old;continue;}
  if(floorOptions.disposition==='HOLD_NO_DEFENSIBLE_COMPLIANT_REFERENCE'){
   r.after=base;r.after_status=old.play_status;r.decision='HOLD_NO_DEFENSIBLE_COMPLIANT_REFERENCE';output[i]=old;continue;
  }
  const s=structuredClone(old),t=s.tickets[0];
  if(!eq(chosen.depths,a.d)){
   t.legs=t.legs.map((l,j)=>({...l,programs:a.ranked[j].slice(0,chosen.depths[j]).map(x=>x[0])}));
   t.combinations=chosen.combinations;t.total_cents=chosen.cost_cents;t.hit_rate_display=(chosen.hit*100).toFixed(1)+'%';s.hit_rate_display=t.hit_rate_display;
   const q=sequenceQuality(a.rr.map((race_number,j)=>({race_number,entries:a.ranked[j].map(([program_number,p])=>({program_number,pwin:p/100}))})),{total_cents:chosen.cost_cents,hit_probability:chosen.hit});
   s.play_status=rank[q.classification]<rank[old.play_status]?q.classification:old.play_status;
   r.sqr_score=q.score;r.decision=below?floorOptions.disposition:r.decision;
  }else{s.play_status=old.play_status;}
  r.after=chosen;r.after_status=s.play_status;
  r.marginals=chosen.depths.map((d,j)=>({race:a.rr[j],old_depth:a.d[j],new_depth:d,core_depth:a.core[j],old_coverage:base.coverage[j],new_coverage:chosen.coverage[j],removed:a.ranked[j].slice(d,a.d[j]).map(([program,pwin])=>({program,pwin})),added:a.ranked[j].slice(a.d[j],d).map(([program,pwin])=>({program,pwin}))}));
  verifyFinishedSequence(s,old);assertTicketFloor(s);need(floorOK(chosen),'new ticket failed long sequence release coverage');output[i]=s;
 }
 return {policy:OPEN_CHALLENGE_POLICY,reports,sequences:output};
}
// Owner-authorized full-day display correction. Original issued bytes remain immutable.
export const DISPLAY_CHALLENGE_POLICY='RR-PICK-CONSTRUCTION-CHALLENGE-V3-DISPLAY';
export function challengeDisplayCard(sequences){
 const v=challengeOpenCard(sequences,sequences.map((_,i)=>i)),aa=sequences.map(prep);
 for(const [i,a] of aa.entries()){
  const r=v.reports[i];
  if(r.coverage_floor_review.disposition!=='HOLD_NO_DEFENSIBLE_COMPLIANT_REFERENCE')continue;
  const q=r.coverage_floor_review.minimum,s=structuredClone(a.s),t=s.tickets[0];
  need(q&&q.depths.every((k,j)=>k===1||q.coverage[j]>=.5-EPS),'no compliant internal reference');
  t.legs=t.legs.map((l,j)=>({...l,programs:a.ranked[j].slice(0,q.depths[j]).map(x=>x[0])}));
  t.combinations=q.combinations;t.total_cents=q.cost_cents;t.hit_rate_display=(q.hit*100).toFixed(1)+'%';s.hit_rate_display=t.hit_rate_display;s.play_status='PASS';
  r.after=q;r.after_status='PASS';r.decision='PASS_NO_DEFENSIBLE_BUDGET_REFERENCE';
  r.coverage_floor_review.disposition='PASS_NO_DEFENSIBLE_BUDGET_REFERENCE';
  r.marginals=q.depths.map((k,j)=>({race:a.rr[j],old_depth:a.d[j],new_depth:k,core_depth:a.core[j],old_coverage:a.base.coverage[j],new_coverage:q.coverage[j],removed:a.ranked[j].slice(k,a.d[j]).map(([program,pwin])=>({program,pwin})),added:a.ranked[j].slice(a.d[j],k).map(([program,pwin])=>({program,pwin}))}));
  verifyFinishedSequence(s,a.s);assertTicketFloor(s);v.sequences[i]=s;
 }
 for(const [i,a] of aa.entries()){const s=v.sequences[i],t=s.tickets[0];need(a.n<5||t.legs.every(l=>l.programs.length===1||sum(l.programs.map(k=>s.review_probabilities[String(l.race_number)][k]))>=50-EPS),'display coverage');}
 return {...v,policy:DISPLAY_CHALLENGE_POLICY};
}
// Customer delivery validates approved immutable output without enumerating
// ticket rectangles on every request. Full exhaustive replay remains required
// in the private publisher and archive re-release verifier.
export function verifyDisplayDelivery(parent,card,approval){
 need(approval.policy===DISPLAY_CHALLENGE_POLICY&&approval.scope===CHALLENGE_SCOPE&&parent.formula_version===card.formula_version,'display delivery authority');
 need(Array.isArray(approval.review)&&approval.review.length===parent.sequences.length&&card.sequences.length===parent.sequences.length,'display delivery review inventory');
 need(eq(approval.open_indices,parent.sequences.map((_,i)=>i)),'full-day inventory');
 const changed=[];
 for(let i=0;i<parent.sequences.length;i++){
  const p=parent.sequences[i],s=card.sequences[i],r=approval.review[i];
  verifyFinishedSequence(s,p);assertTicketFloor(s);
  const a=prep(p),t=s.tickets[0],q=a.metrics(t.legs.map(l=>l.programs.length));
  need(r.key===sequenceKey(p)&&eq(r.before,a.base)&&eq(r.after,q)&&r.before_status===p.play_status&&r.after_status===s.play_status,'approved metrics mismatch');
  need(t.role===a.t.role&&t.title===a.t.title&&t.unit_cents===a.t.unit_cents&&rank[s.play_status]<=rank[p.play_status],'display presentation or promotion');
  need(q.depths.every((k,j)=>k>=a.core[j]&&(k===1)===(a.d[j]===1)&&eq(t.legs[j].programs,a.ranked[j].slice(0,k).map(x=>x[0]))),'display core or selection');
  need(a.n<5||q.depths.every((k,j)=>k===1||q.coverage[j]>=.5-EPS),'display minimum coverage');
  if(q.combinations>a.base.combinations){
   if(r.decision==='PASS_NO_DEFENSIBLE_BUDGET_REFERENCE')need(s.play_status==='PASS'&&eq(q,r.coverage_floor_review.minimum),'rejected cost reference');
   else need(q.objective>a.base.objective+EPS&&q.dollars_per_hit<=a.base.dollars_per_hit+EPS,'cost increase not supported');
  }
  if(!eq(p,s))changed.push(i);
 }
 need(eq(changed,approval.updated_indices),'display changed inventory');
 return true;
}
export function verifyChallengeRevision(parent,card,approval){
 if(approval.policy===DISPLAY_CHALLENGE_POLICY){
  need(approval.scope===CHALLENGE_SCOPE&&parent.formula_version===card.formula_version,'display authority');
  const expected=challengeDisplayCard(parent.sequences);
  need(eq(expected.reports,approval.review)&&eq(expected.sequences,card.sequences),'display replay differs');
  const changed=parent.sequences.flatMap((q,i)=>eq(q,card.sequences[i])?[]:[i]);
  need(eq(changed,approval.updated_indices),'display changed inventory');
  return true;
 }
 if(approval.policy===OPEN_CHALLENGE_POLICY){
  need(approval.scope===OPEN_CHALLENGE_SCOPE&&parent.formula_version===card.formula_version,'open revision authority');
  const expected=challengeOpenCard(parent.sequences,approval.open_indices);
  need(eq(expected.reports,approval.review)&&eq(expected.sequences,card.sequences),'open challenge replay differs');
  const changed=parent.sequences.flatMap((q,i)=>eq(q,card.sequences[i])?[]:[i]);
  need(eq(changed,approval.updated_indices)&&changed.every(i=>approval.open_indices.includes(i)),'open changed inventory');
  return true;
 }
 need(approval.policy===CHALLENGE_POLICY&&approval.scope===CHALLENGE_SCOPE,'review authority');
 need(parent.formula_version===card.formula_version,'formula authority');
 need(Array.isArray(approval.review)&&approval.review.length===parent.sequences.length,'complete numerical review');
 const expected=challengeCard(parent.sequences);
 need(eq(expected.reports,approval.review),'independent numerical replay differs');
 need(eq(expected.sequences,card.sequences),'customer selections differ from reviewed output');
 const changed=parent.sequences.flatMap((q,i)=>eq(q,card.sequences[i])?[]:[i]);
 need(eq(changed,approval.updated_indices),'changed inventory');
 return true;
}

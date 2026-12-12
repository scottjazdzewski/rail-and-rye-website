import {assertLongSequenceReleaseFloor} from './pick-ticket-hard-floor.js';
import {verifyFamilyReview} from './pick-family-review.js';
import {sequenceRaceNumbers,sequenceMenu,virtualSequence} from './pick-sequence-legs.js';
// Independent finished-ticket QA. No TRI scoring or production selection generator.
import {verifyFinishedSequence} from './finished-pick-delivery.js';
export const PICK_QUALITY_POLICY='RR-PICK-1.1-QUALITY-2026-12-05';
export const CORE_PASS_POLICY='RR-PICK-1.1-CORE-PASS-2026-12-06';
export const isPickQualityPolicy=p=>p===PICK_QUALITY_POLICY||p===CORE_PASS_POLICY;
export const qualityPolicyForDate=date=>date>='2026-12-07'?CORE_PASS_POLICY:PICK_QUALITY_POLICY;
export const QUALITY_START='2026-12-06';
export const requiresPickQuality=date=>typeof date==='string'&&date>=QUALITY_START;
const need=(ok,m)=>{if(!ok)throw Error('PICK_QUALITY: '+m)};
const EPS=1e-10,scale={3:15,4:30,5:60,6:120},single={3:[.50,.12],4:[.55,.15],5:[.60,.20],6:[.60,.20]};
const coreSingle={3:[.40,.12],4:[.45,.15],5:[.50,.20],6:[.50,.20]};
const efficiencyRef={3:9.5192/.2598,4:19.2308/.156,5:37/.0828,6:72/.094};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const menu=sequenceMenu;
const ranked=p=>Object.entries(p).sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:a[0]>b[0]?1:0));
function legOptions(p,n,min,rule=single){
 const r=ranked(p),out=[];let mass=0;
 for(let k=1;k<=r.length;k++){
  mass+=r[k-1][1]/100;
  if(k<min||mass<.4-EPS||k===1&&(mass<rule[n][0]-EPS||mass-(r[1]?.[1]??0)/100<rule[n][1]-EPS))continue;
  out.push({k,h:mass});
 }return out;
}
// Independent numeric frontier: retain highest hit probability for each exact
// combination count and single mask. Does not generate or return horse selections.
function frontier(s,mins,rule=single,maxs=null){
 const rr=sequenceRaceNumbers(s),n=rr.length,opts=mins.map((m,i)=>legOptions(s.review_probabilities[String(rr[i])],n,m,rule).filter(o=>!maxs||o.k<=maxs[i])),best=new Map();
 for(let mask=0;mask<2**n;mask++){
  let joint=1,ok=true;
  const chosen=opts.map((a,i)=>a.filter(o=>(o.k===1)===Boolean(mask&(1<<i))));
  for(let i=0;i<n;i++){if(!chosen[i].length){ok=false;break;}if(mask&(1<<i))joint*=chosen[i][0].h;}
  if(!ok||n>=5&&joint<.4-EPS)continue;
  let dp=new Map([[1,1]]);
  for(const a of chosen){const next=new Map();for(const [N,H] of dp)for(const o of a){const k=N*o.k,h=H*o.h;if(h>(next.get(k)??-1))next.set(k,h);}dp=next;}
  for(const [N,H] of dp)if(H>(best.get(N)??-1))best.set(N,H);
 }
 need(best.size>0,'no admissible frontier');return best;
}
export const EFFICIENCY_POLICY='RR-PICK-EFFICIENCY-2026-12-08';
export const requiresEfficiency=date=>typeof date==='string'&&date>='2026-12-08';
// Explicit official legs use a local ordinal coordinate solely for the legacy
// per-pool numeric QA. No intervening race is included, and actual identities
// are retained in the canonical source and customer packet.
function splitExplicit(sequences,audit){
 need(Array.isArray(audit)&&audit.length===sequences.length,'explicit review inventory');
 const ordinary=[],ordinaryAudit=[],explicit=[],fields=new Map(),menus=new Set();
 for(const [i,s] of sequences.entries()){
  verifyFinishedSequence(s,s);const k=JSON.stringify(menu(s));need(!menus.has(k),'duplicate official menu');menus.add(k);
  for(const f of s.race_fields){const p=ranked(s.review_probabilities[String(f.race_number)]);need(!fields.has(f.race_number)||same(fields.get(f.race_number),p),'explicit pool field drift');fields.set(f.race_number,p);}
  if(s.leg_races===undefined){ordinary.push(s);ordinaryAudit.push(audit[i]);continue;}
  const w=audit[i];need(w?.explicit_leg_policy==='RR-PICK-EXPLICIT-LEGS-V1'&&same(w.actual_legs,sequenceRaceNumbers(s))&&same(w.menu,menu(s))&&w.explicit_leg_audit,'explicit pool receipt');
  explicit.push({actual:s,virtual:virtualSequence(s),audit:w.explicit_leg_audit});
 }
 return {ordinary,ordinaryAudit,explicit};
}
export function verifyQualityTrack(sequences,audit,policy=PICK_QUALITY_POLICY,date=null){
 if(sequences?.some(s=>s.leg_races!==undefined)){
  need(policy===CORE_PASS_POLICY&&date>='2026-12-10','explicit pools prospective only');
  const x=splitExplicit(sequences,audit);if(x.ordinary.length)verifyQualityTrack(x.ordinary,x.ordinaryAudit,policy,date);
  for(const q of x.explicit)verifyQualityTrack([q.virtual],[q.audit],policy,date);
  return {sequences:sequences.length,explicit_pools:x.explicit.length};
 }
 if(audit?.some(a=>a?.whole_sequence)){
  need(policy===CORE_PASS_POLICY&&date>='2026-12-10'&&audit.length===sequences.length&&audit.every(a=>a.whole_sequence?.version===WHOLE_SEQUENCE_REVISION_POLICY&&a.whole_sequence.baseline_sequence&&a.whole_sequence.baseline_audit&&!a.whole_sequence.baseline_audit.whole_sequence),'whole sequence prospective inventory');
  const parents=audit.map(a=>a.whole_sequence.baseline_sequence),baselines=audit.map(a=>a.whole_sequence.baseline_audit);
  verifyQualityTrack(parents,baselines,policy,date);
  let refined=0;for(const [i,s] of sequences.entries()){
   const a=audit[i],w=a.whole_sequence,t=s.tickets[0],r=verifyWholeSequenceRevision(parents[i],s),caps=parents[i].tickets[0].legs.map((l,j)=>l.programs.length===1?1:s.race_fields[j].programs.length);
   need(same(a.menu,menu(s))&&same(a.minimum_depths,r.floors)&&same(w.max_depths,caps)&&same(a.depths,t.legs.map(l=>l.programs.length))&&a.combinations===r.N&&a.cost_cents===t.total_cents&&Math.abs(a.hit-r.H)<EPS&&w.baseline_combinations===r.oldN&&Math.abs(w.baseline_hit-r.oldH)<EPS&&Math.abs(w.objective_gain-r.objective_gain)<EPS,'whole sequence audit binding');
   refined+=Number(r.objective_gain>1e-12);
  }return {sequences:sequences.length,whole_sequence_policy:WHOLE_SEQUENCE_REVISION_POLICY,refined};
 }
 if(policy===CORE_PASS_POLICY){
  const hasModifier=Array.isArray(audit)&&audit.some(a=>a?.efficiency);
  need(!hasModifier||date===null||requiresEfficiency(date),'prospective efficiency only');
  return requiresEfficiency(date)||hasModifier?verifyEfficiencyTrack(sequences,audit):verifyCorePassTrack(sequences,audit);
 }
 need(policy===PICK_QUALITY_POLICY,'unknown quality policy');
 need(Array.isArray(sequences)&&sequences.length>0&&Array.isArray(audit)&&audit.length===sequences.length,'every sequence requires private QA record');
 const refs=new Map(),fields=new Map(),seen=new Set();
 for(const s of sequences){
  verifyFinishedSequence(s,s);const n=s.end_race-s.start_race+1,k=JSON.stringify(menu(s));need(!seen.has(k)&&[3,4,5,6].includes(n),'menu duplicate');seen.add(k);
  for(const l of s.tickets[0].legs){const p=s.review_probabilities[String(l.race_number)],r=ranked(p);need(same(l.programs,r.slice(0,l.programs.length).map(x=>x[0])),'ranked horse fidelity');
   const prior=fields.get(l.race_number);need(!prior||same(prior,r),'full race field drift');fields.set(l.race_number,r);
   if(n===3)refs.set(l.race_number,Math.max(refs.get(l.race_number)??0,l.programs.length));
  }
 }
 let omissions=0;
 for(const [i,s] of sequences.entries()){
  const a=audit[i],t=s.tickets[0],n=s.end_race-s.start_race+1;
  const N=t.combinations,H=t.legs.reduce((h,l)=>h*l.programs.reduce((v,p)=>v+s.review_probabilities[String(l.race_number)][p]/100,0),1);
  need(a&&same(a.menu,menu(s))&&a.combinations===N&&a.cost_cents===t.total_cents&&Math.abs(a.hit-H)<EPS&&same(a.depths,t.legs.map(l=>l.programs.length)),'audit math mismatch');
  const ref=t.legs.map(l=>n===3?0:refs.get(l.race_number)??0),mins=a.minimum_depths;
  // P3s may reference prior P3s in private construction. Recompute their
  // continuity against earlier P3s in chronological menu order separately.
  const earlier=sequences.filter(q=>q.end_race-q.start_race===2&&(q.start_race<s.start_race||q.start_race===s.start_race&&sequences.indexOf(q)<i));
  if(n===3)for(let j=0;j<n;j++)ref[j]=Math.max(0,...earlier.flatMap(q=>q.tickets[0].legs.filter(l=>l.race_number===s.start_race+j).map(l=>l.programs.length)));
  need(same(a.reference_depths,ref)&&Array.isArray(mins)&&mins.length===n&&mins.every((v,j)=>Number.isSafeInteger(v)&&v>=Math.max(1,Math.min(2,ref[j]))&&v<=Math.max(1,ref[j])),'core reference constraints');
  let joint=1;for(const [j,l] of t.legs.entries()){
   const opts=legOptions(s.review_probabilities[String(l.race_number)],n,mins[j]);const o=opts.find(o=>o.k===l.programs.length);need(o,'weak single or insufficient leg coverage');if(o.k===1)joint*=o.h;
  }need(n<5||joint>=.4-EPS,'compound single risk');
  const effective=(n===3?1:.5)*Math.pow(t.unit_cents/100/(n===3?1:.5),.25),objective=(k,h)=>Math.log(h)-k*effective/scale[n];
  const f=frontier(s,mins),best=Math.max(...[...f].map(([k,h])=>objective(k,h)));
  need(Math.abs((f.get(N)??-1)-H)<EPS&&objective(N,H)>=best-EPS,'not whole-sequence optimal');
  need(Array.isArray(a.omissions),'omission evidence missing');let count=0;
  for(let j=0;j<n;j++)if(t.legs[j].programs.length<ref[j]){
   const trial=[...mins];trial[j]=ref[j];const alternative=[...frontier(s,trial)].filter(([k])=>k<=N).sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0],x=a.omissions.find(v=>v.race===s.start_race+j);
   need(x&&alternative&&H>alternative[1]+EPS&&Math.abs(x.keep_hit-alternative[1])<EPS&&x.keep_combinations<=N&&x.chosen_combinations===N&&Math.abs(x.chosen_hit-H)<EPS,'unjustified shorter-sequence omission');count++;
  }need(a.omissions.length===count,'omission audit inventory');omissions+=count;
 }
 return {sequences:sequences.length,omissions};
}

/* Independent numeric QA of finished private output. No horse selections generated. */
function verifyCorePassTrack(sequences,audit){
 need(Array.isArray(sequences)&&sequences.length>0&&Array.isArray(audit)&&audit.length===sequences.length,'full correction audit inventory');
 const p3=new Map(),fields=new Map(),menus=new Set(),rank={PASS:0,CONDITIONAL:1,PLAY:2};
 for(const s of sequences){
  verifyFinishedSequence(s,s);
  const id=JSON.stringify(menu(s)),n=s.end_race-s.start_race+1;need(!menus.has(id)&&[3,4,5,6].includes(n),'menu inventory');menus.add(id);
  for(const l of s.tickets[0].legs){const r=ranked(s.review_probabilities[String(l.race_number)]);need(same(l.programs,r.slice(0,l.programs.length).map(x=>x[0])),'ranked prefix');
   need(!fields.has(l.race_number)||same(fields.get(l.race_number),r),'field drift');fields.set(l.race_number,r);
   if(n===3)p3.set(l.race_number,Math.max(p3.get(l.race_number)??0,l.programs.length));
  }
 }
 let omissions=0;
 for(const [i,s] of sequences.entries()){
  const a=audit[i],t=s.tickets[0],n=t.legs.length,N=t.combinations,ps=t.legs.map(l=>s.review_probabilities[String(l.race_number)]),depths=t.legs.map(l=>l.programs.length),H=t.legs.reduce((h,l,j)=>h*l.programs.reduce((v,k)=>v+ps[j][k],0)/100,1);
  need(a&&same(a.menu,menu(s))&&a.combinations===N&&a.cost_cents===t.total_cents&&Math.abs(a.hit-H)<EPS&&same(a.depths,depths),'audit math');
  const ref=t.legs.map(l=>n===3?Math.max(0,...sequences.filter((q,j)=>q.end_race-q.start_race===2&&(q.start_race<s.start_race||q.start_race===s.start_race&&j<i)).flatMap(q=>q.tickets[0].legs.filter(x=>x.race_number===l.race_number).map(x=>x.programs.length))):p3.get(l.race_number)??0);
  const core=ps.map(p=>{const m=Object.keys(p).length,opts=legOptions(p,n,1,coreSingle),scores=opts.map(({k,h})=>({k,v:k<m?(h-k/m)**2/(k*(m-k)):0})),mx=Math.max(...scores.map(x=>x.v));return scores.find(x=>x.v>=mx-1e-12).k;});
  const mins=a.minimum_depths;
  need(same(a.reference_depths,ref)&&same(a.core_depths,core)&&Array.isArray(mins)&&mins.length===n&&mins.every((v,j)=>Number.isSafeInteger(v)&&v>=Math.max(core[j],Math.min(2,ref[j]))&&v<=Math.max(core[j],ref[j],1)),'protected core/ref minima');
  let joint=1;
  for(let j=0;j<n;j++){const o=legOptions(ps[j],n,mins[j],coreSingle).find(x=>x.k===depths[j]);need(o,'weak single or omitted contender');if(o.k===1)joint*=o.h;}
  need(n<5||joint>=.4-EPS,'compound single risk');
  const eff=(n===3?1:.5)*Math.pow(t.unit_cents/100/(n===3?1:.5),.25),obj=(k,h)=>Math.log(h)-k*eff/scale[n],f=frontier(s,mins,coreSingle);
  need(Math.abs((f.get(N)??-1)-H)<EPS&&obj(N,H)>=Math.max(...[...f].map(([k,h])=>obj(k,h)))-EPS,'whole sequence frontier');
  const un=frontier(s,ref.map(k=>Math.min(2,k)||1),coreSingle),best=[...un].sort((a,b)=>obj(b[0],b[1])-obj(a[0],a[1])||a[0]-b[0])[0];
  need(best&&a.unprotected_combinations===best[0]&&Math.abs(a.unprotected_hit-best[1])<EPS&&Math.abs(a.dollars_per_hit-t.total_cents/100/H)<1e-8*Math.max(1,a.dollars_per_hit)&&Math.abs(a.existing_efficiency_reference-efficiencyRef[n])<EPS,'cost efficiency audit');
  const clamp=x=>Math.max(0,Math.min(100,x)),r=ps.map(p=>ranked(p).map(x=>x[1]/100)),mean=x=>x.reduce((a,b)=>a+b,0)/x.length;
  const sq=(25*mean(r.map(p=>clamp(100*(p[0]-(p[1]??0))/.25)))+25*100*efficiencyRef[n]/(efficiencyRef[n]+t.total_cents/100/H)+20*clamp(100*Math.exp(mean(r.map(p=>Math.log(p.slice(0,3).reduce((a,b)=>a+b,0))))))+15*clamp(100*Math.max(...r.map(p=>p[0]))/.55))/85;
  need(rank[s.play_status]<=(sq>=65?2:sq>=50?1:0),'classification not supported');
  need(s.play_status!=='CONDITIONAL'||N<=best[0]||t.total_cents/100/H<=efficiencyRef[n]+EPS,'inefficient protected conditional');
  let count=0;
  for(let j=0;j<n;j++)if(depths[j]<ref[j]){
   const trial=[...mins];trial[j]=ref[j];const alt=[...frontier(s,trial,coreSingle)].filter(([k])=>k<=N).sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0],x=a.omissions?.find(v=>v.race===s.start_race+j);
   need(x&&alt&&H>alt[1]+1e-12&&Math.abs(x.keep_hit-alt[1])<EPS&&x.keep_combinations===alt[0]&&x.chosen_combinations===N&&Math.abs(x.chosen_hit-H)<EPS,'unjustified P3 omission');count++;
  }
  need(Array.isArray(a.omissions)&&a.omissions.length===count,'P3 omission inventory');omissions+=count;
  if(s.play_status!=='PASS')for(const short of sequences){
   if(short.play_status==='PASS'||short.end_race-short.start_race+1>=n)continue;
   for(let race=Math.max(short.start_race,s.start_race);race<=Math.min(short.end_race,s.end_race);race++){
    const j=race-s.start_race,k=short.tickets[0].legs[race-short.start_race].programs.length;
    if(depths[j]>=k)continue;
    const trial=[...mins];trial[j]=Math.max(trial[j],k);const alt=[...frontier(s,trial,coreSingle)].filter(([k])=>k<=N).sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0];
    need(alt&&H>alt[1]+1e-12,'unjustified recommended shorter-sequence omission');omissions++;
   }
  }
 }
 return {sequences:sequences.length,omissions};
}

// Validate the frozen core-pass baseline and then independently check a bounded
// cost/coverage refinement. No scoring or selection generation on the receiver.
function verifyEfficiencyTrack(sequences,audit){
 need(Array.isArray(sequences)&&sequences.length&&Array.isArray(audit)&&audit.length===sequences.length,'efficiency inventory');
 const baseline=[],baseAudit=[];
 for(const [i,s] of sequences.entries()){
  const a=audit[i],n=s.end_race-s.start_race+1,e=a?.efficiency;
  if(n===3){need(!e,'Pick 3 unchanged by efficiency modifier');baseline.push(s);baseAudit.push(a);continue}
  need([4,5,6].includes(n)&&e?.version===EFFICIENCY_POLICY&&e.retention===.75&&e.elasticity===.65&&e.baseline_sequence&&e.baseline_audit&&!e.baseline_audit.efficiency,'missing efficiency baseline');
  verifyFinishedSequence(s,e.baseline_sequence);
  baseline.push(e.baseline_sequence);baseAudit.push(e.baseline_audit);
 }
 const verified=verifyCorePassTrack(baseline,baseAudit);
 let refined=0;
 for(const [i,s] of sequences.entries()){
  const n=s.end_race-s.start_race+1;if(n===3)continue;
  const a=audit[i],e=a.efficiency,b=baseline[i],ba=baseAudit[i],t=s.tickets[0],bt=b.tickets[0];
  const maxs=bt.legs.map(l=>l.programs.length),mins=maxs.map((k,j)=>k>1?Math.min(k,Math.max(2,ba.core_depths[j])):1);
  const depths=t.legs.map(l=>l.programs.length),N=t.combinations,H=t.legs.reduce((h,l)=>h*l.programs.reduce((v,k)=>v+s.review_probabilities[String(l.race_number)][k],0)/100,1);
  need(same(e.max_depths,maxs)&&same(a.minimum_depths,mins)&&same(a.depths,depths)&&same(a.menu,menu(s))&&a.combinations===N&&a.cost_cents===t.total_cents&&Math.abs(a.hit-H)<EPS,'refinement audit arithmetic');
  need(t.legs.every((l,j)=>depths[j]>=mins[j]&&depths[j]<=maxs[j]&&same(l.programs,bt.legs[j].programs.slice(0,depths[j]))),'core or single preservation');
  need(s.play_status===b.play_status,'refinement classification drift');
  const oldN=bt.combinations,oldH=ba.hit,ratio=H/oldH,obj=(k,h)=>Math.log(h/oldH)-.65*Math.log(k/oldN);
  need(Number.isFinite(e.coverage_retained)&&Number.isFinite(e.objective_improvement)&&Math.abs(e.coverage_retained-ratio)<EPS&&Math.abs(e.objective_improvement-obj(N,H))<EPS&&ratio>=.75-1e-12&&N<=oldN,'coverage retention or cost');
  const f=frontier(s,mins,coreSingle,maxs),eligible=[...f].filter(([k,h])=>h>=.75*oldH-1e-12);
  need(eligible.length&&Math.abs((f.get(N)??-1)-H)<EPS&&obj(N,H)>=Math.max(...eligible.map(([k,h])=>obj(k,h)))-EPS,'not approved bounded efficiency optimum');
  if(N<oldN)refined++;
 }
 return {...verified,efficiency_policy:EFFICIENCY_POLICY,refined};
}

/* Mandatory independent review evidence, separate from protected-core optimizer.
   Numeric comparisons are verified, not used to construct horse selections.
   Signed private packets must contain an explicit completed decision for every
   sequence, including PASS. No changes to the frozen construction policy. */
export const EVERY_TICKET_REVIEW='RR-EVERY-TICKET-REVIEW-2026-12-07';
export const requiresEveryTicketReview=date=>typeof date==='string'&&date>='2026-12-07';
export function verifyReasonablenessTrack(sequences,audit,date){
 if(!requiresEveryTicketReview(date))return {required:false};
 if(sequences?.some(s=>s.leg_races!==undefined)){
  const x=splitExplicit(sequences,audit);if(x.ordinary.length)verifyReasonablenessTrack(x.ordinary,x.ordinaryAudit,date);
  for(const q of x.explicit)verifyReasonablenessTrack([q.virtual],[q.audit],date);
  return {required:true,sequences:sequences.length,explicit_pools:x.explicit.length};
 }
 if(audit?.some(a=>a?.whole_sequence)){
  need(date>='2026-12-10'&&audit.every(a=>a.whole_sequence?.version===WHOLE_SEQUENCE_REVISION_POLICY),'whole review scope');
  verifyQualityTrack(sequences,audit,CORE_PASS_POLICY,date);
  verifyReasonablenessTrack(audit.map(a=>a.whole_sequence.baseline_sequence),audit.map(a=>a.whole_sequence.baseline_audit),date);
 }
 need(Array.isArray(sequences)&&sequences.length>0&&Array.isArray(audit)&&sequences.length===audit.length,'reasonableness review inventory');
 const close=(a,b)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<EPS;
 const justification=v=>typeof v==='string'&&v.trim().length>=20&&!/^(?:review required|not reviewed|all rules pass|rules pass|n\/a|approved)\b/i.test(v.trim());
 const verifyAlternative=(x,expected,s,n,mins,maxs=null)=>{
  if(!expected){need(x===null,'unexpected alternative');return}
  need(x&&x.combinations===expected[0]&&x.cost_cents===expected[0]*s.tickets[0].unit_cents&&close(x.hit,expected[1])&&Array.isArray(x.programs)&&x.programs.length===n,'alternative arithmetic');
  let N=1,H=1,joint=1;
  for(let j=0;j<n;j++){const p=s.review_probabilities[String(sequenceRaceNumbers(s)[j])],r=ranked(p),k=x.programs[j].length,o=legOptions(p,n,mins[j],coreSingle).find(y=>y.k===k);need(o&&(!maxs||k<=maxs[j])&&same(x.programs[j],r.slice(0,k).map(y=>y[0])),'alternative prefix/eligibility');N*=k;H*=o.h;if(k===1)joint*=o.h;}
  need(N===expected[0]&&close(H,expected[1])&&(n<5||joint>=.4-EPS),'alternative path mismatch');
 };
 const pickBest=(f,N,strict=false)=>[...f].filter(([k])=>strict?k<N:k<=N).sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0];
 for(const [i,s] of sequences.entries()){
  verifyFinishedSequence(s,s);
  const a=audit[i],v=a?.reasonableness,t=s.tickets[0],n=t.legs.length,N=t.combinations,u=t.unit_cents;
  need(v?.version===EVERY_TICKET_REVIEW&&same(v.menu,menu(s))&&same(v.programs,t.legs.map(l=>l.programs))&&v.status===s.play_status&&v.combinations===N&&v.cost_cents===N*u,'missing or stale final ticket review');
  need(['RETAIN','REFINE'].includes(v.decision)&&justification(v.rationale),'unresolved independent ticket decision');
  const ps=t.legs.map(l=>s.review_probabilities[String(l.race_number)]),q=t.legs.map((l,j)=>l.programs.reduce((h,k)=>h+ps[j][k]/100,0)),H=q.reduce((a,b)=>a*b,1);
  need(close(v.hit,H)&&close(v.weakest_coverage,Math.min(...q))&&Array.isArray(v.legs)&&v.legs.length===n,'review coverage mismatch');
  for(let j=0;j<n;j++){
   const l=t.legs[j],r=ranked(ps[j]),k=l.programs.length,w=v.legs[j],step=N/k,other=q.reduce((h,x,z)=>z===j?h:h*x,1);
   need(w&&w.race===l.race_number&&w.depth===k&&w.field_size===r.length&&close(w.coverage,q[j])&&justification(w.rationale),'missing leg-specific review');
   const impact=(x,p)=>{if(!p){need(x===null,'unexpected marginal');return}need(x&&x.program===p[0]&&close(x.pwin,p[1]/100)&&x.combinations===step&&x.cost_cents===step*u&&close(x.hit_delta,p[1]/100*other),'marginal arithmetic')};
   impact(w.trim,k>1?r[k-1]:null);impact(w.add,k<r.length?r[k]:null);
  }
  const mins=a.minimum_depths,wide=Array(n).fill(1),whole=a.whole_sequence,e=!whole&&requiresEfficiency(date)&&n>3?a.efficiency:null,maxs=whole?.max_depths??e?.max_depths??null;
  need(whole?.version===WHOLE_SEQUENCE_REVISION_POLICY||!requiresEfficiency(date)||n===3||e?.version===EFFICIENCY_POLICY,'missing final efficiency review');
  const f=frontier(s,mins,coreSingle,maxs),g=frontier(s,wide,coreSingle),eff=(n===3?1:.5)*Math.pow(u/100/(n===3?1:.5),.25),obj=([k,h])=>Math.log(h)-k*eff/scale[n];
  const protectedF=e?new Map([...f].filter(([k,h])=>h>=.75*e.baseline_audit.hit-1e-12)):f;
  const pAt=pickBest(protectedF,N),pBelow=pickBest(protectedF,N,true),gAt=pickBest(g,N),gBelow=pickBest(g,N,true),gObj=[...g].sort((a,b)=>obj(b)-obj(a)||a[0]-b[0])[0];
  for(const [x,expected,m,cap] of [[v.protected_at_budget,pAt,mins,maxs],[v.protected_cheaper,pBelow,mins,maxs],[v.broad_at_budget,gAt,wide,null],[v.broad_cheaper,gBelow,wide,null],[v.broad_objective_best,gObj,wide,null]])verifyAlternative(x,expected,s,n,m,cap);
  // The approved protected policy must never silently issue a dominated result.
  need(!(pAt&&pAt[1]>H+EPS)&&!(pBelow&&pBelow[1]>=H-EPS),'dominated under approved constraints');
  const flags=[];
  if(gAt&&gAt[1]>H+EPS)flags.push('BROADER_LEGAL_FRONTIER_IMPROVES_HIT_AT_NO_GREATER_COST');
  if(gBelow&&gBelow[1]>=H-EPS)flags.push('BROADER_LEGAL_FRONTIER_HAS_CHEAPER_COMPARABLE_HIT');
  if(gObj[0]<N)flags.push('LOWER_COST_EXISTING_OBJECTIVE_WITHOUT_CORE_PROTECTION');
  need(same(v.flags,flags),'unreported construction tradeoff');
 }
 return {required:true,sequences:sequences.length};
}


// Dec 9 owner-authorized whole-sequence revision: independently check a private
// finished rectangle against the exact issued parent and complete ranked field.
// Existing singles and natural cores remain; no inherited cross-wager tail minima.
export const WHOLE_SEQUENCE_REVISION_POLICY='RR-PICK-WHOLE-SEQUENCE-2026-12-09';
export function verifyWholeSequenceRevision(parent,next){
 verifyFinishedSequence(next,parent);
 const old=parent.tickets[0],t=next.tickets[0],n=t.legs.length,rank={PASS:0,CONDITIONAL:1,PLAY:2};
 need(rank[next.play_status]<=rank[parent.play_status]&&t.title===old.title&&t.role===old.role,'whole-sequence status or title changed');
 const ps=t.legs.map(l=>next.review_probabilities[String(l.race_number)]);
 const depths=old.legs.map(l=>l.programs.length);
 const mins=ps.map((p,j)=>{
  if(depths[j]===1)return 1;
  const m=Object.keys(p).length,opts=legOptions(p,n,1,coreSingle),scores=opts.map(({k,h})=>({k,v:k<m?(h-k/m)**2/(k*(m-k)):0})),mx=Math.max(...scores.map(x=>x.v));
  return Math.max(2,scores.find(x=>x.v>=mx-1e-12).k);
 });
 const caps=ps.map((p,j)=>depths[j]===1?1:Object.keys(p).length);
 const hit=x=>x.legs.reduce((h,l,j)=>h*l.programs.reduce((v,p)=>v+ps[j][p]/100,0),1);
 const H=hit(t),oldH=hit(old),N=t.combinations,oldN=old.combinations,eff=(n===3?1:.5)*Math.pow(t.unit_cents/100/(n===3?1:.5),.25),obj=(k,h)=>Math.log(h)-k*eff/scale[n];
 let joint=1;
 for(const [j,l] of t.legs.entries()){
  const k=l.programs.length,r=ranked(ps[j]),o=legOptions(ps[j],n,1,coreSingle).find(x=>x.k===k);
  need(o&&same(l.programs,r.slice(0,k).map(x=>x[0])),'whole-sequence ranked field or coverage');
  need(depths[j]===1?k===1:k>=2,'existing single mask changed');
  if(k===1)joint*=o.h;
 }
 need(n<5||joint>=.4-EPS,'whole-sequence compound single risk');
 const eligible=[...frontier(next,mins,coreSingle,caps)].filter(([k])=>k<=oldN);
 const best=Math.max(obj(oldN,oldH),...eligible.map(([k,h])=>obj(k,h)));
 need(N<=oldN&&obj(N,H)>=best-EPS,'whole-sequence objective not optimal');
 const unchanged=same(old.legs,t.legs);
 if(!unchanged)need(t.legs.every((l,j)=>l.programs.length>=mins[j]&&l.programs.length<=caps[j])&&eligible.some(([k,h])=>k===N&&Math.abs(h-H)<EPS)&&obj(N,H)>obj(oldN,oldH)+1e-12,'whole-sequence core or improvement');
 return {oldN,N,oldH,H,objective_gain:obj(N,H)-obj(oldN,oldH),floors:mins};
}

// CANON LAW — production-facing gate, never used to certify a diagnostic or
// intermediate baseline. Historical numeric validators remain available for replay.
export const FINAL_PICK_REVIEW_POLICY='RR-PICK-CANON-FINAL-2026-12-10';
export const requiresFinalTicketReview=date=>typeof date==='string'&&date>='2026-12-10';
function verifyLegacyFinalPickRelease(sequences,audit,policy,date){
 if(!requiresFinalTicketReview(date)){
  if(isPickQualityPolicy(policy))verifyQualityTrack(sequences,audit,policy,date);
  return verifyReasonablenessTrack(sequences,audit,date);
 }
 need(policy===CORE_PASS_POLICY&&Array.isArray(sequences)&&sequences.length>0&&Array.isArray(audit)&&audit.length===sequences.length,'CANON: complete final ticket review required');
 let refined=0;
 for(const [i,s] of sequences.entries()){
  const a=audit[i],explicit=s.leg_races!==undefined;
  const v=explicit?virtualSequence(s):s,record=explicit?a?.explicit_leg_audit:a;
  if(explicit)need(a?.explicit_leg_policy==='RR-PICK-EXPLICIT-LEGS-V1'&&same(a.actual_legs,sequenceRaceNumbers(s))&&same(a.menu,menu(s))&&typeof a.source_wager_text_sha256==='string'&&/^[a-f0-9]{64}$/.test(a.source_wager_text_sha256),'CANON: named pool review identity');
  const w=record?.whole_sequence;
  // A separately constructed named pool may have no refinement witness only
  // if an independent whole-sequence optimization proves its current ticket
  // already optimal. This is a numerical proof, not an approval flag.
  need(w?.version===WHOLE_SEQUENCE_REVISION_POLICY||explicit&&!w,'CANON: intermediate baseline prohibited');
  const r=verifyWholeSequenceRevision(w?.baseline_sequence??v,v);
  const changed=r.objective_gain>1e-12;
  need(record?.reasonableness?.decision===(changed?'REFINE':'RETAIN'),'CANON: final decision contradicts actual improvement');
  if(changed)refined++;
 }
 verifyQualityTrack(sequences,audit,policy,date);
 verifyReasonablenessTrack(sequences,audit,date);
 return {required:true,policy:FINAL_PICK_REVIEW_POLICY,sequences:sequences.length,refined};
}

// Existing issued editions remain readable. New productions must include a completed family witness.
export function verifyFinalPickRelease(sequences,audit,policy,date,options={}){
 assertLongSequenceReleaseFloor(sequences,date);
 const family=audit?.[0]?.family_review;
 if(!family){need(!options.requireFamily&&date<'2026-12-12','FAMILY: complete final overlapping-ticket review required');return verifyLegacyFinalPickRelease(sequences,audit,policy,date);}
 need(Array.isArray(family.baseline_sequences)&&family.baseline_sequences.length===sequences.length&&audit.slice(1).every(a=>!a.family_review),'FAMILY: exact reviewed baseline required');
 const legacy=verifyLegacyFinalPickRelease(family.baseline_sequences,audit,policy,date);
 const verified=verifyFamilyReview(sequences,family,{baseline:family.baseline_sequences,previous:options.previous??null,requireSingleReview:options.requireSingleReview??date>='2026-12-12',confidenceByRunner:options.confidenceByRunner??null,requireConfidence:options.requireConfidence===true,allowNewSingleExceptions:date>='2026-12-10'});
 return {...legacy,family:verified};
}

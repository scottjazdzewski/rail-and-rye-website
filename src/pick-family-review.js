// Independent verification of finished Pick products. No model inputs or selection constructor.
import {sequenceRaceNumbers,sequenceKey} from './pick-sequence-legs.js';
import {verifyFinishedSequence} from './finished-pick-delivery.js';
export const FAMILY_POLICY='RR-PICK-FAMILY-REVIEW-V1';
export const SINGLE_EXCEPTION_POLICY='RR-PICK-BORDERLINE-SINGLE-V1';
export const FAMILY_REVISION_AUTHORITY='RR-PICK-FAMILY-OWNER-REVIEW-V1';
export const FAMILY_SCOPE='OWNER_AUTHORIZED_UNSTARTED_PICK_ONLY';
const EPS=1e-9,rank={PASS:0,CONDITIONAL:1,PLAY:2},ref={3:9.5192/.2598,4:19.2308/.156,5:37/.0828,6:72/.094},singles={3:[.4,.12],4:[.45,.15],5:[.5,.20],6:[.5,.20]},scales={3:15,4:30,5:60,6:120};
const need=(ok,m)=>{if(!ok)throw Error('PICK_FAMILY: '+m);},sum=a=>a.reduce((x,y)=>x+y,0),prod=a=>a.reduce((x,y)=>x*y,1),clamp=x=>Math.max(0,Math.min(100,x)),mean=a=>sum(a)/a.length;
const same=(a,b)=>{if(typeof a==='number'&&typeof b==='number')return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=EPS*Math.max(1,Math.abs(a),Math.abs(b));if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&same(a[k],b[k]));};
const text=x=>typeof x==='string'&&x.trim().length>=24&&!/^(?:review required|not reviewed|approved|all rules pass)\b/i.test(x.trim());
const ranked=p=>Object.entries(p).sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:a[0]>b[0]?1:0)).map(([k,v])=>[k,v/100]);
function analyze(s){
 verifyFinishedSequence(s,s);const t=s.tickets[0],rr=sequenceRaceNumbers(s),n=rr.length;need(ref[n]&&Object.hasOwn(rank,s.play_status),'wager type/status');
 const ps=rr.map(r=>ranked(s.review_probabilities[String(r)])),mass=ps.map(q=>[0,...q.map((_,j)=>sum(q.slice(0,j+1).map(x=>x[1])))]),d=t.legs.map(l=>l.programs.length);
 const legal=(i,k)=>k>=1&&k<=ps[i].length&&mass[i][k]>=.4-EPS&&(k!==1||(mass[i][1]>=(n>=5?.48:singles[n][0])-EPS&&ps[i][0][1]-(ps[i][1]?.[1]??0)>=singles[n][1]-EPS));
 need(d.every((k,i)=>legal(i,k)&&same(t.legs[i].programs,ps[i].slice(0,k).map(x=>x[0])))&&(n<5||prod(d.map((k,i)=>k===1?mass[i][k]:1))>=.4-EPS),'illegal depth or single');
 const core=ps.map((q,i)=>{let best=-Infinity,depth=1;for(let k=1;k<=q.length;k++)if(legal(i,k)&&(k!==1||mass[i][1]>=singles[n][0]-EPS)){const v=k<q.length?(mass[i][k]-k/q.length)**2/(k*(q.length-k)):0;if(v>best+1e-12){best=v;depth=k;}}return Math.max(2,depth);});
 const pred=mean(ps.map(q=>clamp(100*(q[0][1]-(q[1]?.[1]??0))/.25))),diff=clamp(100*Math.exp(mean(ps.map(q=>Math.log(sum(q.slice(0,3).map(x=>x[1]))))))),anchor=clamp(100*Math.max(...ps.map(q=>q[0][1]))/.55),u=t.unit_cents;
 function option(ds){const combinations=prod(ds),hit=prod(ds.map((k,i)=>mass[i][k])),cost_cents=combinations*u,quality_score=(25*pred+25*100*ref[n]/(ref[n]+cost_cents/100/hit)+20*diff+15*anchor)/85;return {depths:[...ds],combinations,cost_cents,hit,quality_score,quality_ceiling:quality_score>=65?'PLAY':quality_score>=50?'CONDITIONAL':'PASS'};}
 const current=option(d),unit=n===3?1:.5,effective=unit*Math.pow(u/100/unit,.25),objective=o=>Math.log(o.hit)-o.combinations*effective/scales[n];
 return {s,t,rr,n,ps,mass,d,core,legal,option,current,objective,key:sequenceKey(s)};
}
// The highest modeled hit at the same/lower cost, keeping existing singles
// unless the disputed leg explicitly needs covering. No new singles.
function matched(a,required,protectedCore){
 let dp=new Map([[1,{h:1,d:[]}]]);
 for(let i=0;i<a.rr.length;i++){
  const old=a.d[i],q=required.get(a.rr[i])||0,lo=old===1&&q<=1?1:Math.max(2,q,protectedCore?Math.min(old,a.core[i]):2),hi=old===1&&q<=1?1:a.ps[i].length,next=new Map();
  for(let k=lo;k<=hi;k++)if(a.legal(i,k))for(const [N,v] of dp){const m=N*k;if(m>a.current.combinations)continue;const h=v.h*a.mass[i][k],p=next.get(m);if(!p||h>p.h+EPS)next.set(m,{h,d:[...v.d,k]});}
  dp=next;
 }
 let best=null;for(const [N,v] of dp)if(!best||v.h>best.h+EPS||Math.abs(v.h-best.h)<=EPS&&N<best.N)best={...v,N};return best?a.option(best.d):null;
}
export function familyEvidence(sequences){
 need(Array.isArray(sequences)&&sequences.length,'missing family');const aa=sequences.map(analyze),seen=new Map();need(new Set(aa.map(x=>x.key)).size===aa.length,'duplicate sequence');
 for(const x of aa)for(const [i,r] of x.rr.entries()){if(seen.has(r))need(same(seen.get(r),x.ps[i]),'inconsistent shared field');else seen.set(r,x.ps[i]);}
 const comparisons=[];
 for(let i=0;i<aa.length;i++)for(let j=0;j<aa.length;j++)if(i!==j){const a=aa[i],b=aa[j],required=new Map(),gaps=[];
  for(const [k,r] of a.rr.entries()){const z=b.rr.indexOf(r);if(z<0||b.d[z]<=a.d[k])continue;const q=b.d[z];required.set(r,q);gaps.push({race:r,programs:a.ps[k].slice(a.d[k],q).map(x=>x[0]),omitted_mass:a.mass[k][q]-a.mass[k][a.d[k]]});}
  if(!gaps.length)continue;const expanded=a.option(a.rr.map((r,k)=>Math.max(a.d[k],required.get(r)||0))),p=matched(a,required,true),f=matched(a,required,false);
  const displaced=[];if(p&&p.hit>=a.current.hit-EPS)for(const [k,r] of a.rr.entries())for(const [program] of a.ps[k].slice(p.depths[k],a.d[k]))if(aa.some((x,z)=>z!==i&&x.rr.includes(r)&&x.s.tickets[0].legs[x.rr.indexOf(r)].programs.includes(program)))displaced.push({race:r,program});
  comparisons.push({index:i,other:j,gaps,current:a.current,expanded,protected:p,flexible:f,displaced});
 }
 return {labels:aa.map(a=>({key:a.key,...a.current,efficiency_reference:ref[a.n],dollars_per_hit:a.current.cost_cents/100/a.current.hit})),comparisons};
}
// Independent review of a narrow, optional near-50% single. The legacy
// constructor and protected-core baseline remain unchanged. A candidate is
// evaluated on the exact family and original selections, never rounded PWIN.
export function borderlineSingleCandidates(baseline){
 const aa=baseline.map(analyze),rows=[];
 for(const [index,a] of aa.entries()){
  if(a.n<5)continue;
  for(const [j,race] of a.rr.entries()){
   const [program,pwin]=a.ps[j][0],lead=pwin-(a.ps[j][1]?.[1]??0);
   if(a.d[j]<2||pwin<.48-EPS||pwin>=.50-EPS||lead<.20-EPS)continue;
   const reference=aa.findIndex(b=>b.n<=4&&b.s.play_status!=='PASS'&&b.rr.includes(race)&&b.d[b.rr.indexOf(race)]===1&&b.t.legs[b.rr.indexOf(race)].programs[0]===program&&same(a.ps[j],b.ps[b.rr.indexOf(race)]));
   const d=[...a.d];d[j]=1;const next=a.option(d),joint=prod(d.map((k,i)=>k===1?a.mass[i][1]:1));
   const eligible=reference>=0&&joint>=.40-EPS&&next.cost_cents<=a.current.cost_cents*.75+EPS&&next.hit>=a.current.hit*.75-EPS&&next.cost_cents/next.hit<a.current.cost_cents/a.current.hit-EPS&&a.objective(next)>a.objective(a.current)+EPS;
   rows.push({index,race,program,pwin,lead,reference_index:reference,old_cost_cents:a.current.cost_cents,new_cost_cents:next.cost_cents,old_hit:a.current.hit,new_hit:next.hit,joint_single_probability:joint,objective_gain:a.objective(next)-a.objective(a.current),eligible});
  }
 }
 return rows;
}
export function verifyBorderlineSingles(sequences,baseline,review,{requireSingleReview=false,confidenceByRunner=null,requireConfidence=false,allowNewSingleExceptions=false,checked=null}={}){
 const candidates=borderlineSingleCandidates(baseline),rows=review?.single_review?.candidates;
 const approved=new Map(),actual=new Map();
 for(const [i,s] of sequences.entries()){
  const a=analyze(s),b=analyze(baseline[i]);
  if(checked&&!checked.has(i))continue;
  for(const [j,k] of a.d.entries())if(a.n>=5&&k===1&&a.mass[j][1]<.50-EPS&&b.d[j]!==1){
   need(!actual.has(i),'multiple new borderline singles in one sequence');actual.set(i,a.rr[j]);
  }
 }
 if(!review?.single_review){need(!requireSingleReview&&!actual.size,'borderline single review missing');return approved;}
 need(review.single_review.policy===SINGLE_EXCEPTION_POLICY&&Array.isArray(rows)&&rows.length===candidates.length,'borderline single candidate inventory');
 for(const [k,e] of candidates.entries()){
  const r=rows[k];need(r&&same(r.evidence,e)&&['H','M','L','UNAVAILABLE'].includes(r.confidence)&&['RETAIN','EXCEPTION'].includes(r.decision)&&text(r.rationale),'borderline single evidence or decision');
  const key=e.race+'/'+e.program;
  if(confidenceByRunner!==null)need(r.confidence===(confidenceByRunner[key]??'UNAVAILABLE'),'borderline confidence differs from verified ledger');
  if(requireConfidence)need(confidenceByRunner!==null,'verified confidence ledger required');
  if(r.decision==='RETAIN'){need(actual.get(e.index)!==e.race,'selected borderline single marked retain');continue;}
  need(allowNewSingleExceptions&&e.eligible&&['H','M'].includes(r.confidence)&&actual.get(e.index)===e.race&&!approved.has(e.index),'borderline single exception not qualified');
  const a=analyze(sequences[e.index]),b=analyze(baseline[e.index]),j=a.rr.indexOf(e.race);
  need(a.d[j]===1&&a.d.every((d,k)=>k===j||d===b.d[k])&&a.t.legs.every((l,k)=>k===j||same(l.programs,b.t.legs[k].programs)),'borderline exception changed another leg');
  const short=sequences[e.reference_index],sl=short?.tickets[0].legs.find(l=>l.race_number===e.race);
  need(short&&short.play_status!=='PASS'&&sl&&same(sl.programs,[e.program]),'borderline shorter single no longer supported');
  approved.set(e.index,j);
 }
 need(approved.size===actual.size,'unreviewed borderline single');return approved;
}
// Preferred balance is a reviewed tradeoff, not a compulsory spend target.
export const BALANCE_POLICY='RR-PICK-LONG-BALANCE-V1';
export function longBalanceCandidates(baseline){
 return baseline.map(analyze).flatMap((a,index)=>{
  if(a.n<5)return [];
  const coverage=a.d.map((k,j)=>a.mass[j][k]);
  const weak=a.d.flatMap((k,j)=>k>1&&coverage[j]<.50-EPS?[a.rr[j]]:[]);
  if(!weak.length)return [];
  const depths=a.d.map((old,j)=>old===1?1:a.mass[j].findIndex((h,k)=>k>=Math.max(2,Math.min(old,a.core[j]))&&h>=.50-EPS&&a.legal(j,k)));
  need(depths.every(k=>k>0),'balance candidate missing');
  const candidate=a.option(depths),newCoverage=depths.map((k,j)=>a.mass[j][k]);
  const trims=a.d.flatMap((k,j)=>depths[j]<k?[a.rr[j]]:[]);
  const eligible=trims.length>0&&candidate.hit>a.current.hit+EPS&&Math.min(...newCoverage)>Math.min(...coverage)+EPS;
  return [{index,key:a.key,weak_races:weak,old_coverage:coverage,new_coverage:newCoverage,old:a.current,candidate,trim_races:trims,eligible}];
 });
}
function verifyLongBalance(sequences,baseline,review,checked){
 const approved=new Set();if(!review.balance_review)return approved;
 const b=review.balance_review,evidence=longBalanceCandidates(baseline);
 need(b.policy===BALANCE_POLICY&&Array.isArray(b.candidates)&&b.candidates.length===evidence.length,'balance review inventory');
 for(const [j,e] of evidence.entries()){
  const r=b.candidates[j],a=analyze(sequences[e.index]),old=analyze(baseline[e.index]);
  need(r&&same(r.evidence,e)&&['RETAIN','REALLOCATE'].includes(r.decision)&&text(r.rationale),'balance review evidence or rationale');
  if(r.decision==='RETAIN')continue;
  need(checked.has(e.index)&&e.eligible&&same(a.d,e.candidate.depths)&&a.d.every((k,i)=>(k===1)===(old.d[i]===1)),'balance reallocation is not exact minimum-cost protected candidate');
  need(rank[a.s.play_status]<=rank[old.s.play_status],'balance exception cannot itself promote label');
  approved.add(e.index);
 }
 return approved;
}
export function verifyFamilyReview(sequences,review,{baseline=sequences,previous=null,changedIndices=null,requireSingleReview=false,confidenceByRunner=null,requireConfidence=false,allowNewSingleExceptions=false}={}){
 need(review?.policy===FAMILY_POLICY&&Array.isArray(review.decisions)&&review.decisions.length===sequences.length&&baseline.length===sequences.length,'missing complete family decision inventory');
 const expected=familyEvidence(sequences);need(same(review.evidence,expected),'family numerical evidence differs');
 need(Array.isArray(review.resolutions)&&review.resolutions.length===expected.comparisons.length,'missing overlapping comparisons');
 for(const [i,e] of expected.comparisons.entries()){
  const r=review.resolutions[i];need(r?.index===e.index&&r.other===e.other&&text(r.rationale),'missing specific overlap disposition');
  const p=e.protected,f=e.flexible;const code=p&&p.hit>=e.current.hit-EPS?'COMPETING_COVERAGE':f&&f.hit>=e.current.hit-EPS?'CORE_TRADEOFF':'COST_COVERAGE_TRADEOFF';
  need(r.resolution===code,'overlap disposition not supported');
  if(code==='COMPETING_COVERAGE')need(e.displaced.length>0&&same(r.displaced,e.displaced),'same-budget improvement left unresolved');
 }
 const checked=changedIndices===null?new Set(sequences.map((_,i)=>i)):new Set(changedIndices);
 const prev=new Map((previous||[]).map(s=>[sequenceKey(s),s]));
 if(previous)need(prev.size===previous.length&&previous.length===sequences.length&&sequences.every(s=>prev.has(sequenceKey(s))),'issued menu changed');
 if(changedIndices!==null)need(checked.size===changedIndices.length&&[...checked].every(i=>Number.isInteger(i)&&i>=0&&i<sequences.length),'invalid changed indices');
 const exceptions=verifyBorderlineSingles(sequences,baseline,review,{requireSingleReview,confidenceByRunner,requireConfidence,allowNewSingleExceptions,checked});
 const balance=verifyLongBalance(sequences,baseline,review,checked);
 for(const [i,s] of sequences.entries()){
  const b=baseline[i],a=analyze(s),old=analyze(b),d=review.decisions[i],label=expected.labels[i];verifyFinishedSequence(s,b);
  need(s.tickets[0].title===b.tickets[0].title&&s.tickets[0].role===b.tickets[0].role,'ticket identity changed');
  need(d?.key===a.key&&d.baseline_status===b.play_status&&d.prior_status===(previous?prev.get(a.key)?.play_status:null)&&d.final_status===s.play_status&&text(d.rationale),'missing fresh classification review');
  if(!checked.has(i)){need(same(s,b),'unselected sequence changed');continue;}
  need(rank[s.play_status]<=rank[label.quality_ceiling],'fresh quality ceiling exceeded');
  const promotion=rank[s.play_status]>rank[b.play_status]||previous&&rank[s.play_status]>rank[prev.get(a.key)?.play_status];
  if(promotion)need(label.dollars_per_hit<=label.efficiency_reference+EPS,'promotion fails current efficiency');
  if(!same(a.d,old.d)){
   need(a.d.every((k,j)=>exceptions.get(i)===j?k===1:old.d[j]===1?k>=1:k>=Math.min(old.d[j],old.core[j])&&k>=2),'existing core or single mask weakened');
   need(a.current.combinations<=old.current.combinations&&a.current.hit>old.current.hit+EPS||a.objective(a.current)>old.objective(old.current)+EPS||balance.has(i),'changed shape lacks modeled improvement or reviewed balance tradeoff');
   need(text(d.construction_rationale),'missing construction tradeoff');
  }
 }
 return {policy:FAMILY_POLICY,sequences:sequences.length,comparisons:expected.comparisons.length};
}

import fs from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {assertCurrentProductParity} from '../src/production-parity.js';
import {verifyFinalFieldReceipt,verifyPickAgainstFinalField} from '../src/pick-final-field-gate.js';
import {requireSSRERelease} from '../src/ssre-release-gate.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {verifyCsfPublishedRevision,verifyCsfRevisionShape,csfApprovalKey,csfParentKey,sequencePost} from '../src/pick-csf-revision.js';
import {challengeCard,CHALLENGE_AUTHORITY,CHALLENGE_POLICY,CHALLENGE_SCOPE} from '../src/pick-construction-challenge.js';
import {CORE_PASS_POLICY,FINAL_PICK_REVIEW_POLICY} from '../src/pick-quality-gate.js';
import {sequenceKey} from '../src/pick-sequence-legs.js';
import {publicPick} from '../src/product-tab-content.js';
globalThis.crypto??=webcrypto;
const x=JSON.parse(fs.readFileSync(0,'utf8')),D=x.date,T=x.slug,m=new Map(Object.entries(x.objects)),out={};
const sha=s=>createHash('sha256').update(s).digest('hex'),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),need=(v,m)=>{if(!v)throw Error('CHALLENGE_RELEASE: '+m)};
const file=k=>{const v=m.get(k);return v?{customMetadata:v.meta,etag:sha(v.raw),httpEtag:'"'+sha(v.raw)+'"',text:async()=>v.raw,json:async()=>JSON.parse(v.raw),arrayBuffer:async()=>new TextEncoder().encode(v.raw).buffer}:null;};
const b={get:async k=>file(k),head:async k=>file(k),list:async({prefix=''})=>({objects:[...m.keys()].filter(k=>k.startsWith(prefix)&&m.get(k)).map(key=>({key,etag:sha(m.get(key).raw)})),truncated:false})},env={CARDS_BUCKET:b,STORE_DB:{}};
const suffix=D+'/'+T+'.json',pk='racing-intelligence/product-tabs/pick-tickets/'+suffix,ck='projections/dashboard/'+suffix,fk='projections/f4-ordered/'+suffix,qk='projections/qa/'+D+'/final-fields/'+T+'.json',mk='production/supplements/'+D+'/'+T+'/pick-menu.json',sk='pick-tickets/staging/'+D+'/revision-0001.json';
const oldObj=m.get(pk),co=m.get(ck),fo=m.get(fk),qo=m.get(qk),mo=m.get(mk),st=m.get(sk);
need([oldObj,co,fo].every(v=>v?.meta?.customer_publish_approved==='true'),'approved source objects');
const old=requireCustomerPickPwin(normalizePickTickets(JSON.parse(oldObj.raw))),c=JSON.parse(co.raw),f=JSON.parse(fo.raw),hash=sha(oldObj.raw),canonical=sha(co.raw);
need(old.date===D&&old.track===c.track_name&&old.formula_version===CORE_PASS_POLICY&&old.source_input_sha256===canonical&&oldObj.meta.content_sha256===hash,'exact current customer and field binding');
need(st?.meta?.stage_only==='true'&&st.meta.sha256===sha(st.raw),'approved stage');
let row=JSON.parse(st.raw).tracks.find(z=>z.card.track===old.track),coupled=row?.coupled_interests??{};
if(!row){const extra=m.get('pick-tickets/staging/'+D+'/supplements/'+T+'.json');if(extra){need(extra.meta.stage_only==='true'&&extra.meta.sha256===sha(extra.raw),'supplement stage');row=JSON.parse(extra.raw).tracks.find(z=>z.card.track===old.track);coupled=row?.coupled_interests??{};}}
if(row)need(eq(row.card.sequences.map(sequenceKey).sort(),old.sequences.map(sequenceKey).sort()),'complete original menu');
else{need(mo?.meta?.customer_publish_approved==='true'&&mo.meta.sha256===sha(mo.raw),'supplement source menu');const menu=JSON.parse(mo.raw);need(menu.customer_sha256===hash&&menu.sequence_count===old.sequences.length&&menu.dashboard_sha256===canonical,'supplement menu identity');}
let field=null;
if(c.projection_status==='scratch_final'){need(qo?.meta?.customer_publish_approved==='true','official proof approval');const proof=JSON.parse(qo.raw);need(proof.dashboard_sha256===canonical&&proof.ordered_sha256===sha(fo.raw),'exact official field hashes');field=verifyFinalFieldReceipt(proof,c,f);requireSSRERelease(proof,c,f);verifyPickAgainstFinalField(old,field);}
await assertCurrentProductParity(env,D,'Pick Tickets',old,coupled);

const reviewed=challengeCard(old.sequences);
const now=Date.parse(x.stamp),rank={PASS:0,CONDITIONAL:1,PLAY:2};
const EPS=1e-9,rows=[];
for(let i=0;i<old.sequences.length;i++){
 const s=old.sequences[i],r=reviewed.reports[i],t=s.tickets[0],n=t.legs.length;
 const started=!(sequencePost(D,old.post_times_by_race?.[String(s.start_race)])>now+120000);
 const floor=n>=5&&r.before.depths.some((d,j)=>d>1&&r.before.coverage[j]<.5-EPS);
 const probs=t.legs.map(l=>Object.entries(s.review_probabilities[String(l.race_number)]).sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1)).map(p=>p[1]/100));
 const mass=probs.map(p=>[0,...p.map((_,j)=>p.slice(0,j+1).reduce((a,b)=>a+b,0))]);
 const minDepth=r.before.depths.map((d,j)=>d===1?1:Math.max(r.marginals[j].core_depth,2,mass[j].findIndex(v=>v>=.5-EPS)));
 const unit=t.unit_cents,eff=(n===3?1:.5)*Math.pow(unit/100/(n===3?1:.5),.25),scale={3:15,4:30,5:60,6:120}[n];
 const metric=ds=>{const cov=ds.map((d,j)=>mass[j][d]);const count=ds.reduce((a,b)=>a*b,1),h=cov.reduce((a,b)=>a*b,1);return {depths:ds,coverage:cov,combinations:count,cost:count*unit,hit:h,objective:Math.log(h)-count*eff/scale}};
 let best=null,feasible=0,min=null;
 if(floor){
  min=metric(minDepth);
  function visit(j,ds,count){if(j===n){const z=metric(ds);feasible++;if(!best||z.objective>best.objective+EPS||Math.abs(z.objective-best.objective)<=EPS&&z.hit>best.hit+EPS)best=z;return}
   for(let d=minDepth[j];d<=(r.before.depths[j]===1?1:probs[j].length);d++)if(count*d<=r.before.combinations)visit(j+1,[...ds,d],count*d);
  }visit(0,[],1);
 }
 rows.push({index:i,started,floor,review_changed:!eq(s,reviewed.sequences[i]),shape_changed:!eq(r.before.depths,r.after.depths),label_changed:r.before_status!==r.after_status,dominance:!!r.fixedBest,balance:!!r.fixedBalanced,checked:r.fixedChecked,broad_checked:r.checked,protected_checked:r.protectedChecked,feasible,minimum:min,balanced_best:best,before:r.before,after:r.after});
}
process.stdout.write(JSON.stringify({track:old.track,date:D,revision:old.revision,source_hash:canonical,parent_hash:hash,sequences:rows.length,rows}));
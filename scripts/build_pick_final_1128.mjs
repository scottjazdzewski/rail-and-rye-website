import fs from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {chooseV34} from '../src/pick-tickets-v34.js';
import {sequenceQuality} from '../src/pick-tickets-sqr.js';
import {verifyFinalFieldReceipt,requireFinalPickField,finalFieldReceiptKey} from '../src/pick-final-field-gate.js';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
globalThis.crypto??=webcrypto;
const need=(v,m)=>{if(!v)throw Error(m)},sha=s=>createHash('sha256').update(s).digest('hex');
// Date-scoped owner-approved floor: no public R24 promotion. Preserve PASS
// reference tickets; optimize affordable compliant recommended tickets only.
function floorTicket(legs,unit,baseline,q){
 const floor=legs.length===3?.35:.4;
 if(q.classification==='PASS'||baseline.leg_coverage.every(p=>p>=floor))return {ticket:baseline,classification:q.classification};
 let dp=new Map([[1,{hit:1,picks:[],coverage:[]}]]);
 for(const l of legs){
  const e=[...l.entries].sort((a,b)=>b.pwin-a.pwin||a.program_number.localeCompare(b.program_number)),opts=[];let mass=0;
  for(let i=0;i<e.length;i++){mass+=e[i].pwin;if(mass>=floor)opts.push({k:i+1,mass,picks:e.slice(0,i+1).map(x=>x.program_number)});}
  const next=new Map();
  for(const [k,x] of dp)for(const o of opts){const z=k*o.k;if(z>baseline.combinations)continue;const v={hit:x.hit*o.mass,picks:[...x.picks,o.picks],coverage:[...x.coverage,o.mass]};if(!next.has(z)||v.hit>next.get(z).hit)next.set(z,v);}
  dp=next;
 }
 if(!dp.size)return {ticket:baseline,classification:'PASS'};
 let best=null,score=-Infinity;
 for(const [k,x] of dp){const v=Math.log(x.hit)-k*unit/100/baseline.soft_cost_scale_dollars;if(v>score){score=v;best={picks:x.picks,leg_coverage:x.coverage,combinations:k,total_cents:k*unit,hit_probability:x.hit};}}
 return {ticket:best,classification:sequenceQuality(legs,best).classification};
}
const x=JSON.parse(fs.readFileSync(0,'utf8')),p=x.proof,b=JSON.parse(x.dashboard),f=JSON.parse(x.ordered);
need(sha(x.dashboard)===p.dashboard_sha256&&sha(x.ordered)===p.ordered_sha256,'Canonical hash mismatch');
const field=verifyFinalFieldReceipt(p,b,f),prior=normalizePickTickets(JSON.parse(x.prior)),stage=normalizePickTickets(x.stageCard);
need(prior.date==='2026-11-28'&&prior.track===b.track_name&&prior.date===b.race_date,'Customer identity');
const menu=c=>JSON.stringify(c.sequences.map(s=>[s.name,s.start_race,s.end_race,s.tickets[0].unit_cents]));
need(menu(prior)===menu(stage),'Wager menu changed');
const c=structuredClone(prior);c.revision=prior.revision+1;c.status='scratch_updated';c.source_input_sha256=p.dashboard_sha256;c.scratch_verified_at=p.verified_at;c.scratches_by_race=Object.fromEntries([...field.scratches].map(([n,s])=>[String(n),[...s]]).filter(([,s])=>s.length));
let classes={PLAY:0,CONDITIONAL:0,PASS:0};
for(const s of c.sequences){
 const t=s.tickets[0],legs=Array.from({length:s.end_race-s.start_race+1},(_,i)=>{const n=s.start_race+i;return {race_number:n,entries:[...field.fields.get(n)].map(([program_number,v])=>({program_number,pwin:v/100}))};});
 const base=chooseV34(legs,t.unit_cents),q=sequenceQuality(legs,base),{ticket:a,classification}=floorTicket(legs,t.unit_cents,base,q);
 need(a.total_cents<=base.total_cents,'Floor correction cost increase');need(classification==='PASS'||a.leg_coverage.every(v=>v>=(legs.length===3?.35:.4)),'Minimum leg coverage');
 s.race_fields=legs.map(l=>({race_number:l.race_number,programs:l.entries.map(e=>e.program_number)}));
 s.review_probabilities=Object.fromEntries(legs.map(l=>[String(l.race_number),Object.fromEntries(field.fields.get(l.race_number))]));
 t.legs=a.picks.map((programs,i)=>({race_number:legs[i].race_number,programs}));t.combinations=a.combinations;t.total_cents=a.total_cents;t.hit_rate_display=s.hit_rate_display=(100*a.hit_probability).toFixed(1)+'%';s.play_status=classification;classes[classification]++;
}
const card=requireCustomerPickPwin(normalizePickTickets(c));need(menu(card)===menu(stage),'Revised menu changed');
const k=finalFieldReceiptKey(card.date,card.track),ck='racing-intelligence/product-tabs/pick-tickets/'+card.date+'/'+x.slug+'.json',obj=text=>({text:async()=>text,customMetadata:{customer_publish_approved:'true'}}),now=new Date().toISOString();
const body=JSON.stringify(card),meta={customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(card.revision),source_sha256:card.source_input_sha256,content_sha256:sha(body),published_at:now};
const env={CARDS_BUCKET:{list:async()=>({objects:[{key:ck}]}),get:async key=>key===ck?{text:async()=>body,customMetadata:meta}:key===k?obj(JSON.stringify(p)):key.includes('/dashboard/')?obj(x.dashboard):key.includes('/f4-ordered/')?obj(x.ordered):null}};
await requireFinalPickField(env,card,{publishedAt:now});need((await readPublishedPickTicketCards(env,card.date)).length===1,'Actual reader rejected final scratch card');
console.log(JSON.stringify({body,meta,classes}));

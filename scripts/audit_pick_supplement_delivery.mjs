import fs from 'node:fs';
import {webcrypto,createHash} from 'node:crypto';
import {prepareSupplementalPickStages,validateStagedPickBatch} from '../src/pick-tickets-staging.js';
import {normalizePickTickets,readPublishedPickTicketCards,requireCustomerPickPwin} from '../src/pick-tickets.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {auditPick,indexCanonical,assertCurrentProductParity} from '../src/production-parity.js';
globalThis.crypto??=webcrypto;
const {date,objects}=JSON.parse(fs.readFileSync(0,'utf8'));
const sha=s=>createHash('sha256').update(s).digest('hex'),prefix='pick-tickets/staging/'+date+'/supplements/';
let failures=0;
for(const [key,o] of Object.entries(objects).filter(([k])=>k.startsWith(prefix))){
 const stage=JSON.parse(o.raw),r=stage.tracks[0],name=r.card.track,slug=key.slice(prefix.length,-5),target='racing-intelligence/product-tabs/pick-tickets/'+date+'/'+slug+'.json',data=new Map(Object.entries(objects));
 const bucket={get:async k=>data.has(k)?{text:async()=>data.get(k).raw,json:async()=>JSON.parse(data.get(k).raw),customMetadata:data.get(k).md,arrayBuffer:async()=>new TextEncoder().encode(data.get(k).raw).buffer}:null,list:async({prefix:p})=>({objects:[...data.keys()].filter(k=>k.startsWith(p)&&(!p.includes('/supplements/')||k===key)).map(key=>({key})),truncated:false}),put:async(k,v,opt)=>{data.set(k,{raw:v,md:opt.customMetadata});}};
 const env={CARDS_BUCKET:bucket,STORE_DB:{prepare(){throw Error('READ_ONLY_CATALOG_BOUNDARY')}}};
 const c=requireCustomerPickPwin(normalizePickTickets(r.card)),canonical=JSON.parse(objects[r.canonical_source.key].raw),idx=indexCanonical([canonical],date),parity=auditPick(idx,c,r.coupled_interests||{});
 const widths={};let legs=0,weak=0;const counts={};
 for(const q of c.sequences){assertTicketFloor(q);const t=q.tickets[0],k=t.legs.length+'|'+t.unit_cents;(widths[k]??=[]).push(t.combinations);legs+=t.legs.length;for(const l of t.legs)if(l.programs.length===1&&q.review_probabilities[String(l.race_number)][l.programs[0]]<40)weak++;counts[q.play_status]=(counts[q.play_status]||0)+1;}
 for(const [k,a] of Object.entries(widths)){a.sort((x,y)=>x-y);widths[k]={n:a.length,min:a[0],median:a[Math.floor((a.length-1)/2)],max:a.at(-1)};}
 let reason='none',qualified=false;
 try{await prepareSupplementalPickStages(env,Date.now());reason='No catalog boundary reached';}catch(e){reason=String(e.message).slice(0,180);qualified=reason==='READ_ONLY_CATALOG_BOUNDARY';}
 let reader=false;
 if(data.has(target)){const p=(await readPublishedPickTicketCards(env,date)).find(x=>x.track===name);reader=!!p&&!p.last_published_reference&&p.sequences.length===c.sequences.length;}
 const ok=qualified&&reader&&!parity.issues.length&&!idx.issues.length&&!weak;
 console.log('SUPPLEMENT_AUDIT',JSON.stringify({track:name,sequences:c.sequences.length,legs,weak,widths,counts,parityIssues:parity.issues.length,receiver:reason,qualified,reader,alreadyIssued:!!objects[target],ok}));
 if(!ok)failures++;
}
if(failures)process.exitCode=1;

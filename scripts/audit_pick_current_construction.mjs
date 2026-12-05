import fs from 'node:fs';
import {webcrypto,createHash} from 'node:crypto';
import {normalizePickTickets,requireCustomerPickPwin,readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {restoreDailyPickMenus} from '../src/pick-ticket-menu-completeness.js';
import {publicPick} from '../src/product-tab-content.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {indexCanonical,auditPick} from '../src/production-parity.js';
import {verifyFinishedSequence} from '../src/finished-pick-delivery.js';
globalThis.crypto??=webcrypto;
const {date,objects}=JSON.parse(fs.readFileSync(0,'utf8'));
const sha=s=>createHash('sha256').update(s).digest('hex'),slug=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const root='pick-tickets/staging/'+date+'/',expected=new Map();
for(const [k,o] of Object.entries(objects))if(k===root+'revision-0001.json'||k.startsWith(root+'supplements/')){
 const x=JSON.parse(o.raw);if(o.md.stage_only!=='true'||o.md.sha256!==sha(o.raw)||x.date!==date||x.revision!==1||x.prescratch!==true)throw Error('Stage identity');
 for(const row of x.tracks){if(expected.has(row.card.track))throw Error('Duplicate stage');expected.set(row.card.track,{card:normalizePickTickets(row.card),authority:x.finished_output_authority||'unspecified',coupled:row.coupled_interests||{}});}
}
const env={CARDS_BUCKET:{get:async k=>objects[k]?{customMetadata:objects[k].md,text:async()=>objects[k].raw,json:async()=>JSON.parse(objects[k].raw),arrayBuffer:async()=>new TextEncoder().encode(objects[k].raw).buffer}:null,list:async({prefix})=>({objects:Object.keys(objects).filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false})},STORE_DB:{}};
const current=await readPublishedPickTicketCards(env,date),views=(await restoreDailyPickMenus(env,date,current)).map(publicPick).filter(Boolean);
const key=q=>JSON.stringify([q.name,q.start_race,q.end_race,q.tickets[0].unit_cents]);
const summary={expectedTracks:expected.size,expectedSequences:0,issuedTracks:0,issuedSequences:0,readerTracks:current.length,displayTracks:views.length,displaySequences:0,verified:0,legCount:0,arithmeticFailures:0,fieldFailures:0,menuFailures:0,readerFailures:0,staleReferences:0,historical:0,overlapPairs:0,identicalPairs:0,nonNested:0,mixedDenomPairs:0,mixedDenomDifferent:0,sub40Singles:0,actionableWeakSingles:0,topPrefixExceptions:0,groups:{},authority:{},statuses:{},wideLow:[],skinnyHigh:[],relativeWide:[],relativeSkinny:[],tracks:[]};
const add=(k,x)=>summary[k]+=x;
for(const [track,stage] of expected){
 const n=stage.card.sequences.length;add('expectedSequences',n);summary.authority[stage.authority]=(summary.authority[stage.authority]||0)+n;
 const id=slug(track),po=objects['racing-intelligence/product-tabs/pick-tickets/'+date+'/'+id+'.json'],co=objects['projections/dashboard/'+date+'/'+id+'.json'];
 const view=views.find(x=>x.track===track),read=current.find(x=>x.track===track);
 const row={track,expected:n,issued:0,display:view?.sequences?.length||0,revision:null,verified:0,issues:[]};add('displaySequences',row.display);
 if(!po||po.md.customer_publish_approved!=='true'||!co||co.md.customer_publish_approved!=='true'){row.issues.push('Missing approved issued object or canonical card');summary.tracks.push(row);continue;}
 let pick;try{pick=requireCustomerPickPwin(normalizePickTickets(JSON.parse(po.raw)));}catch(e){row.issues.push('Issued normalization failed');add('arithmeticFailures',1);summary.tracks.push(row);continue;}
 add('issuedTracks',1);add('issuedSequences',pick.sequences.length);row.issued=pick.sequences.length;row.revision=pick.revision;
 const canon=JSON.parse(co.raw),idx=indexCanonical([canon],date),parity=auditPick(idx,pick,stage.coupled);
 const fieldOk=!idx.issues.length&&!parity.issues.length&&pick.source_input_sha256===sha(co.raw);
 if(!fieldOk){add('fieldFailures',1);row.issues.push('Canonical parity or checksum mismatch');}
 if(!read||read.last_published_reference||read.revision!==pick.revision||JSON.stringify(read.sequences.map(key))!==JSON.stringify(pick.sequences.map(key))){add('readerFailures',1);row.issues.push('Actual reader omitted/current revision mismatch');}
 if(view?.last_published_reference||view?.menu_restored_count||view?.construction_hold_count){add('staleReferences',1);row.issues.push('Reference/hold visible');}
 const menuOk=JSON.stringify(stage.card.sequences.map(key).sort())===JSON.stringify(pick.sequences.map(key).sort())&&JSON.stringify(stage.card.sequences.map(key).sort())===JSON.stringify((view?.sequences||[]).map(key).sort());
 if(!menuOk){add('menuFailures',1);row.issues.push('Issued/display menu mismatch');}
 const allLegs={};
 for(const q of pick.sequences){
  try{verifyFinishedSequence(q,q);assertTicketFloor(q);add('verified',1);row.verified++;}catch(e){add('arithmeticFailures',1);row.issues.push('Sequence validation R'+q.start_race);}
  const t=q.tickets[0],len=t.legs.length,u=t.unit_cents;
  summary.statuses[q.play_status]=(summary.statuses[q.play_status]||0)+1;
  const widths=t.legs.map(l=>l.programs.length),masses=t.legs.map(l=>l.programs.reduce((a,p)=>a+q.review_probabilities[String(l.race_number)][p],0));
  const minWidth=t.legs.map(l=>{let m=0,k=0;for(const p of Object.values(q.review_probabilities[String(l.race_number)]).sort((a,b)=>b-a)){m+=p;k++;if(m>=40-1e-9)break;}return k;});
  const minCombo=minWidth.reduce((a,b)=>a*b,1),hit=100*masses.reduce((a,b)=>a*b/100,1);
  const g=summary.groups[len+'|'+u]??={count:0,combos:[],hit:[],actionable:0,pass:0};g.count++;g.combos.push(t.combinations);g.hit.push(hit);g.actionable+=q.play_status!=='PASS';g.pass+=q.play_status==='PASS';
  // Diagnostic flags only: cost and width screens, not new production gates.
  const out={track,start:q.start_race,length:len,unit:u,combos:t.combinations,widths,minCombo,hit:+hit.toFixed(1),weakest:+Math.min(...masses).toFixed(1),status:q.play_status};
  if(u<=20&&len===3&&t.combinations>=36)summary.wideLow.push(out);
  if(u>=100&&len===3&&t.combinations<=4)summary.skinnyHigh.push(out);
  if(u<=20&&t.combinations>=3*minCombo)summary.relativeWide.push(out);
  if(u>=100&&t.combinations===minCombo&&Math.min(...masses)<60)summary.relativeSkinny.push(out);
  for(const [i,l] of t.legs.entries()){
   add('legCount',1);const vals=q.review_probabilities[String(l.race_number)],selected=new Set(l.programs);
   if(l.programs.length===1&&masses[i]<40-1e-9){add('sub40Singles',1);if(q.play_status!=='PASS')add('actionableWeakSingles',1);}
   const lo=Math.min(...l.programs.map(p=>vals[p]));if(Object.keys(vals).some(p=>!selected.has(p)&&vals[p]>lo+1e-8))add('topPrefixExceptions',1);
   for(const a of allLegs[l.race_number]||[]){add('overlapPairs',1);const ab=[...a.s].every(p=>selected.has(p)),ba=[...selected].every(p=>a.s.has(p));if(ab&&ba)add('identicalPairs',1);if(!ab&&!ba)add('nonNested',1);if(a.u!==u){add('mixedDenomPairs',1);if(!(ab&&ba))add('mixedDenomDifferent',1);}}
   (allLegs[l.race_number]??=[]).push({s:selected,u});
  }
 }
 add('historical',(view?.sequences||[]).filter(x=>x.historical_reference).length);
 summary.tracks.push(row);
}
const quant=(a,p)=>{a=[...a].sort((x,y)=>x-y);return a[Math.floor((a.length-1)*p)];};
for(const g of Object.values(summary.groups)){g.comboRange=[Math.min(...g.combos),quant(g.combos,.5),Math.max(...g.combos)];g.hitMedian=+quant(g.hit,.5).toFixed(1);delete g.combos;delete g.hit;}
for(const k of ['relativeWide','relativeSkinny']){summary[k+'Count']=summary[k].length;summary[k]=summary[k].sort((a,b)=>k==='relativeWide'?b.combos/b.minCombo-a.combos/a.minCombo:a.weakest-b.weakest).slice(0,8);}
console.log('CURRENT_PICK_AUDIT',JSON.stringify(summary));
if(summary.expectedTracks!==13||summary.expectedSequences!==155||summary.issuedTracks!==13||summary.issuedSequences!==155||summary.displaySequences!==155||summary.verified!==155||summary.arithmeticFailures||summary.fieldFailures||summary.menuFailures||summary.readerFailures||summary.staleReferences)process.exitCode=1;

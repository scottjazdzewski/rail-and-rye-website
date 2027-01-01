import {customerReference} from './native-minimum-pick.js';
const DATE='2027-01-01', SLUG='oaklawn-park', TRACK='Oaklawn Park';
const PACKET='9f84a46e2396a1376004a157a1fd258a49162e53fe472c018372ca68a6cd1fc3';
const ROOT='production/scratch-release/'+DATE+'/'+SLUG+'/';
const CARD='projections/dashboard/'+DATE+'/'+SLUG+'.json';
const STAGE='pick-tickets/native-scratch-stage/'+DATE+'/'+SLUG+'.json';
export const RECOVERY_KEY='pick-tickets/closed-sequence-recovery/'+DATE+'/'+SLUG+'.json';
const need=(v,m)=>{if(!v)throw Error(m)};
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const key=r=>JSON.stringify([r.name,r.races,r.unit_cents]);
const expected=new Set([['Pick 3',[1,2,3],100],['Pick 5',[1,2,3,4,5],50],['Pick 3',[2,3,4],100],['Pick 4',[2,3,4,5],50]].map(x=>JSON.stringify(x)));
export async function validatedRecoveredSequences(p,receiptRaw,cardRaw,stageRaw){
 const receipt=JSON.parse(receiptRaw),stage=JSON.parse(stageRaw),card=JSON.parse(cardRaw);
 need(p.date===DATE&&p.slug===SLUG&&p.packet_sha256===PACKET&&p.status==='VERIFIED_CLOSED_SEQUENCE_RECOVERY'&&Number.isFinite(Date.parse(p.published_at))&&Date.parse(p.published_at)>=Date.parse('2027-01-01T18:58:00Z'),'Recovery scope');
 need(receipt.date===DATE&&receipt.slug===SLUG&&receipt.track===TRACK&&receipt.packet_sha256===PACKET&&receipt.status==='VERIFIED_SCRATCH_RELEASE'&&receipt.results?.native_pick_revision===true&&receipt.objects[CARD]===await sha(cardRaw)&&receipt.objects[STAGE]===await sha(stageRaw),'Verified scratch lineage');
 need(stage.date===DATE&&stage.track.slug===SLUG&&stage.track.track===TRACK&&stage.policy==='OWNER_TIMEFORM_NATIVE_SCRATCH_PICK_V1'&&stage.track.source_card_sha256===receipt.objects[CARD]&&stage.track.rows.length===11,'Original ticket stage');
 need(card.track_name===TRACK&&card.race_date===DATE&&card.races.length===10,'Exact card');
 const existing=new Set(stage.track.rows.map(key));
 need(p.rows.length===4&&new Set(p.rows.map(key)).size===4&&p.rows.every(r=>expected.has(key(r))&&!existing.has(key(r))&&typeof r.printed_span==='string'&&card.races.find(x=>x.race_number===r.races[0])?.timeform_wagers.includes(r.printed_span)),'Exact missing printed pools');
 const r=card.races.find(r=>r.race_number===2),one=r.entries.find(e=>e.program_number==='1'),other=r.entries.find(e=>e.program_number==='1A');
 need(one?.horse_name==='Ce La Vi Charli'&&other?.horse_name==='Seeyouinabit'&&one.trainer===other.trainer&&one.morning_line===other.morning_line&&typeof one.win_probability_exact==='number'&&typeof other.win_probability_exact==='number','Coupled interest source');
 // The exact source-confirmed coupled interest is one wagering selection, not two.
 r.entries=r.entries.filter(e=>e.program_number!=='1A').map(e=>e.program_number==='1'?{...e,win_probability_exact:e.win_probability_exact+other.win_probability_exact}:e);
 const ref=customerReference({track:TRACK,rows:p.rows},card,DATE,true);
 return ref.sequences.map(s=>({...s,wagering_closed:true,published_at:p.published_at,recommendation:'Wagering closed. '+s.recommendation,builder:{enabled:false,minimum_verified:false},tickets:s.tickets.map(t=>({...t,notes:'Wagering closed. '+t.notes}))}));
}
export async function attachRecoveredOaklawn(env,date,card){
 if(date!==DATE||card.track!==TRACK)return card;
 try{
  const b=env.CARDS_BUCKET, o=await b.get(RECOVERY_KEY);
  if(!o)return card;
  const raw=await o.text();
  need(o.customMetadata?.customer_publish_approved==='true'&&o.customMetadata?.content_sha256===await sha(raw),'Recovery seal');
  const p=JSON.parse(raw);
  const rr=await b.get(ROOT+'receipts/'+PACKET+'.json');
  need(rr?.customMetadata?.customer_publish_approved==='true','Immutable verified release');
  const receiptRaw=await rr.text();
  need(rr.customMetadata.content_sha256===await sha(receiptRaw),'Receipt seal');
  const [c,s]=await Promise.all([b.get(ROOT+'prepared/'+PACKET+'/'+CARD),b.get(ROOT+'prepared/'+PACKET+'/'+STAGE)]);
  need(c&&s,'Verified source snapshots');
  const extra=await validatedRecoveredSequences(p,receiptRaw,await c.text(),await s.text());
  const seen=new Set(card.sequences.map(x=>JSON.stringify([x.name,x.leg_races,x.tickets?.[0]?.unit_cents])));
  need(extra.every(x=>!seen.has(JSON.stringify([x.name,x.leg_races,x.tickets?.[0]?.unit_cents]))),'Live duplicate');
  return {...card,sequences:[...extra,...card.sequences].sort((a,b)=>a.start_race-b.start_race||a.end_race-b.end_race)};
 }catch(e){console.warn('Oaklawn recovered sequence unavailable',String(e).slice(0,100));return card;}
}

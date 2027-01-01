// Independently verified absent-only native menu rows. No changes to issued stages.
const POLICY='VERIFIED_NATIVE_MENU_COMPLETION_V1';
const need=(v,m)=>{if(!v)throw Error(m)};
const approved=o=>o?.customMetadata?.customer_publish_approved==='true';
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const key=r=>JSON.stringify([r.name.toLowerCase(),r.races,r.unit_cents]);
const seqKey=r=>JSON.stringify([r.name.toLowerCase(),r.leg_races,r.tickets?.[0]?.unit_cents]);
function coupledCard(card,original){
 const c=structuredClone(card),old=new Map(original.races.map(r=>[r.race_number,new Map(r.entries.map(e=>[e.program_number,e]))]));
 for(const r of c.races){
  const prior=old.get(r.race_number),f=new Map(r.entries.map(e=>[e.program_number,e]));
  for(const e of r.entries){
   const m=e.program_number.match(/^([0-9]+)[A-Z]$/);if(!m)continue;
   const root=m[1],a=prior?.get(e.program_number),b=prior?.get(root),current=f.get(root);
   if(!a||!b||!a.trainer||a.trainer!==b.trainer||!a.morning_line||a.morning_line!==b.morning_line||a.horse_name!==e.horse_name||(current&&current.horse_name!==b.horse_name))continue;
   f.set(root,{...(current||b),program_number:root,win_probability_exact:(current?.win_probability_exact||0)+e.win_probability_exact});f.delete(e.program_number);
  }
  r.entries=[...f.values()];
 }
 return c;
}
export function validateMenuCompletion(p,card,original,existing,customerReference){
 need(p.status===POLICY&&p.track===card.track_name&&p.date===card.race_date&&original.track_name===p.track&&original.race_date===p.date&&Array.isArray(p.rows)&&p.rows.length>0&&p.rows.length===p.counts.recovered_sequences,'Completion identity');
 const used=new Set(existing.map(key));
 for(const row of p.rows){
  const k=key(row);need(!used.has(k)&&typeof row.printed_span==='string'&&row.printed_span.length>0&&original.races.find(r=>r.race_number===row.races[0])?.timeform_wagers?.includes(row.printed_span),'Missing printed pool identity');if(row.explicit_nonconsecutive===true){
   const m=row.printed_span.match(/\(Races?\s+([0-9,\s]+)\)/i);
   need(m&&JSON.stringify(m[1].trim().split(/\s*,\s*/).map(Number))===JSON.stringify(row.races),'Explicit nonconsecutive legs');
  }used.add(k);
 }
 return customerReference({track:p.track,rows:p.rows},coupledCard(card,original),p.date,true);
}
function closed(date,time,now){
 const m=String(time||'').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
 if(!m)return true;const h=Number(m[1])%12+(m[3].toUpperCase()==='PM'?12:0);
 const local=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now));
 const p=Object.fromEntries(local.map(x=>[x.type,x.value])),d=p.year+'-'+p.month+'-'+p.day;
 return d>date||(d===date&&(Number(p.hour)*60+Number(p.minute)>=h*60+Number(m[2])));
}
export async function mergeNativeMenuCompletions(b,date,now,beforeRelease,out,customerReference){
 const prefix='pick-tickets/native-menu-completion/'+date+'/';let cursor;
 do{
  const list=await b.list({prefix,cursor});
  for(const item of list.objects){
   try{
    const match=item.key.slice(prefix.length).match(/^([a-z0-9-]+)\/([a-f0-9]{64})-([a-f0-9]{64}|none)-([a-f0-9]{64}|none)(?:-v2)?\.json$/);if(!match)continue;
    const [,slug,ch,sh,rh]=match;
    const ck='projections/dashboard/'+date+'/'+slug+'.json';
    if(await b.head('racing-intelligence/product-tabs/pick-tickets/'+date+'/'+slug+'.json'))continue;
    const co=await b.get(ck);if(!approved(co))continue;
    const c=await co.text();if(await sha(c)!==ch)continue;
    const o=await b.get(item.key),raw=await o?.text();need(approved(o)&&o.customMetadata.publication_scope===POLICY&&o.customMetadata.content_sha256===await sha(raw),'Completion storage seal');
    const p=JSON.parse(raw);
    if(!p.rows?.length)continue;
    need(p.date===date&&p.slug===slug&&p.card_sha256===ch&&(p.stage_sha256||'none')===sh&&(p.scratch_receipt_sha256||'none')===rh&&Number.isFinite(Date.parse(p.published_at)),'Completion binding');
    if(!beforeRelease&&Date.parse(p.release_at)>now)continue;
    const mf=await b.get('projections/qa/'+date+(p.supplement?'/supplements/'+slug:'')+'/staged-release.json');need(approved(mf)&&mf.customMetadata.release_at===p.release_at,'Completion manifest approval');
    const m=await mf.json(),mt=m.tracks?.find(t=>t.slug===slug);need(m.scope==='OWNER_TIMEFORM_NATIVE_CORE_V1'&&m.status==='VERIFIED_STAGED'&&m.race_date===date&&m.release_at===p.release_at&&mt?.name===p.track&&mt.dashboard_sha256===p.original_card_sha256,'Completion manifest lineage');
    let original=c,receipt=null;
    if(ch!==p.original_card_sha256){
     need(co.customMetadata.stage==='SCRATCH_FINAL','Current scratch approval');
     const root='production/scratch-release/'+date+'/'+slug+'/',latest=await b.get(root+'latest.json');need(approved(latest),'Latest scratch approval');
     const rr=await latest.text();receipt=JSON.parse(rr);need(await sha(rr)===p.scratch_receipt_sha256&&latest.customMetadata.content_sha256===p.scratch_receipt_sha256&&receipt.date===date&&receipt.slug===slug&&receipt.track===p.track&&receipt.status==='VERIFIED_SCRATCH_RELEASE'&&receipt.objects[ck]===ch,'Current scratch lineage');
     const imm=await b.get(root+'receipts/'+receipt.packet_sha256+'.json');need(approved(imm)&&imm.customMetadata.content_sha256===p.scratch_receipt_sha256&&await imm.text()===rr,'Immutable scratch lineage');
     const old=await b.get('race-day-pulse/prescratch/'+date+'/'+slug+'.json');need(old,'Original field unavailable');original=await old.text();need(await sha(original)===p.original_card_sha256,'Original field proof');
    }else need(co.customMetadata.release_at===p.release_at&&!p.scratch_receipt_sha256,'Morning release binding');
    const morningKey='pick-tickets/native-reference-stage/'+date+(p.supplement?'/'+slug:'')+'.json';
    const stageKey=receipt?'pick-tickets/native-scratch-stage/'+date+'/'+slug+'.json':morningKey;
    let existing=[];
    if(sh!=='none'){
     need(p.stage_key===stageKey,'Completion stage key');
     const s=await b.get(stageKey);need(s,'Current issued stage');
     const sr=await s.text(),v=JSON.parse(sr);need(await sha(sr)===sh,'Current stage digest');
     if(receipt)need(approved(s)&&s.customMetadata.content_sha256===sh&&receipt.objects[stageKey]===sh&&v.track.slug===slug&&v.track.source_card_sha256===ch,'Scratch stage seal');
     else need(s.customMetadata.sha256===sh&&v.date===date&&v.source_sha256===m.source_sha256&&v.release_at===p.release_at,'Morning stage seal');
     existing=(receipt?v.track:v.tracks.find(t=>t.slug===slug)).rows;
    } else {
     // A later-issued native stage supersedes an earlier no-stage completion.
     const s=await b.get(morningKey);
     if(s){const v=await s.json();if(v.tracks?.some(t=>t.slug===slug))continue;}
    }
    const reference=validateMenuCompletion(p,JSON.parse(c),JSON.parse(original),existing,customerReference);
    const base=out.find(x=>x.track===p.track);
    // Do not let a missing/invalid issued stage quietly hide previously issued rows.
    if(existing.length&&!base)continue;
    const seen=new Set((base?.sequences||[]).map(seqKey));
    const added=reference.sequences.filter(x=>!seen.has(seqKey(x))).map(x=>{
     const off=closed(date,reference.post_times_by_race[x.start_race],now);
     return {...x,published_at:p.published_at,...(off?{wagering_closed:true,recommendation:'Wagering closed. '+x.recommendation,builder:{enabled:false,minimum_verified:false},tickets:x.tickets.map(t=>({...t,notes:'Wagering closed. '+t.notes}))}:{})};
    });
    if(base)base.sequences.push(...added);
    else if(added.length)out.push({...reference,sequences:added});
    const target=base||out.find(x=>x.track===p.track);target?.sequences.sort((a,b)=>a.start_race-b.start_race||a.end_race-b.end_race);
   }catch(e){console.warn('Native menu completion withheld',String(e).slice(0,120));}
  }
  cursor=list.truncated?list.cursor:undefined;
 }while(cursor);
 return out;
}

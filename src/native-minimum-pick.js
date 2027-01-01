import {mergeNativeMenuCompletions} from './native-menu-completion.js';
// Owner-authorized reference-only minimum. Separate from the official Pick receiver.
export const NATIVE_REFERENCE_POLICY="OWNER_DEFAULT_MINIMUM_50_CENTS_V1";
const need=(v,m)=>{if(!v)throw Error(m)};
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,"0")).join("");
const key=(d)=>"pick-tickets/native-reference-stage/"+d+".json";
// The morning stage remains immutable. A scratch revision is readable only
// after the existing atomic scratch receiver commits its complete receipt.
const nativeScratchKey=(d,s)=>'pick-tickets/native-scratch-stage/'+d+'/'+s+'.json';
const scratchReceiptRoot=(d,s)=>'production/scratch-release/'+d+'/'+s+'/';
const label="Assumed minimum; track minimum unverified";
const money=c=>"$"+(c/100).toFixed(2);
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-9;
const basis=new Set(["PRINTED_EXPLICIT","PINNED_EXISTING_TRACK_POOL_REGISTRY","PINNED_EXISTING_DECIMAL_CENT_NOTATION"]);
export const NATIVE_COMPETITIVE_EDITION="OWNER_TIMEFORM_COMPETITIVE_PICK_V2";
export function customerReference(tr,card,date,competitive=false){
 need(card.track_name===tr.track&&card.race_date===date,"Reference canonical identity");
 const fields=new Map();
 for(const r of card.races){
  const f=new Map(r.entries.map(e=>[e.program_number,e.win_probability_exact/100]));
  need(f.size===r.entries.length&&close([...f.values()].reduce((a,b)=>a+b,0),1),"Canonical field");
  fields.set(r.race_number,f);
 }
 const seen=new Set(),sequences=[];
 for(const row of tr.rows){
  const rs=row.races,u=row.unit_cents,t=row.ticket,min=Math.max(u,Math.ceil(50/u)*u);
  need(typeof row.name==="string"&&row.name.length>0&&row.name.length<=100&&Number.isSafeInteger(u)&&u>0&&(basis.has(row.unit_basis)||(competitive&&row.unit_basis==="OWNER_DEFAULT_BASE_50_CENTS"&&u===50))&&row.minimum_total_cents===min&&row.minimum_verified===false,"Reference policy");
  need([3,4,5,6].includes(rs.length)&&rs.every((r,i)=>Number.isSafeInteger(r)&&(competitive&&row.explicit_nonconsecutive===true?(i===0||r>rs[i-1]):r===rs[0]+i))&&t.legs.length===rs.length,"Reference pool");
  const id=JSON.stringify([row.name,rs,u]);need(!seen.has(id),"Duplicate reference");seen.add(id);
  let combos=1,hit=1;
  const legs=t.legs.map((leg,i)=>{
   const r=rs[i],f=fields.get(r),p=leg.programs;
   need(leg.race===r&&f&&[...f.keys()].every(k=>/^\d+$/.test(k))&&p.length&&new Set(p).size===p.length&&p.every(k=>f.has(k)),"Reference field");
   const cov=p.reduce((a,k)=>a+f.get(k),0);need(close(cov,Number(leg.coverage)),"Reference coverage");combos*=p.length;hit*=cov;
   return {race_number:r,programs:p};
  });
  need(Number.isSafeInteger(combos)&&combos===t.combinations&&combos*u===t.cost_cents&&t.cost_cents>=min&&close(hit,Number(t.projected_hit_rate)),"Reference arithmetic");
  const rate=(100*hit).toFixed(1)+"%",notice=label+" ("+money(min)+"). Confirm requirements before wagering.";
  if(competitive){
   need(["PLAY","CONDITIONAL","PASS"].includes(row.play_status),"Competitive classification");
   const race_fields=rs.map(r=>({race_number:r,programs:[...fields.get(r).keys()]}));
   const review_probabilities=Object.fromEntries(rs.map(r=>[String(r),Object.fromEntries([...fields.get(r)].map(([k,p])=>[k,p*100]))]));
   const assumed=row.unit_basis==="OWNER_DEFAULT_BASE_50_CENTS";
   const note=(assumed?"Base wager assumed $0.50. ":"")+"Minimum assumed "+money(min)+". Confirm track requirements.";
   sequences.push({name:row.name,start_race:rs[0],end_race:rs.at(-1),leg_races:rs,play_status:row.play_status,hit_rate_display:rate,recommendation:(row.play_status==="PASS"?"Pass. ":"")+note,minimum_total_cents:min,minimum_verified:false,minimum_basis:NATIVE_REFERENCE_POLICY,base_wager_assumed:assumed,reference_only:true,race_fields,review_probabilities,builder:{enabled:true,minimum_verified:false},tickets:[{role:"LEAN",title:"Rail & Rye Ticket",unit_cents:u,combinations:combos,total_cents:t.cost_cents,hit_rate_display:rate,notes:note,legs}]});
   continue;
  }
  sequences.push({name:row.name+" — reference",start_race:rs[0],end_race:rs.at(-1),leg_races:rs,play_status:"CONDITIONAL",hit_rate_display:rate,recommendation:notice,minimum_total_cents:min,minimum_verified:false,minimum_basis:NATIVE_REFERENCE_POLICY,reference_only:true,builder:{enabled:false,minimum_verified:false},tickets:[{role:"LEAN",title:"Reference — minimum unverified",unit_cents:u,combinations:combos,total_cents:t.cost_cents,hit_rate_display:rate,notes:notice,legs}]});
 }
 need(sequences.length>0,"Empty reference track");
 return {date,track:tr.track,reference_only:true,minimum_policy:NATIVE_REFERENCE_POLICY,post_times_by_race:Object.fromEntries(card.races.map(r=>[String(r.race_number),r.post_time_et])),sequences};
}
export async function readNativeMinimumPickCards(env,date,{now=Date.now(),beforeRelease=false}={}){
 if(!env?.CARDS_BUCKET||!/^\d{4}-\d{2}-\d{2}$/.test(date))return [];
 const b=env.CARDS_BUCKET,out=[];
 const prefix="pick-tickets/native-reference-stage/"+date+"/";
 const primary=await b.get(key(date));
 if(primary)try{out.push(...await readEdition(b,date,primary,null,now,beforeRelease));}catch(e){console.warn("Primary native Pick stage unavailable",String(e).slice(0,100));}
 let cursor;
 do{
  const listing=await b.list({prefix,cursor});
  for(const obj of listing.objects){
   const slug=obj.key.slice(prefix.length).replace(/\.json$/,"");
   if(!/^[a-z0-9-]+$/.test(slug)||obj.key!==prefix+slug+".json")continue;
   try{
    const f=await b.get(obj.key);if(!f)continue;
    const cards=await readEdition(b,date,f,slug,now,beforeRelease);
    for(const card of cards)if(!out.some(c=>c.track===card.track))out.push(card);
   }catch(e){console.warn("Native supplement held",slug,String(e).slice(0,100));}
  }
  cursor=listing.truncated?listing.cursor:undefined;
 }while(cursor);
 try{return await mergeNativeMenuCompletions(b,date,now,beforeRelease,out,customerReference);}catch(e){console.warn("Native menu completion unavailable",String(e).slice(0,100));return out;}
}
async function readEdition(b,date,f,slug,now,beforeRelease){
 const md=f.customMetadata||{},raw=await f.text(),packet=JSON.parse(raw);
 need(md.stage_only==="true"&&md.customer_publish_approved==="false"&&md.reference_policy===NATIVE_REFERENCE_POLICY&&await sha(raw)===md.sha256&&packet.policy===NATIVE_REFERENCE_POLICY&&packet.date===date&&packet.release_at===md.release_at&&packet.source_sha256===md.source_sha256,"Reference stage seal");
 if(!beforeRelease&&Date.parse(packet.release_at)>now)return [];
 const mf=await b.get("projections/qa/"+date+(slug?"/supplements/"+slug:"")+"/staged-release.json");need(mf&&mf.customMetadata?.customer_publish_approved==="true"&&mf.customMetadata?.release_at===packet.release_at,"Reference manifest");
 const m=JSON.parse(await mf.text());need(m.scope==="OWNER_TIMEFORM_NATIVE_CORE_V1"&&m.status==="VERIFIED_STAGED"&&m.race_date===date&&m.release_at===packet.release_at&&m.source_sha256===packet.source_sha256,"Reference manifest binding");
 if(slug)need(packet.tracks.length===1&&packet.tracks[0].slug===slug&&m.tracks.length===1&&m.tracks[0].slug===slug,"Supplement track scope");
 const out=[];
 for(const tr of packet.tracks){
  try{
   need(/^[a-z0-9-]+$/.test(tr.slug),"Reference slug");
   // Never replace or restore over an issued official edition.
   if(await b.head("racing-intelligence/product-tabs/pick-tickets/"+date+"/"+tr.slug+".json"))continue;
   const mt=m.tracks.find(x=>x.slug===tr.slug);need(mt?.name===tr.track&&mt.dashboard_sha256===tr.source_card_sha256,"Reference track pin");
   const ck="projections/dashboard/"+date+"/"+tr.slug+".json",o=await b.get(ck);need(o&&o.customMetadata?.customer_publish_approved==="true","Reference source approval");
   const c=await o.text(),cardSha=await sha(c);
   const competitive=packet.edition===NATIVE_COMPETITIVE_EDITION;
   need(competitive?md.edition===NATIVE_COMPETITIVE_EDITION:!packet.edition&&!md.edition,"Competitive edition seal");
   if(cardSha===tr.source_card_sha256){
    need(o.customMetadata?.release_at===packet.release_at,"Reference morning release approval");
    out.push(customerReference(tr,JSON.parse(c),date,competitive));continue;
   }
   need(competitive&&o.customMetadata?.stage==="SCRATCH_FINAL","Reference source changed");
   const root=scratchReceiptRoot(date,tr.slug),latest=await b.get(root+"latest.json");
   need(latest?.customMetadata?.customer_publish_approved==="true","Native scratch release not committed");
   const rr=await latest.text(),release=JSON.parse(rr);
   need(await sha(rr)===latest.customMetadata.content_sha256&&release.status==="VERIFIED_SCRATCH_RELEASE"&&release.date===date&&release.slug===tr.slug&&release.track===tr.track&&/^[a-f0-9]{64}$/.test(release.packet_sha256)&&release.objects?.[ck]===cardSha,"Native scratch release receipt identity");
   const imm=await b.get(root+"receipts/"+release.packet_sha256+".json");
   need(imm?.customMetadata?.customer_publish_approved==="true"&&imm.customMetadata.content_sha256===latest.customMetadata.content_sha256&&await imm.text()===rr,"Native scratch immutable receipt");
   const sk=nativeScratchKey(date,tr.slug),rev=await b.get(sk);
   need(rev?.customMetadata?.customer_publish_approved==="true","Native scratch stage approval");
   const sr=await rev.text(),v=JSON.parse(sr),h=await sha(sr);
   need(h===release.objects[sk]&&h===rev.customMetadata.content_sha256&&v.policy==="OWNER_TIMEFORM_NATIVE_SCRATCH_PICK_V1"&&v.date===date&&v.original_stage_sha256===md.sha256&&v.original_card_sha256===tr.source_card_sha256&&v.track.slug===tr.slug&&v.track.track===tr.track&&v.track.source_card_sha256===cardSha,"Native scratch stage binding");
   const key=r=>JSON.stringify([r.name,r.races,r.unit_cents,r.unit_basis,r.minimum_total_cents,r.minimum_verified]);
   need(v.track.rows.length===tr.rows.length&&v.track.rows.every((r,i)=>key(r)===key(tr.rows[i])),"Native scratch original menu closure");
   out.push(customerReference(v.track,JSON.parse(c),date,true));
  }catch(e){console.warn("Native Pick reference held",tr.slug,String(e).slice(0,100));}
 }
 return out;
}



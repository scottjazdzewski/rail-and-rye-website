// Register only authenticated supplemental products; never alter original edition.
import {publishGPTProductCatalogEntry} from "./gpt-product-catalog.js";
import {readNativeMinimumPickCards} from "./native-minimum-pick.js";
import {releaseAt3amEastern,pdfExpiryFromRaceDate,racePdfExpired} from "./publication-schedule.js";
const need=(v,m)=>{if(!v)throw Error(m)};
const sha=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))),x=>x.toString(16).padStart(2,"0")).join("");
const approved=o=>o?.customMetadata?.customer_publish_approved==="true";
export async function qualifySupplement(b,day,slug,now){
 const root="projections/qa/"+day, main=await b.get(root+"/staged-release.json"), mf=await b.get(root+"/supplements/"+slug+"/staged-release.json");
 need(approved(main)&&approved(mf),"Supplement stage approval");
 const m=await mf.json(),primary=await main.json(),t=m.tracks?.[0],due=releaseAt3amEastern(day,0)?.replace(" ","T")+"Z";
 need(primary.scope==="OWNER_TIMEFORM_NATIVE_CORE_V1"&&primary.status==="VERIFIED_STAGED"&&primary.race_date===day&&primary.tracks.every(x=>x.slug!==slug),"Original stage scope");
 need(m.scope==="OWNER_TIMEFORM_NATIVE_CORE_V1"&&m.status==="VERIFIED_STAGED"&&m.race_date===day&&m.release_at===due&&mf.customMetadata.release_at===due&&m.tracks?.length===1&&t.slug===slug&&typeof t.name==="string","Supplement manifest");
 const receipt=await b.get("production/native-supplements/"+day+"/"+slug+"/delivery.json");
 need(approved(receipt),"Supplement durable delivery");
 const rr=await receipt.text(),r=JSON.parse(rr);
 need(await sha(rr)===receipt.customMetadata.sha256&&r.status==="STORAGE_READBACK_VERIFIED"&&r.date===day&&r.slug===slug,"Supplement delivery binding");
 const ck="projections/dashboard/"+day+"/"+slug+".json",fk="projections/f4-ordered/"+day+"/"+slug+".json",bk="race-day-pulse/prescratch/"+day+"/"+slug+".json";
 const [card,model,base]=await Promise.all([b.get(ck),b.get(fk),b.get(bk)]);
 need(approved(card)&&approved(model)&&base?.customMetadata?.stage==="PRESCRATCH_PULSE_BASE"&&base.customMetadata.original_source_sha256===t.dashboard_sha256,"Supplement card approval");
 const [cb,fb,bb]=await Promise.all([card.text(),model.text(),base.text()]),c=JSON.parse(cb),f=JSON.parse(fb);
 need(await sha(bb)===t.dashboard_sha256&&c.race_date===day&&c.track_name===t.name&&f.date===day&&f.track_name===t.name&&c.races?.length===t.races&&f.f4_receipt_sha256===c.model_receipts?.f4_sha256,"Supplement card identity");
 const ch=await sha(cb),fh=await sha(fb);
 if(ch===t.dashboard_sha256){need(fh===t.ordered_sha256&&card.customMetadata.release_at===due&&c.projection_status==="prescratch"&&c.races.reduce((n,x)=>n+x.entries.length,0)===t.runners,"Morning supplement identity");}
 else{
  const dir="production/scratch-release/"+day+"/"+slug+"/",latest=await b.get(dir+"latest.json");
  need(approved(latest)&&card.customMetadata.stage==="SCRATCH_FINAL","Scratch supplement approval");
  const raw=await latest.text(),s=JSON.parse(raw),hash=await sha(raw);
  need(hash===latest.customMetadata.content_sha256&&s.status==="VERIFIED_SCRATCH_RELEASE"&&s.date===day&&s.slug===slug&&s.track===t.name&&/^[a-f0-9]{64}$/.test(s.packet_sha256)&&s.objects?.[ck]===ch&&s.objects?.[fk]===fh,"Scratch supplement receipt");
  const imm=await b.get(dir+"receipts/"+s.packet_sha256+".json");
  need(approved(imm)&&imm.customMetadata.content_sha256===hash&&await imm.text()===raw,"Immutable scratch receipt");
 }
 return {track:t.name,slug};
}
export async function syncNativeSupplementCatalog(env,now=Date.now()){
 const b=env?.CARDS_BUCKET;if(!b||!env?.STORE_DB)return {registered:0};let registered=0;
 const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(now));
 for(const date of [day,new Date(Date.parse(day+"T00:00:00Z")+86400000).toISOString().slice(0,10)]){
  if(racePdfExpired(pdfExpiryFromRaceDate(date),now))continue;
  const prefix="projections/qa/"+date+"/supplements/";let cursor;
  do{
   const list=await b.list({prefix,cursor});
   for(const o of list.objects){
    const tail=o.key.slice(prefix.length),match=tail.match(/^([a-z0-9-]+)\/staged-release\.json$/);if(!match)continue;
    const slug=match[1],marker=prefix+slug+"/catalog.json";if(await b.head(marker))continue;
    try{
     const t=await qualifySupplement(b,date,slug,now);
     const cards=await readNativeMinimumPickCards(env,date,{now,beforeRelease:true});
     need(cards.some(c=>c.track===t.track),"Verified supplement Pick edition missing");
     const result=[];
     for(const category of ["Race Cards","Pick Tickets"]){
      const p=await publishGPTProductCatalogEntry(env,{category,race_date:date,track:t.track});
      need(p.published&&p.id,"Supplement catalog registration");result.push({category,id:p.id});
     }
     await b.put(marker,JSON.stringify({date,slug,track:t.track,products:result}),{httpMetadata:{contentType:"application/json",cacheControl:"private,no-store"}});
     registered+=result.length;
    }catch(e){console.warn("Native supplement catalog held",slug,String(e?.message||e).slice(0,160));}
   }
   cursor=list.truncated?list.cursor:undefined;
  }while(cursor);
 }
 return {registered};
}

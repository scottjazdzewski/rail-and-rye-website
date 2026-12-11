import {verifyFinalFieldReceipt,requireFinalPickField} from "./pick-final-field-gate.js";
import {requireSSRERelease} from "./ssre-release-gate.js";
import {readMemberProjectionCards} from "./projections.js";
import {readPublishedPickTicketCards} from "./pick-tickets.js";
import {assertCurrentProductParity} from "./production-parity.js";
import {publishGPTProductCatalogEntry} from "./gpt-product-catalog.js";
import {pdfExpiryFromRaceDate,racePdfExpired,releaseAt3amEastern} from "./publication-schedule.js";
const slugPattern=/^[a-z0-9-]{1,80}$/;
const hashPattern=/^[a-f0-9]{64}$/;
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
function dates(now){
 const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(now));
 return [today,new Date(Date.parse(today+"T00:00:00Z")+86400000).toISOString().slice(0,10)];
}
export async function syncStagedRaceCardCatalog(env,now=Date.now()){
 if(!env?.STORE_DB||!env?.CARDS_BUCKET)return {registered:0};
 let registered=0;
 for(const race_date of dates(now)){
  const prefix="projections/qa/"+race_date+"/";
  const file=await env.CARDS_BUCKET.get(prefix+"staged-release.json");
  if(!file||file.customMetadata?.customer_publish_approved!=="true")continue;
  const receipt=await file.json(), expiry=pdfExpiryFromRaceDate(race_date);
  if(receipt.schema_version!==1||receipt.status!=="VERIFIED_STAGED"||receipt.race_date!==race_date||
     !expiry||racePdfExpired(expiry,now)||!Array.isArray(receipt.tracks)||receipt.tracks.length<1||receipt.tracks.length>25)continue;
  const due=releaseAt3amEastern(race_date,0);
  if(!due||receipt.release_at!==due.replace(" ","T")+"Z")throw Error("Staged release does not match 3AM Eastern");
  const old=await env.CARDS_BUCKET.get(prefix+"staged-catalog-receipt.json");
  if(old){const proof=await old.json();if(proof.race_date===race_date&&proof.release_at===receipt.release_at&&proof.tracks?.length===receipt.tracks.length&&proof.source_sha256===receipt.source_sha256)continue;}
  const seen=new Set(),ready=[];
  for(const t of receipt.tracks){
   if(!slugPattern.test(t.slug)||seen.has(t.slug)||typeof t.name!=="string"||!t.name||
      !hashPattern.test(t.dashboard_sha256)||!hashPattern.test(t.ordered_sha256))throw Error("Invalid staged track manifest");
   seen.add(t.slug);
   const [card,model]=await Promise.all([env.CARDS_BUCKET.get("projections/dashboard/"+race_date+"/"+t.slug+".json"),env.CARDS_BUCKET.get("projections/f4-ordered/"+race_date+"/"+t.slug+".json")]);
   if(!card||!model||card.customMetadata?.customer_publish_approved!=="true"||
      card.customMetadata?.release_at!==receipt.release_at)throw Error("Staged track lacks authorization");
   const [cb,fb]=await Promise.all([card.arrayBuffer(),model.arrayBuffer()]);
   if(await digest(cb)!==t.dashboard_sha256||await digest(fb)!==t.ordered_sha256)throw Error("Staged track hash differs");
   const c=JSON.parse(new TextDecoder().decode(cb)),f=JSON.parse(new TextDecoder().decode(fb));
   if(c.race_date!==race_date||c.track_name!==t.name||c.projection_status!=="prescratch"||c.races?.length!==t.races||
      c.races.reduce((n,r)=>n+r.entries.length,0)!==t.runners||f.track_name!==t.name||f.date!==race_date)throw Error("Staged track identity differs");
   ready.push(t);
  }
  const products=[];
  for(const t of ready){
   const p=await publishGPTProductCatalogEntry(env,{category:"Race Cards",race_date,track:t.name});
   if(!p.published||!p.id||(Date.parse(receipt.release_at)>now&&p.release_at!==due))throw Error("Catalog scheduling mismatch");
   products.push({track:t.name,id:p.id,release_at:p.release_at});registered++;
  }
  const proof={race_date,source_sha256:receipt.source_sha256,release_at:receipt.release_at,tracks:products,registered_at:new Date().toISOString()};
  await env.CARDS_BUCKET.put(prefix+"staged-catalog-receipt.json",JSON.stringify(proof),{httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"}});
 }
 registered+=await syncDecember5CardSupplements(env,now);
 return {registered};
}

// One-time owner-authorized November 30 early release for Fantasy development.
// Leave the staged manifest, F4, today's cards, other categories, bundles and
// all subsequent dates on their original schedules.
export async function releaseNovember30CardsEarly(env,now=Date.now()){
 const date="2026-11-30",due="2026-11-30T08:00:00Z",sqlDue="2026-11-30 08:00:00";
 if(now<Date.parse("2026-11-30T03:27:00Z")||now>=Date.parse(due)||!env?.STORE_DB||!env?.CARDS_BUCKET)return;
 const prefix="projections/qa/"+date+"/",proofKey=prefix+"owner-early-release-receipt.json";
 if(await env.CARDS_BUCKET.get(proofKey))return;
 const expected=new Map([["Mountaineer",[8,70]],["Mahoning Valley",[8,64]],["Parx Racing",[9,66]],["Zia Park",[10,82]]]);
 const need=(ok,msg)=>{if(!ok)throw Error("November 30 early release: "+msg);};
 const [mf,qf]=await Promise.all([env.CARDS_BUCKET.get(prefix+"staged-release.json"),env.CARDS_BUCKET.get(prefix+"staged-catalog-receipt.json")]);
 need(mf&&qf&&mf.customMetadata?.customer_publish_approved==="true","stage missing");
 const m=await mf.json(),q=await qf.json();
 need(m.status==="VERIFIED_STAGED"&&m.scope==="VERIFIED_COMPLETE_SLATE"&&m.race_date===date&&q.race_date===date&&m.release_at===due&&q.release_at===due&&m.source_sha256===q.source_sha256&&m.tracks.length===4&&q.tracks.length===4,"stage identity");
 need(new Set(m.tracks.map(t=>t.name)).size===4&&new Set(q.tracks.map(t=>t.track)).size===4&&m.tracks.every(t=>expected.has(t.name))&&q.tracks.every(t=>expected.has(t.track)&&t.release_at===sqlDue),"track identity");
 const ids=[];
 for(const t of m.tracks){
  const [c,f]=await Promise.all([env.CARDS_BUCKET.get("projections/dashboard/"+date+"/"+t.slug+".json"),env.CARDS_BUCKET.get("projections/f4-ordered/"+date+"/"+t.slug+".json")]);
  need(c&&f&&c.customMetadata?.customer_publish_approved==="true"&&c.customMetadata?.release_at===due&&f.customMetadata?.release_at===due,"card approval");
  const [cb,fb]=await Promise.all([c.arrayBuffer(),f.arrayBuffer()]);
  need(await digest(cb)===t.dashboard_sha256&&await digest(fb)===t.ordered_sha256,"hash mismatch");
  const card=JSON.parse(new TextDecoder().decode(cb)),model=JSON.parse(new TextDecoder().decode(fb)),[nr,nh]=expected.get(t.name);
  need(card.race_date===date&&card.track_name===t.name&&card.races.length===nr&&card.races.reduce((n,r)=>n+r.entries.length,0)===nh&&card.swd_interim_policy?.gamma===0.925&&model.f4_receipt_sha256===card.model_receipts?.f4_sha256,"scoring identity");
  ids.push(q.tracks.find(v=>v.track===t.name).id);
 }
 need(new Set(ids).size===4&&ids.every(id=>/^[a-f0-9-]{36}$/i.test(id)),"catalog ids");
 const db=env.STORE_DB,marks=ids.map(()=>"?").join(","),stamp=new Date(now).toISOString().replace("T"," ").slice(0,19);
 const read=()=>db.prepare("SELECT p.id,p.track,p.status,p.category,p.race_date,p.pdf_expires_at,s.release_at FROM products p JOIN product_release_schedule s ON p.id=s.product_id WHERE p.id IN ("+marks+")").bind(...ids).all();
 const before=(await read()).results||[];
 need(before.length===4&&new Set(before.map(r=>r.track)).size===4&&before.every(r=>expected.has(r.track)&&r.status==="published"&&r.category==="Race Cards"&&r.race_date===date&&r.pdf_expires_at==="2026-12-01 08:00:00"&&(r.release_at===sqlDue||r.release_at<=stamp)),"catalog state");
 await db.prepare("UPDATE product_release_schedule SET release_at=? WHERE product_id IN ("+marks+") AND release_at=? AND (SELECT COUNT(*) FROM products WHERE id IN ("+marks+") AND category='Race Cards' AND race_date=? AND status='published')=4").bind(stamp,...ids,sqlDue,...ids,date).run();
 const after=(await read()).results||[];
 need(after.length===4&&after.every(r=>r.release_at<=stamp),"D1 readback");
 await env.CARDS_BUCKET.put(proofKey,JSON.stringify({status:"VERIFIED_EARLY_RELEASE",race_date:date,original_release_at:due,verified_at:new Date(now).toISOString(),tracks:after.map(r=>({track:r.track,id:r.id,release_at:r.release_at})),races:35,runners:282,source_sha256:m.source_sha256}),{httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"}});
}

/* Late-supplied December 1 track: register only the independently certified
   supplement. Do not rewrite the original four-track stage or other products. */
let mvrSupplementDone=false,mvrSupplementPending=null,mvrSupplementAttempt=0;
export async function syncDecember1MvrSupplement(env,now=Date.now()){
 const date="2026-12-01",due=date+"T08:00:00Z",slug="mahoning-valley",name="Mahoning Valley";
 if(now<Date.parse(due)||now>=Date.parse("2026-12-02T08:00:00Z")||!env?.STORE_DB||!env?.CARDS_BUCKET||mvrSupplementDone)return {registered:0};
 if(mvrSupplementPending)return mvrSupplementPending;
 if(now-mvrSupplementAttempt<15000)return {registered:0};
 mvrSupplementAttempt=now;
 mvrSupplementPending=(async()=>{
  const prefix="projections/qa/"+date+"/",key=prefix+"supplemental-release/"+slug+".json",proofKey=prefix+"supplemental-catalog/"+slug+".json";
  const file=await env.CARDS_BUCKET.get(key);
  if(!file)return {registered:0};
  const bytes=await file.arrayBuffer(),r=JSON.parse(new TextDecoder().decode(bytes)),t=r.track;
  if(file.customMetadata?.customer_publish_approved!=="true"||r.schema_version!==1||r.status!=="VERIFIED_SUPPLEMENT"||r.race_date!==date||r.release_at!==due||r.source_sha256!=="d77d7e3a46fb745e50493a15a16ff420466b875688c96bfebaf6d32813d6335f"||t?.slug!==slug||t.name!==name||t.races!==8||t.runners!==54||!hashPattern.test(t.dashboard_sha256)||!hashPattern.test(t.ordered_sha256))throw Error("MVR supplemental manifest rejected");
  const receiptHash=await digest(bytes),old=await env.CARDS_BUCKET.get(proofKey);
  if(old){const p=await old.json();if(p.supplement_sha256===receiptHash&&p.product_id){mvrSupplementDone=true;return {registered:0}}}
  const original=await env.CARDS_BUCKET.get(prefix+"staged-release.json");
  if(!original||await digest(await original.arrayBuffer())!==r.original_manifest_sha256)throw Error("MVR original stage binding");
  const [card,model]=await Promise.all([env.CARDS_BUCKET.get("projections/dashboard/"+date+"/"+slug+".json"),env.CARDS_BUCKET.get("projections/f4-ordered/"+date+"/"+slug+".json")]);
  if(!card||!model||card.customMetadata?.customer_publish_approved!=="true"||model.customMetadata?.customer_publish_approved!=="true"||card.customMetadata?.source_sha256!==r.source_sha256||model.customMetadata?.source_sha256!==r.source_sha256||card.customMetadata?.release_at!==due||model.customMetadata?.release_at!==due)throw Error("MVR supplemental source approval missing");
  const [cb,fb]=await Promise.all([card.arrayBuffer(),model.arrayBuffer()]);
  if(await digest(cb)!==t.dashboard_sha256||await digest(fb)!==t.ordered_sha256)throw Error("MVR supplemental object hash mismatch");
  const c=JSON.parse(new TextDecoder().decode(cb)),f=JSON.parse(new TextDecoder().decode(fb));
  if(c.race_date!==date||c.track_name!==name||c.projection_status!=="prescratch"||c.races?.length!==8||c.races.reduce((n,x)=>n+x.entries.length,0)!==54||f.date!==date||f.track_name!==name||f.scratch_state!=="PRESCRATCH"||f.f4_receipt_sha256!==c.model_receipts?.f4_sha256||c.swd_interim_policy?.gamma!==0.925)throw Error("MVR supplemental card identity");
  const p=await publishGPTProductCatalogEntry(env,{category:"Race Cards",race_date:date,track:name});
  if(!p.published||!p.id||p.release_at)throw Error("MVR supplemental catalog registration");
  await env.CARDS_BUCKET.put(proofKey,JSON.stringify({race_date:date,track:name,product_id:p.id,supplement_sha256:receiptHash,registered_at:new Date().toISOString()}),{httpMetadata:{contentType:"application/json",cacheControl:"private,no-store"}});
  mvrSupplementDone=true;return {registered:1};
 })().finally(()=>{mvrSupplementPending=null});
 return mvrSupplementPending;
}

/* Late card registration: verified scratch-final storage, existing D1 bindings,
   current configured prices. Never create products from unverified inputs. */
let mvr1202Done=false,mvr1202Pending=null,mvr1202Attempt=0;
export async function syncDecember2MvrSupplement(env,now=Date.now()){
 const date="2026-12-02",name="Mahoning Valley",slug="mahoning-valley";
 if(now<Date.parse(date+"T08:00:00Z")||now>=Date.parse(date+"T17:15:00Z")||!env?.STORE_DB||!env?.CARDS_BUCKET||mvr1202Done)return {registered:0};
 if(mvr1202Pending)return mvr1202Pending;
 if(now-mvr1202Attempt<15000)return {registered:0};
 mvr1202Attempt=now;
 const b=env.CARDS_BUCKET,root="production/supplements/"+date+"/"+slug+"/",need=(v,m)=>{if(!v)throw Error("Mahoning 1202: "+m);};
 mvr1202Pending=(async()=>{
  const receipt=await b.get(root+"catalog-intake.json");if(!receipt)return {registered:0};
  const raw=await receipt.arrayBuffer(),hash=await digest(raw),r=JSON.parse(new TextDecoder().decode(raw));
  need(receipt.customMetadata?.customer_publish_approved==="true"&&receipt.customMetadata?.sha256===hash&&r.schema_version===1&&r.status==="VERIFIED_SUPPLEMENT_STORAGE"&&r.race_date===date&&r.track===name&&r.races===8&&r.runners===58&&r.scratches===5&&r.sequences===10&&r.radar===2&&r.target===1,"intake identity");
  const done=await b.get(root+"catalog-receipt.json");if(done){const d=await done.json();if(d.intake_sha256===hash&&d.products?.length===2){mvr1202Done=true;return {registered:0};}}
  const ck="projections/dashboard/"+date+"/"+slug+".json",fk="projections/f4-ordered/"+date+"/"+slug+".json",qk="projections/qa/"+date+"/final-fields/"+slug+".json",pk="racing-intelligence/product-tabs/pick-tickets/"+date+"/"+slug+".json";
  const keys=[ck,fk,qk,pk,root+"pick-menu.json","racing-intelligence/product-tabs/longshot-radar/"+date+".json","racing-intelligence/product-tabs/target-list/"+date+".json"];
  const data={};
  for(const k of keys){
   const o=await b.get(k);need(o&&o.customMetadata?.customer_publish_approved==="true","missing approved object "+k);
   const bytes=await o.arrayBuffer();need(hashPattern.test(r.objects?.[k])&&await digest(bytes)===r.objects[k],"object checksum mismatch "+k);data[k]=JSON.parse(new TextDecoder().decode(bytes));
  }
  const c=data[ck],f=data[fk],q=data[qk],p=data[pk],m=data[root+"pick-menu.json"];
  need(r.dashboard_sha256===r.objects[ck]&&r.ordered_sha256===r.objects[fk]&&q.dashboard_sha256===r.dashboard_sha256&&q.ordered_sha256===r.ordered_sha256&&q.official_changes_sha256===r.official_changes_sha256&&c.track_name===name&&c.race_date===date&&c.races.length===8&&c.races.reduce((n,v)=>n+v.entries.length,0)===58&&c.races.reduce((n,v)=>n+v.scratches.length,0)===5,"field identity");
  verifyFinalFieldReceipt(q,c,f,now);requireSSRERelease(q,c,f);
  need(m.status==="VERIFIED_FINAL_SOURCE_MENU"&&m.sequence_count===10&&m.dashboard_sha256===r.dashboard_sha256&&m.customer_sha256===r.objects[pk]&&p.sequences.length===10,"wagering menu");
  const member=(await readMemberProjectionCards(env,[{id:"mvr1202-qa",category:"Race Cards",race_date:date,track:name}])).filter(v=>v.product_id==="mvr1202-qa"&&v.card.track_name===name&&v.race_date===date);
  need(member.length===1&&member[0].card.races.length===8&&member[0].card.races.reduce((n,v)=>n+v.entries.length,0)===58,"customer Race Card reader");
  const picks=(await readPublishedPickTicketCards(env,date)).filter(v=>v.track===name);
  need(picks.length===1&&picks[0].sequences.length===10&&!picks[0].last_published_reference,"customer Pick reader");
  await requireFinalPickField(env,p,{publishedAt:r.published_at,now});
  await assertCurrentProductParity(env,date,"Pick Tickets",p);
  await assertCurrentProductParity(env,date,"Longshot Radar",data[keys[5]]);
  await assertCurrentProductParity(env,date,"Target List",data[keys[6]]);
  const products=[];
  for(const category of ["Race Cards","Pick Tickets"]){
   const p=await publishGPTProductCatalogEntry(env,{category,race_date:date,track:name});need(p.published&&p.id&&!p.release_at,"live catalog registration "+category);products.push({id:p.id,category});
  }
  await b.put(root+"catalog-receipt.json",JSON.stringify({status:"VERIFIED_CATALOG_REGISTERED",race_date:date,track:name,intake_sha256:hash,products,registered_at:new Date(now).toISOString()}),{httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"},customMetadata:{customer_publish_approved:"true"}});
  mvr1202Done=true;return {registered:2};
 })().finally(()=>{mvr1202Pending=null});
 return mvr1202Pending;
}

// Dec 5 source recovery only; keep initial manifest and all issued tracks immutable.
async function syncDecember5CardSupplements(env,now){
 const date="2026-12-05",due=date+"T08:00:00Z",source="68f85a6b3ff3426bee04dec69a731a3228b7684446633b302c617ae49b0c96dd",parent="211978ce0ecc4a05c5be7116c84bc4f33edc9385d4a6acd835f7b54f71983cdf";
 if(now<Date.parse(due)||now>=Date.parse("2026-12-06T08:00:00Z"))return 0;
 const b=env.CARDS_BUCKET,prefix="projections/qa/"+date+"/";let count=0;
 for(const [slug,name,nr,nh] of [["charles-town","Charles Town",8,74],["gulfstream-park","Gulfstream Park",11,87],["los-alamitos-race-course","Los Alamitos Race Course",10,79]]){
  const proofKey=prefix+"supplemental-catalog/"+slug+".json";
  if(await b.get(proofKey))continue;
  const o=await b.get(prefix+"supplemental-release/"+slug+".json");if(!o)continue;
  const raw=await o.arrayBuffer(),r=JSON.parse(new TextDecoder().decode(raw)),t=r.track;
  if(o.customMetadata?.customer_publish_approved!=="true"||r.schema_version!==1||r.status!=="VERIFIED_SUPPLEMENT"||r.race_date!==date||r.release_at!==due||r.source_sha256!==source||r.original_manifest_sha256!==parent||t?.slug!==slug||t.name!==name||t.races!==nr||t.runners!==nh||!hashPattern.test(t.dashboard_sha256)||!hashPattern.test(t.ordered_sha256))throw Error("Dec 5 supplemental manifest mismatch "+slug);
  const original=await b.get(prefix+"staged-release.json");if(!original||await digest(await original.arrayBuffer())!==parent)throw Error("Dec 5 original parent mismatch");
  const [c,f]=await Promise.all([b.get("projections/dashboard/"+date+"/"+slug+".json"),b.get("projections/f4-ordered/"+date+"/"+slug+".json")]);
  if(!c||!f||c.customMetadata?.customer_publish_approved!=="true"||f.customMetadata?.customer_publish_approved!=="true"||c.customMetadata?.source_sha256!==source||f.customMetadata?.source_sha256!==source||c.customMetadata?.release_at!==due||f.customMetadata?.release_at!==due||c.customMetadata?.pci_policy!=="RR_PCI_V08_MORNING_FROZEN")throw Error("Dec 5 supplement authority "+slug);
  const [cb,fb]=await Promise.all([c.arrayBuffer(),f.arrayBuffer()]);if(await digest(cb)!==t.dashboard_sha256||await digest(fb)!==t.ordered_sha256)throw Error("Dec 5 supplement bytes "+slug);
  const card=JSON.parse(new TextDecoder().decode(cb)),model=JSON.parse(new TextDecoder().decode(fb));
  if(card.race_date!==date||card.track_name!==name||card.projection_status!=="prescratch"||card.races.length!==nr||card.races.reduce((n,x)=>n+x.entries.length,0)!==nh||model.date!==date||model.track_name!==name||model.f4_receipt_sha256!==card.model_receipts?.f4_sha256)throw Error("Dec 5 supplement identity "+slug);
  const p=await publishGPTProductCatalogEntry(env,{category:"Race Cards",race_date:date,track:name});if(!p.published||!p.id)throw Error("Dec 5 catalog registration "+slug);
  await b.put(proofKey,JSON.stringify({race_date:date,track:name,product_id:p.id,supplement_sha256:await digest(raw),registered_at:new Date(now).toISOString()}),{httpMetadata:{contentType:"application/json",cacheControl:"private,no-store"}});count++;
 }
 return count;
}

/* Date-bound late source supplement, no changes to the original daily stage. */
export async function syncDecember11OaklawnSupplement(env,now=Date.now()){
 const date="2026-12-11",name="Oaklawn Park",slug="oaklawn-park",b=env.CARDS_BUCKET;
 if(!env.STORE_DB||!b||now<Date.parse(date+"T08:00:00Z")||now>=Date.parse("2026-12-12T08:00:00Z"))return {registered:0};
 const root="production/supplements/"+date+"/"+slug+"/",o=await b.get(root+"catalog-intake.json");if(!o)return {registered:0};
 const bytes=await o.arrayBuffer(),hash=await digest(bytes),r=JSON.parse(new TextDecoder().decode(bytes)),need=(v,m)=>{if(!v)throw Error("Oaklawn supplement: "+m)};
 need(o.customMetadata?.customer_publish_approved==="true"&&o.customMetadata?.sha256===hash&&r.schema_version===1&&r.status==="VERIFIED_SUPPLEMENT_STORAGE"&&r.race_date===date&&r.track===name&&r.races===10&&r.runners===88&&r.scratches===8&&r.sequences===15,"intake");
 const done=await b.get(root+"catalog-receipt.json");if(done){const d=await done.json();if(d.intake_sha256===hash&&d.products?.length===2)return {registered:0};}
 const ck="projections/dashboard/"+date+"/"+slug+".json",fk="projections/f4-ordered/"+date+"/"+slug+".json",qk="projections/qa/"+date+"/final-fields/"+slug+".json",pk="racing-intelligence/product-tabs/pick-tickets/"+date+"/"+slug+".json";
 const keys=[ck,fk,qk,pk,root+"pick-menu.json","race-day-pulse/same-state/"+date+"/"+slug+".json"],data={};
 for(const k of keys){const z=await b.get(k);need(z&&z.customMetadata?.customer_publish_approved==="true","approval "+k);const raw=await z.arrayBuffer();need(hashPattern.test(r.objects?.[k])&&await digest(raw)===r.objects[k],"object hash "+k);data[k]=JSON.parse(new TextDecoder().decode(raw));}
 const c=data[ck],f=data[fk],q=data[qk],p=data[pk],m=data[keys[4]];
 need(c.race_date===date&&c.track_name===name&&c.races.length===10&&c.races.reduce((n,v)=>n+v.entries.length,0)===88&&c.races.reduce((n,v)=>n+v.scratches.length,0)===8&&q.dashboard_sha256===r.objects[ck]&&q.ordered_sha256===r.objects[fk],"field identity");
 verifyFinalFieldReceipt(q,c,f,now);requireSSRERelease(q,c,f);
 need(m.status==="VERIFIED_FINAL_SOURCE_MENU"&&m.sequence_count===15&&m.dashboard_sha256===r.objects[ck]&&m.customer_sha256===r.objects[pk]&&p.sequences.length===15,"menu");
 const member=await readMemberProjectionCards(env,[{id:"oaklawn-qa",category:"Race Cards",race_date:date,track:name}]);need(member.some(v=>v.card.track_name===name&&v.card.races.length===10),"card reader");
 const picks=(await readPublishedPickTicketCards(env,date)).filter(v=>v.track===name);need(picks.length===1&&picks[0].sequences.length===15&&!picks[0].last_published_reference,"pick reader");
 await requireFinalPickField(env,p,{publishedAt:r.published_at,now});await assertCurrentProductParity(env,date,"Pick Tickets",p);
 const products=[];for(const category of ["Race Cards","Pick Tickets"]){const v=await publishGPTProductCatalogEntry(env,{category,race_date:date,track:name});need(v.published&&v.id&&!v.release_at,"catalog "+category);products.push({id:v.id,category});}
 await b.put(root+"catalog-receipt.json",JSON.stringify({status:"VERIFIED_CATALOG_REGISTERED",race_date:date,track:name,intake_sha256:hash,products,registered_at:new Date(now).toISOString()}),{httpMetadata:{contentType:"application/json",cacheControl:"private,no-store"},customMetadata:{customer_publish_approved:"true"}});
 return {registered:2};
}

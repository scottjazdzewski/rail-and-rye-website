// Date-scoped, owner-approved private Radar stage preparation.
import {validateLongshotEdition,verifyRadarAgainstStoredTri,publishGPTLongshotRadarTab} from "./longshot-radar.js";
import {publishGPTProductCatalogEntry} from "./gpt-product-catalog.js";
import {releaseAt3amEastern,pdfExpiryFromRaceDate,racePdfExpired,ensureReleaseSchedule} from "./publication-schedule.js";
const prefix="intelligence/longshot-radar/staging/",reviewPrefix="intelligence/longshot-radar/review/",customerPrefix="racing-intelligence/product-tabs/longshot-radar/";
const check=(v,m)=>{if(!v)throw Error(m)};
const sha=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))),x=>x.toString(16).padStart(2,"0")).join("");
function dates(now){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 const day=Date.UTC(+p.year,+p.month-1,+p.day);
 return [day,day+86400000].map(x=>new Date(x).toISOString().slice(0,10));
}
// Owner authorized the independently certified Nov 30 Radar stage. Keep this
// exception bound to that exact immutable edition and complete TRI/F4 evidence.
export async function verifyIndependentNovember30Radar(edition,env,meta,digest){
 const date="2026-11-30",due="2026-11-30T08:00:00Z";
 const approved="8922b04f5664b980c4cfa748cb26b1aa2428a6959efe8ae1e142c34995d71419";
 const source="60021a9621fda24a748802c16cad0d55f75070e3d0d5eb0a4edb68ee669050a1";
 const H=/^[0-9a-f]{64}$/;
 check(edition.race_date===date&&edition.revision===1&&edition.status==="prescratch"&&digest===approved&&meta.independent_tri_f4==="true"&&meta.source_sha256===source&&meta.release_at===due,"Independent Radar authorization mismatch");
 const base=prefix+date+"/";
 const [sf,qf]=await Promise.all([env.CARDS_BUCKET.get(base+"independent-source-0001.json"),env.CARDS_BUCKET.get(base+"qa-0001.json")]);
 check(sf&&qf,"Independent Radar full-field evidence unavailable");
 const sr=await sf.text(),qr=await qf.text(),sh=await sha(sr),qh=await sha(qr);
 check(sh===meta.independent_source_sha256&&sh===sf.customMetadata?.sha256&&qh===edition.receipts.editorial_qa_sha256&&qh===qf.customMetadata?.sha256,"Independent Radar proof checksum mismatch");
 for(const f of [sf,qf])check(f.customMetadata?.stage_only==="true"&&f.customMetadata?.release_at===due&&f.customMetadata?.source_sha256===source,"Independent Radar proof metadata mismatch");
 const s=JSON.parse(sr),q=JSON.parse(qr),expected=[4,35,282,280,2,20,7,13];
 check(s.schema_version===1&&s.date===date&&s.release_at===due&&s.source_sha256===source&&JSON.stringify(s.counts)===JSON.stringify(expected)&&q.status==="PASS"&&q.mode==="INDEPENDENT_TRI_F4"&&q.date===date&&q.source_sha256===source&&q.independent_source_sha256===sh&&JSON.stringify(q.counts)===JSON.stringify(expected)&&JSON.stringify(q.receipts)===JSON.stringify(s.receipts),"Independent Radar certified scope mismatch");
 check(q.packet_sha256==="8ab38dec07ddb1f7632fda9fc1dd2597df6ec0c9f52fd3f8b7113d803dad2fd3"&&q.parent==="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b"&&q.ssre==="8647b43ce4c45f1d7884a53d77d99458d029f9f87cc16a5c9ff5bf1729426d2a"&&q.f4_package==="b338773ca34bf5f5cb5efc52bc246c3edc040f05a547ceb5ae056ad05ba3182a"&&q.model===edition.receipts.model_sha256,"Independent Radar runtime lineage mismatch");
 const tracks={"Mountaineer":["MNR",8,68],"Mahoning Valley":["MVR",8,64],"Parx Racing":["PRX",9,66],"Zia Park":["ZIA",10,82]};
 check(Array.isArray(s.cards)&&s.cards.length===4&&Object.keys(s.receipts).length===4,"Independent Radar track coverage");
 const seenTracks=new Set(),all=new Set(),eligible=new Set(),selected=new Set(),byTrack=new Map();
 let roles=0,neutral=0,runners=0,races=0;
 for(const card of s.cards){
  const t=tracks[card.track_name];check(t&&!seenTracks.has(card.track_name)&&card.race_date===date&&card.projection_status==="prescratch","Independent Radar track identity");
  seenTracks.add(card.track_name);byTrack.set(card.track_name,t[0]);
  const [code,nr,nh]=t,r=s.receipts[code];
  check(r&&r.races===nr&&r.runners===nh&&r.roles===2*nh&&r.gamma===0.925&&Number.isSafeInteger(r.neutral)&&r.neutral>=0&&["pwin_sha256","matrix_sha256","pwin_receipt_sha256","f4_receipt_sha256","f4_positions_sha256","source_pdf_sha256"].every(k=>H.test(r[k])),"Independent Radar model receipt mismatch");
  roles+=r.roles;neutral+=r.neutral;
  check(card.races.length===nr,"Independent Radar race count");
  const fieldNums=new Set();let n=0;
  for(const race of card.races){
   check(Number.isInteger(race.race_number)&&race.race_number>=1&&race.race_number<=nr&&!fieldNums.has(race.race_number),"Independent Radar race identity");fieldNums.add(race.race_number);races++;
   let mass=0;
   for(const e of race.entries){
    const k=code+"|"+race.race_number+"|"+e.program_number;check(!all.has(k)&&e.horse_name&&e.trainer&&e.jockey,"Independent Radar runner identity");all.add(k);n++;runners++;
    const v=e.win_probability_exact/100,m=String(e.morning_line).match(/^(\d+)[-/](\d+)$/);
    check(Number.isFinite(v)&&v>0&&v<1&&Math.abs(v-e.f4_probabilities?.exact_p1)<1e-10&&m&&Number(m[2])>0,"Independent Radar exact PWIN/F4 or morning line");mass+=v;
    const net=Number(m[1])/Number(m[2]);if(net>=6&&v>=1/7&&v*(1+net)-1>=.5)eligible.add(k);
   }
   check(Math.abs(mass-1)<1e-9,"Independent Radar probability mass");
  }
  check(n===nh,"Independent Radar field count");
 }
 check(races===35&&runners===280&&roles===560&&neutral===14&&eligible.size===20,"Independent Radar slate totals");
 check(Array.isArray(s.conditional_exclusions)&&s.conditional_exclusions.length===2&&s.conditional_exclusions.every(x=>x[4]==="NOT_DRAWN_AE"&&!all.has(x.slice(0,3).join("|"))),"Independent Radar conditional roster");
 check(Array.isArray(q.decisions)&&JSON.stringify(q.decisions.map(x=>x.slice(0,4)))===JSON.stringify(s.decisions),"Independent Radar editorial proof mismatch");
 const decisions=new Set();
 for(const d of s.decisions){const k=d.slice(0,3).join("|");check(eligible.has(k)&&!decisions.has(k)&&["PASS","HOLD"].includes(d[3]),"Independent Radar qualifier decision mismatch");decisions.add(k);if(d[3]==="PASS")selected.add(k);}
 check(decisions.size===eligible.size&&selected.size===edition.candidates.length,"Independent Radar editorial coverage");
 for(const c of edition.candidates)check(selected.delete(byTrack.get(c.track)+"|"+c.race_number+"|"+c.program_number),"Independent Radar candidate decision mismatch");
 check(selected.size===0,"Independent Radar missing editorial approval");
 // Exercise the unchanged full-field TRI/PWIN/F4 and candidate identity gate
 // against the actual isolated, checksum-bound source, not another product.
 const sourceCards=new Map(s.cards.map((card,i)=>["projections/dashboard/"+date+"/"+i+".json",JSON.stringify(card)]));
 await verifyRadarAgainstStoredTri(edition,{CARDS_BUCKET:{list:async()=>({objects:[...sourceCards.keys()].map(key=>({key})),truncated:false}),get:async key=>sourceCards.has(key)?{text:async()=>sourceCards.get(key)}:null}});
}

// Owner authorized the independently certified Dec 1 Radar stage. Keep this
// exception bound to that exact immutable edition and complete TRI/F4 evidence.
export async function verifyIndependentDecember1Radar(edition,env,meta,digest){
 const date="2026-12-01",due="2026-12-01T08:00:00Z";
 const approved="63a1493fd79741c2ef84cfa4ff5b6fbaf454b7c53c946cba76f226314b36b7e4";
 const source="e17fd42726e7b159a18edcc49376e316e0d3a7ba5d2dfdae6acdecef1a70dbf4";
 const H=/^[0-9a-f]{64}$/;
 check(edition.race_date===date&&edition.revision===1&&edition.status==="prescratch"&&digest===approved&&meta.independent_tri_f4==="true"&&meta.source_sha256===source&&meta.release_at===due,"Independent Radar authorization mismatch");
 const base=prefix+date+"/";
 const [sf,qf]=await Promise.all([env.CARDS_BUCKET.get(base+"independent-source-0001.json"),env.CARDS_BUCKET.get(base+"qa-0001.json")]);
 check(sf&&qf,"Independent Radar full-field evidence unavailable");
 const sr=await sf.text(),qr=await qf.text(),sh=await sha(sr),qh=await sha(qr);
 check(sh===meta.independent_source_sha256&&sh===sf.customMetadata?.sha256&&qh===edition.receipts.editorial_qa_sha256&&qh===qf.customMetadata?.sha256,"Independent Radar proof checksum mismatch");
 for(const f of [sf,qf])check(f.customMetadata?.stage_only==="true"&&f.customMetadata?.release_at===due&&f.customMetadata?.source_sha256===source,"Independent Radar proof metadata mismatch");
 const s=JSON.parse(sr),q=JSON.parse(qr),expected=[4,33,249,246,3,15,4,11];
 check(s.schema_version===1&&s.date===date&&s.release_at===due&&s.source_sha256===source&&JSON.stringify(s.counts)===JSON.stringify(expected)&&q.status==="PASS"&&q.mode==="INDEPENDENT_TRI_F4"&&q.date===date&&q.source_sha256===source&&q.independent_source_sha256===sh&&JSON.stringify(q.counts)===JSON.stringify(expected)&&JSON.stringify(q.receipts)===JSON.stringify(s.receipts),"Independent Radar certified scope mismatch");
 check(q.packet_sha256==="92018216899bf5ac5f3d3274bac7c077829f4541787f4cb702f307328f3e3509"&&q.parent==="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b"&&q.ssre==="8647b43ce4c45f1d7884a53d77d99458d029f9f87cc16a5c9ff5bf1729426d2a"&&q.f4_package==="b338773ca34bf5f5cb5efc52bc246c3edc040f05a547ceb5ae056ad05ba3182a"&&q.model===edition.receipts.model_sha256,"Independent Radar runtime lineage mismatch");
 const tracks={"Mountaineer":["MNR",8,71],"Turf Paradise":["TUP",6,38],"Parx Racing":["PRX",9,58],"Zia Park":["ZIA",10,79]};
 check(Array.isArray(s.cards)&&s.cards.length===4&&Object.keys(s.receipts).length===4,"Independent Radar track coverage");
 const seenTracks=new Set(),all=new Set(),eligible=new Set(),selected=new Set(),byTrack=new Map();
 let roles=0,neutral=0,runners=0,races=0;
 for(const card of s.cards){
  const t=tracks[card.track_name];check(t&&!seenTracks.has(card.track_name)&&card.race_date===date&&card.projection_status==="prescratch","Independent Radar track identity");
  seenTracks.add(card.track_name);byTrack.set(card.track_name,t[0]);
  const [code,nr,nh]=t,r=s.receipts[code];
  check(r&&r.races===nr&&r.runners===nh&&r.roles===2*nh&&r.gamma===0.925&&Number.isSafeInteger(r.neutral)&&r.neutral>=0&&["pwin_sha256","matrix_sha256","pwin_receipt_sha256","f4_receipt_sha256","f4_positions_sha256","source_pdf_sha256"].every(k=>H.test(r[k])),"Independent Radar model receipt mismatch");
  roles+=r.roles;neutral+=r.neutral;
  check(card.races.length===nr,"Independent Radar race count");
  const fieldNums=new Set();let n=0;
  for(const race of card.races){
   check(Number.isInteger(race.race_number)&&race.race_number>=(code==='TUP'?3:1)&&race.race_number<=(code==='TUP'?8:nr)&&!fieldNums.has(race.race_number),"Independent Radar race identity");fieldNums.add(race.race_number);races++;
   let mass=0;
   for(const e of race.entries){
    const k=code+"|"+race.race_number+"|"+e.program_number;check(!all.has(k)&&e.horse_name&&e.trainer&&e.jockey,"Independent Radar runner identity");all.add(k);n++;runners++;
    const v=e.win_probability_exact/100,m=String(e.morning_line).match(/^(\d+)[-/](\d+)$/);
    check(Number.isFinite(v)&&v>0&&v<1&&Math.abs(v-e.f4_probabilities?.exact_p1)<1e-10&&m&&Number(m[2])>0,"Independent Radar exact PWIN/F4 or morning line");mass+=v;
    const net=Number(m[1])/Number(m[2]);if(net>=6&&v>=1/7&&v*(1+net)-1>=.5)eligible.add(k);
   }
   check(Math.abs(mass-1)<1e-9,"Independent Radar probability mass");
  }
  check(n===nh,"Independent Radar field count");
 }
 check(races===33&&runners===246&&roles===492&&neutral===9&&eligible.size===15,"Independent Radar slate totals");
 check(Array.isArray(s.conditional_exclusions)&&s.conditional_exclusions.length===3&&s.conditional_exclusions.every(x=>x[4]==="NOT_DRAWN_AE"&&!all.has(x.slice(0,3).join("|"))),"Independent Radar conditional roster");
 check(Array.isArray(q.decisions)&&JSON.stringify(q.decisions.map(x=>x.slice(0,4)))===JSON.stringify(s.decisions),"Independent Radar editorial proof mismatch");
 const decisions=new Set();
 for(const d of s.decisions){const k=d.slice(0,3).join("|");check(eligible.has(k)&&!decisions.has(k)&&["PASS","HOLD"].includes(d[3]),"Independent Radar qualifier decision mismatch");decisions.add(k);if(d[3]==="PASS")selected.add(k);}
 check(decisions.size===eligible.size&&selected.size===edition.candidates.length,"Independent Radar editorial coverage");
 for(const c of edition.candidates)check(selected.delete(byTrack.get(c.track)+"|"+c.race_number+"|"+c.program_number),"Independent Radar candidate decision mismatch");
 check(selected.size===0,"Independent Radar missing editorial approval");
 // Exercise the unchanged full-field TRI/PWIN/F4 and candidate identity gate
 // against the actual isolated, checksum-bound source, not another product.
 const sourceCards=new Map(s.cards.map((card,i)=>["projections/dashboard/"+date+"/"+i+".json",JSON.stringify(card)]));
 await verifyRadarAgainstStoredTri(edition,{CARDS_BUCKET:{list:async()=>({objects:[...sourceCards.keys()].map(key=>({key})),truncated:false}),get:async key=>sourceCards.has(key)?{text:async()=>sourceCards.get(key)}:null}});
}

// Owner-authorized December 2 initial stage; nine borderline cases held pending review.
export async function verifyIndependentDecember2Radar(edition,env,meta,digest){
 const date="2026-12-02",due="2026-12-02T08:00:00Z";
 const approved="30267dc53b08e3511fa8ff51113313986afdcd23ba93c05d3651c4db4a0889dd";
 const source="6f93f8031c066ab612d2e08d902f4c202937b283b529fe319999d6fb33f51887";
 const H=/^[0-9a-f]{64}$/;
 check(edition.race_date===date&&edition.revision===1&&edition.status==="prescratch"&&digest===approved&&meta.independent_tri_f4==="true"&&meta.source_sha256===source&&meta.release_at===due,"Independent Radar authorization mismatch");
 const base=prefix+date+"/";
 const [sf,qf]=await Promise.all([env.CARDS_BUCKET.get(base+"independent-source-0001.json"),env.CARDS_BUCKET.get(base+"qa-0001.json")]);
 check(sf&&qf,"Independent Radar full-field evidence unavailable");
 const sr=await sf.text(),qr=await qf.text(),sh=await sha(sr),qh=await sha(qr);
 check(sh===meta.independent_source_sha256&&sh===sf.customMetadata?.sha256&&qh===edition.receipts.editorial_qa_sha256&&qh===qf.customMetadata?.sha256,"Independent Radar proof checksum mismatch");
 for(const f of [sf,qf])check(f.customMetadata?.stage_only==="true"&&f.customMetadata?.release_at===due&&f.customMetadata?.source_sha256===source,"Independent Radar proof metadata mismatch");
 const s=JSON.parse(sr),q=JSON.parse(qr),expected=[8,65,570,551,19,22,13,9];
 check(s.schema_version===1&&s.date===date&&s.release_at===due&&s.source_sha256===source&&JSON.stringify(s.counts)===JSON.stringify(expected)&&q.status==="PASS"&&q.mode==="INDEPENDENT_TRI_F4"&&q.date===date&&q.source_sha256===source&&q.independent_source_sha256===sh&&JSON.stringify(q.counts)===JSON.stringify(expected)&&JSON.stringify(q.receipts)===JSON.stringify(s.receipts),"Independent Radar certified scope mismatch");
 check(q.packet_sha256==="efb9bcafc0051816908d1408d7cb16ab1335dfbf433d4e5e685a0a3b85392ca9"&&q.parent==="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b"&&q.ssre==="8647b43ce4c45f1d7884a53d77d99458d029f9f87cc16a5c9ff5bf1729426d2a"&&q.f4_package==="b338773ca34bf5f5cb5efc52bc246c3edc040f05a547ceb5ae056ad05ba3182a"&&q.model===edition.receipts.model_sha256,"Independent Radar runtime lineage mismatch");
 const tracks={"Charles Town":["CT",8,68],"Delta Downs":["DED",8,66],"Mountaineer":["MNR",8,71],"Parx Racing":["PRX",9,72],"Remington Park":["RP",8,61],"Tampa Bay Downs":["TAM",8,67],"Turfway Park":["TP",9,106],"Turf Paradise":["TUP",7,40]};
 check(Array.isArray(s.cards)&&s.cards.length===8&&Object.keys(s.receipts).length===8,"Independent Radar track coverage");
 const seenTracks=new Set(),all=new Set(),eligible=new Set(),selected=new Set(),byTrack=new Map();
 let roles=0,neutral=0,runners=0,races=0;
 for(const card of s.cards){
  const t=tracks[card.track_name];check(t&&!seenTracks.has(card.track_name)&&card.race_date===date&&card.projection_status==="prescratch","Independent Radar track identity");
  seenTracks.add(card.track_name);byTrack.set(card.track_name,t[0]);
  const [code,nr,nh]=t,r=s.receipts[code];
  check(r&&r.races===nr&&r.runners===nh&&r.roles===2*nh&&r.gamma===0.925&&Number.isSafeInteger(r.neutral)&&r.neutral>=0&&["pwin_sha256","matrix_sha256","pwin_receipt_sha256","f4_receipt_sha256","f4_positions_sha256","source_pdf_sha256"].every(k=>H.test(r[k])),"Independent Radar model receipt mismatch");
  roles+=r.roles;neutral+=r.neutral;
  check(card.races.length===nr,"Independent Radar race count");
  const fieldNums=new Set();let n=0;
  for(const race of card.races){
   check(Number.isInteger(race.race_number)&&race.race_number>=(code==='TUP'?2:1)&&race.race_number<=(code==='TUP'?8:nr)&&!fieldNums.has(race.race_number),"Independent Radar race identity");fieldNums.add(race.race_number);races++;
   let mass=0;
   for(const e of race.entries){
    const k=code+"|"+race.race_number+"|"+e.program_number;check(!all.has(k)&&e.horse_name&&e.trainer&&e.jockey,"Independent Radar runner identity");all.add(k);n++;runners++;
    const v=e.win_probability_exact/100,m=String(e.morning_line).match(/^(\d+)[-/](\d+)$/);
    check(Number.isFinite(v)&&v>0&&v<1&&Math.abs(v-e.f4_probabilities?.exact_p1)<1e-10&&m&&Number(m[2])>0,"Independent Radar exact PWIN/F4 or morning line");mass+=v;
    const net=Number(m[1])/Number(m[2]);if(net>=6&&v>=1/7&&v*(1+net)-1>=.5)eligible.add(k);
   }
   check(Math.abs(mass-1)<1e-9,"Independent Radar probability mass");
  }
  check(n===nh,"Independent Radar field count");
 }
 check(races===65&&runners===551&&roles===1102&&neutral===51&&eligible.size===22,"Independent Radar slate totals");
 check(Array.isArray(s.conditional_exclusions)&&s.conditional_exclusions.length===19&&s.conditional_exclusions.every(x=>x[4]==="CONDITIONAL_NOT_IN_BASELINE"&&!all.has(x.slice(0,3).join("|"))),"Independent Radar conditional roster");
 check(Array.isArray(q.decisions)&&JSON.stringify(q.decisions.map(x=>x.slice(0,4)))===JSON.stringify(s.decisions),"Independent Radar editorial proof mismatch");
 const decisions=new Set();
 for(const d of s.decisions){const k=d.slice(0,3).join("|");check(eligible.has(k)&&!decisions.has(k)&&["PASS","HOLD"].includes(d[3]),"Independent Radar qualifier decision mismatch");decisions.add(k);if(d[3]==="PASS")selected.add(k);}
 check(decisions.size===eligible.size&&selected.size===edition.candidates.length,"Independent Radar editorial coverage");
 for(const c of edition.candidates)check(selected.delete(byTrack.get(c.track)+"|"+c.race_number+"|"+c.program_number),"Independent Radar candidate decision mismatch");
 check(selected.size===0,"Independent Radar missing editorial approval");
 // Exercise the unchanged full-field TRI/PWIN/F4 and candidate identity gate
 // against the actual isolated, checksum-bound source, not another product.
 const sourceCards=new Map(s.cards.map((card,i)=>["projections/dashboard/"+date+"/"+i+".json",JSON.stringify(card)]));
 await verifyRadarAgainstStoredTri(edition,{CARDS_BUCKET:{list:async()=>({objects:[...sourceCards.keys()].map(key=>({key})),truncated:false}),get:async key=>sourceCards.has(key)?{text:async()=>sourceCards.get(key)}:null}});
}

export async function prepareScheduledRadarStages(env,now=Date.now()){
 if(!env?.CARDS_BUCKET||!env?.STORE_DB)return {prepared:0};
 let prepared=0;
 for(const date of dates(now)){
  try {
  const expiry=pdfExpiryFromRaceDate(date);
  if(!expiry||racePdfExpired(expiry,now))continue;
  const root=prefix+date+"/",legacy=await env.CARDS_BUCKET.get(root+"revision-0001.json");
  const reviewed=await env.CARDS_BUCKET.get(root+"gpt-reviewed-0001.json");
  if(date>="2026-12-22"&&!reviewed)continue;
  const file=reviewed||legacy,marker=root+(reviewed?"gpt-prepared-0001.json":"prepared-0001.json");
  if(!file||file.customMetadata?.stage_only!=="true")continue;
  let raw=await file.text();const digest=await sha(raw),meta=file.customMetadata;
  const due=releaseAt3amEastern(date,0);
  check(due&&meta.release_at===due.replace(" ","T")+"Z"&&meta.sha256===digest,"Radar stage timing or checksum mismatch");
  const done=await env.CARDS_BUCKET.get(marker);
  if(done){const d=await done.json();if(d.sha256===digest&&d.release_at===meta.release_at)continue;}
  let edition=validateLongshotEdition(JSON.parse(raw));
  check(edition.race_date===date&&edition.revision===1&&edition.status==="prescratch"&&edition.receipts.source_sha256===meta.source_sha256,"Radar stage identity mismatch");
  if(meta.independent_tri_f4==="true"){
   if(date==="2026-12-02")await verifyIndependentDecember2Radar(edition,env,meta,digest);
   else if(date==="2026-12-01")await verifyIndependentDecember1Radar(edition,env,meta,digest);
   else await verifyIndependentNovember30Radar(edition,env,meta,digest);
  }
  else await verifyRadarAgainstStoredTri(edition,env);
  const correction=Boolean(reviewed&&meta.supersedes_sha256);
  if(reviewed){
   check(meta.editorial_policy==="OWNER_GPT_REVIEWED_HANDICAPPING_V1"&&meta.editorial_model==="chatgpt-independent-review","Independent editorial policy required");
   if(correction){
    check(now<Date.parse(meta.release_at)&&legacy&&legacy.customMetadata?.sha256===meta.supersedes_sha256&&await sha(await legacy.text())===meta.supersedes_sha256,"Prior Radar stage or correction window differs");
    edition={...edition,revision:2};raw=JSON.stringify(edition);
   }else check(!legacy,"Unexpected legacy Radar edition");
  }
  const outputDigest=await sha(raw);
  await ensureReleaseSchedule(env);
  const existing=await env.STORE_DB.prepare("SELECT s.release_at FROM products p JOIN product_release_schedule s ON s.product_id=p.id WHERE p.category=? AND p.race_date=? AND p.status<>'archived'").bind("Longshot Radar",date).all();
  check((existing.results||[]).every(r=>r.release_at===due),"Existing Radar release schedule differs");
  const review=reviewPrefix+date+".json",customer=customerPrefix+date+".json";
  const [prior,oldCustomer]=await Promise.all([env.CARDS_BUCKET.get(review),env.CARDS_BUCKET.get(customer)]);
  if(prior){
   const previous=await prior.text();
   check(prior.customMetadata?.review_only==="true"&&(previous===raw||(correction&&await sha(previous)===meta.supersedes_sha256)),"Existing Radar review differs; hold");
   if(previous!==raw){
    const history=root+"superseded-review-"+meta.supersedes_sha256+".json";
    const saved=await env.CARDS_BUCKET.get(history);
    if(!saved)await env.CARDS_BUCKET.put(history,previous,{onlyIf:{etagDoesNotMatch:"*"},customMetadata:prior.customMetadata});
    else check(await saved.text()===previous,"Radar review archive differs");
    check(await env.CARDS_BUCKET.put(review,raw,{onlyIf:{etagMatches:prior.etag},httpMetadata:{contentType:"application/json; charset=utf-8",cacheControl:"private, no-store"},customMetadata:{review_only:"true",revision:String(edition.revision),source_sha256:meta.source_sha256,staged_release_at:meta.release_at,content_sha256:outputDigest}}),"Concurrent Radar review change");
   }
  }
  if(oldCustomer){
   const previous=await oldCustomer.text();
   check(oldCustomer.customMetadata?.customer_publish_approved==="true"&&(previous===raw||(correction&&await sha(previous)===meta.supersedes_sha256)),"Existing Radar customer edition differs; hold");
  }
  if(!prior){
   await env.CARDS_BUCKET.put(review,raw,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json; charset=utf-8",cacheControl:"private, no-store"},customMetadata:{review_only:"true",revision:String(edition.revision),source_sha256:meta.source_sha256,staged_release_at:meta.release_at,content_sha256:outputDigest}});
  }
  const reread=await env.CARDS_BUCKET.get(review);
  check(reread&&await reread.text()===raw&&reread.customMetadata?.review_only==="true","Radar review readback failed");
  const published=await publishGPTLongshotRadarTab(env,date);
  check(published.revision===edition.revision&&published.candidates===edition.candidates.length,"Radar customer publication mismatch");
  const customerReadback=await env.CARDS_BUCKET.get(customer);
  check(customerReadback&&customerReadback.customMetadata?.customer_publish_approved==="true"&&await customerReadback.text()===raw,"Radar customer readback failed");
  const listing=await publishGPTProductCatalogEntry(env,{category:"Longshot Radar",race_date:date,track:"",title:"Longshot Radar — "+date});
  const expected=releaseAt3amEastern(date,Date.now());
  check(listing?.published&&listing.id&&(!expected||listing.release_at===expected),"Radar scheduled catalog registration failed");
  const catalog=await env.STORE_DB.prepare("SELECT p.id,p.status,p.pdf_expires_at,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.id=?").bind(listing.id).first();
  check(catalog?.status==="published"&&catalog.pdf_expires_at===expiry&&(!expected||catalog.release_at===due),"Radar catalog timing readback failed");
  const receipt={date,sha256:digest,prepared_at:new Date().toISOString(),release_at:meta.release_at,product_id:listing.id,candidates:edition.candidates.length,catalog_release_at:catalog.release_at};
  await env.CARDS_BUCKET.put(marker,JSON.stringify(receipt),{httpMetadata:{contentType:"application/json",cacheControl:"private,no-store"}});
  prepared++;
  }catch(error){console.warn("Radar date preparation held",date,String(error.message||error).slice(0,140));}
 }
 return {prepared};
}


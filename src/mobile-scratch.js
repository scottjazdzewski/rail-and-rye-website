// Owner-only upload and narrowly paired desktop collection. No scoring authority.
const ROOT='private/mobile-scratch/v1/';
const MAX=25*1024*1024;
const VALID=/^[a-f0-9]{64}$/;
const TOKEN=/^[a-f0-9]{64}$/;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{...headers,'Content-Type':'application/json'}});
const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
const encoder=new TextEncoder();
const nameOK=n=>typeof n==='string'&&n.length>0&&n.length<=180&&!/[\\/:\u0000-\u001f]/.test(n)&&/\.(png|jpe?g|webp|pdf|txt|json)$/i.test(n);
const key=id=>ROOT+'pending/'+id;
const done=id=>ROOT+'received/'+id;
const heartbeat=ROOT+'desktop-check-in';
const timestamp=o=>o?.uploaded instanceof Date?o.uploaded.getTime():null;
// A check-in is recorded only after the current paired desktop successfully lists its inbox.
async function recordCheckIn(bucket,pairing){
 try{
  const last=timestamp(await bucket.head(heartbeat)),paired=timestamp(pairing);
  if(last===null||last<(paired??0)||Date.now()-last>=30000)await bucket.put(heartbeat,'checked-in');
 }catch{/* A monitoring failure must never interrupt the actual delivery. */}
}
// Read-only owner progress. A heartbeat never implies a running scratch job.
const progressKey=ROOT+'desktop-progress-v1';
const auditPrefix=ROOT+'publication-status/';

const morningKey=ROOT+'morning-progress-v1';
const morningPhases=new Set(['RECEIVED','QUEUED','PREPARING','SCORING_STARTED','SCORED','ASSEMBLING','PRIVATE_PRODUCTS_READY','HELD']);
const morningSignals=new Set(['NONE','WAITING_STAGE_WINDOW','SUBMITTED','RECEIVER_REPORTED_SUCCESS','HELD']);
const validCount=x=>x===null||(Number.isSafeInteger(x)&&x>=0&&x<=5000);
function morningDates(){
 const d=Date.parse(raceDay()+'T00:00:00Z');
 return new Set(Array.from({length:8},(_,i)=>new Date(d+i*86400000).toISOString().slice(0,10)));
}
function sanitizeMorning(j){
 const dates=morningDates();
 if(typeof j?.desktop_busy!=='boolean'||!Array.isArray(j.days)||j.days.length>8)throw Error('Invalid report');
 const seen=new Set();
 const days=j.days.map(d=>{
  if(!d||!dates.has(d.date)||seen.has(d.date)||!morningPhases.has(d.phase)||typeof d.products_ready!=='boolean'||!morningSignals.has(d.stage_signal)||!Array.isArray(d.tracks)||d.tracks.length>40)throw Error('Invalid date');
  seen.add(d.date);const codes=new Set();
  const tracks=d.tracks.map(t=>{
   if(!t||typeof t.code!=='string'||!/^[A-Z0-9]{2,8}$/.test(t.code)||codes.has(t.code)||!['QUEUED','SCORED','HELD'].includes(t.phase)||!validCount(t.races))throw Error('Invalid track');
   codes.add(t.code);return {code:t.code,phase:t.phase,races:t.races};
  });
  return {date:d.date,phase:d.phase,products_ready:d.products_ready,stage_signal:d.stage_signal,tracks};
 });
 return {desktop_busy:j.desktop_busy,days};
}
async function morningProgress(bucket){
 const [pair,report]=await Promise.all([bucket.head(ROOT+'pairing'),bucket.get(morningKey)]);
 const paired=timestamp(pair),observed=timestamp(report);
 let local=null;
 if(paired!==null&&observed!==null&&observed>=paired&&report.size<=65536){try{local=sanitizeMorning(JSON.parse(await report.text()))}catch{}}
 const fresh=!!local&&Date.now()-observed<=120000;
 const days=await Promise.all([...morningDates()].map(async date=>{
  let verified=false,staged_tracks=null;
  try{
   const o=await bucket.get('projections/qa/'+date+'/staged-release.json');
   if(o&&o.size<=1048576&&o.customMetadata?.customer_publish_approved==='true'){
    const m=JSON.parse(await o.text());
    if(m.race_date===date&&m.status==='VERIFIED_STAGED'&&Array.isArray(m.tracks)&&m.tracks.length>0&&o.customMetadata.release_at===m.release_at){verified=true;staged_tracks=m.tracks.length;}
   }
  }catch{}
  const row=local?.days.find(d=>d.date===date);
  return {date,desktop_phase:row?.phase??'UNKNOWN',desktop_fresh:fresh,products_ready:row?.products_ready??null,stage_signal:row?.stage_signal??'NONE',tracks:row?.tracks??[],server_stage_verified:verified,server_staged_tracks:staged_tracks};
 }));
 return {paired:!!pair,desktop_fresh:fresh,desktop_busy:fresh?local.desktop_busy:null,reported_at:local?new Date(observed).toISOString():null,days};
}

const phases=new Set(['WAITING_RECOGNITION','OCR_RUNNING','OCR_HOLD','WAITING_MORNING_CARD','REVIEW_REQUIRED','QUEUED_ENGINE','NUMERICAL_RERUN','NUMERICAL_COMPLETE','ENGINE_HOLD','PRODUCT_HOLD','PICK_HOLD','PCI_HOLD','WAITING_PUBLISHER','PUBLISHING_HOLD','RECEIVER_HOLD','SUBMITTED','DUPLICATE','DESKTOP_VERIFIED']);
function raceDay(){
 const d=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 return new Date(Date.UTC(+d.year,+d.month-1,+d.day,+d.hour-3)).toISOString().slice(0,10);
}
async function progress(bucket){
 const day=raceDay(),[pair,last,report,audit]=await Promise.all([bucket.head(ROOT+'pairing'),bucket.head(heartbeat),bucket.get(progressKey),bucket.get(auditPrefix+day+'.json')]);
 const checked=timestamp(last),paired=timestamp(pair),connected=paired!==null&&checked!==null&&checked>=paired&&Date.now()-checked<=120000;
 let statuses={},observed=null,server={},audited=null;
 try{if(report&&timestamp(report)>=paired&&report.size<=65536){const j=JSON.parse(await report.text());if(j.day===day){observed=timestamp(report);statuses=Object.fromEntries(j.notices.map(n=>[n.id,n]));}}}catch{}
 try{if(audit&&audit.size<=262144){const j=JSON.parse(await audit.text());if(j.date===day){audited=timestamp(audit);server=Object.fromEntries(j.notices.map(n=>[n.notice_sha256,n]));}}}catch{}
 const notices=[];
 for(const kind of ['pending','received']){
  let cursor;
  do{
   const q=await bucket.list({prefix:ROOT+kind+'/',include:['customMetadata'],limit:1000,...(cursor?{cursor}:{})});
   for(const o of q.objects){
    const id=o.key.split('/').pop(),m=o.customMetadata||{};
    if(!VALID.test(id)||m.sha256!==id||!nameOK(m.name)||!m.received_at)continue;
    // Include current race-date uploads, not yesterday's backlog.
    const stamp=Date.parse(m.received_at);if(!Number.isFinite(stamp))continue;
    const local=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp));
    if(local!==day)continue;
    const remote=server[id],desktop=statuses[id],fresh=observed!==null&&Date.now()-observed<=120000&&connected;
    let status=kind==='pending'?'QUEUED_FOR_DESKTOP':'RECEIVED_BY_DESKTOP';
    if(kind==='received'&&fresh&&desktop)status=desktop.phase;
    if(remote&&['PUBLISHED_VERIFIED','RELEASED_DELIVERY_PENDING','SUBMITTED_AWAITING_RECEIPT'].includes(remote.status))status=remote.status;
    notices.push({id,filename:m.name,received_at:m.received_at,status,track:remote?.track||desktop?.track||null,desktop_phase:desktop?.phase||null,desktop_fresh:fresh});
   }
   cursor=q.truncated?q.cursor:null;
  }while(cursor);
 }
 const unique=Object.values(Object.fromEntries(notices.map(n=>[n.id,n]))).sort((a,b)=>b.received_at.localeCompare(a.received_at));
 return {date:day,paired:!!pair,connected,last_check_in:checked!==null&&paired!==null&&checked>=paired?new Date(checked).toISOString():null,desktop_report_at:observed===null?null:new Date(observed).toISOString(),publication_audit_at:audited===null?null:new Date(audited).toISOString(),notices:unique};
}
export async function ownerMobileScratch(request,bucket){
 if(!bucket)return json({error:'Storage unavailable'},503);
 const path=new URL(request.url).pathname;
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(path.endsWith('/pair')){
  const requested=request.headers.get('X-Desktop-Pair-Pin');
  if(requested!==null){
   const until=Number(request.headers.get('X-Desktop-Pair-Until'));
   if(!VALID.test(requested)||!Number.isSafeInteger(until)||until<=Date.now()||until>Date.now()+300000)return json({error:'Invalid or expired desktop QR. Generate a new QR on your computer.'},400);
   await bucket.put(ROOT+'pairing',requested);
   return json({ok:true});
  }
  const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
  await bucket.put(ROOT+'pairing',await digest(encoder.encode(token)));
  return json({token});
 }
 if(path.endsWith('/upload')){
  if(request.headers.get('X-Morning-Progress')==='1')return json(await morningProgress(bucket));
  if(request.headers.get('X-Scratch-Progress')==='1')return json(await progress(bucket));
  if(request.headers.get('X-Desktop-Connection-Status')==='1'){
   const [pair,last]=await Promise.all([bucket.head(ROOT+'pairing'),bucket.head(heartbeat)]);
   const paired=timestamp(pair),checked=timestamp(last);
   const valid=paired!==null&&checked!==null&&checked>=paired;
   return json({paired:!!pair,last_check_in:valid?new Date(checked).toISOString():null,checked_recently:valid&&Date.now()-checked<=120000});
  }
  const check=request.headers.get('X-Scratch-Status');
  if(check!==null){if(!VALID.test(check))return json({error:'Invalid notice ID'},400);return json({id:check,status:await bucket.head(done(check))?'RECEIVED_BY_DESKTOP':await bucket.head(key(check))?'QUEUED_FOR_DESKTOP':'NOT_FOUND'});}
  let name;try{name=decodeURIComponent(request.headers.get('X-Scratch-Filename')||'')}catch{return json({error:'Invalid filename'},400)}
  if(!nameOK(name))return json({error:'Unsupported file'},400);
  const len=Number(request.headers.get('Content-Length'));
  if(len>MAX)return json({error:'File exceeds 25 MB'},413);
  if(!request.body)return json({error:'File missing'},400);
  const reader=request.body.getReader();let size=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();return json({error:'File exceeds 25 MB'},413)}chunks.push(value)}}finally{reader.releaseLock()}
  if(!size)return json({error:'Empty file'},400);
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
  const id=await digest(bytes);
  if(await bucket.head(done(id)))return json({id,duplicate:true,status:'RECEIVED_BY_DESKTOP'});
  const prior=await bucket.head(key(id));if(!prior)await bucket.put(key(id),bytes,{customMetadata:{name,sha256:id,received_at:new Date().toISOString()}});
  return json({id,duplicate:!!prior,status:'QUEUED_FOR_DESKTOP'},201);
 }
 return json({error:'Not found'},404);
}
export async function desktopMobileScratch(request,bucket){
 if(!bucket)return json({error:'Storage unavailable'},503);
 const token=(request.headers.get('Authorization')||'').replace(/^Bearer /,'');
 if(!TOKEN.test(token))return json({error:'Unauthorized'},401);
 const pin=await bucket.get(ROOT+'pairing');
 if(!pin||await pin.text()!==await digest(encoder.encode(token)))return json({error:'Unauthorized'},401);
 const u=new URL(request.url),path=u.pathname;
 if(path==='/api/mobile-scratch/inbox'&&request.method==='GET'){
   const cursor=u.searchParams.get('cursor')||undefined;
   const list=await bucket.list({prefix:ROOT+'pending/',limit:100,include:['customMetadata'],...(cursor?{cursor}:{})});
   await recordCheckIn(bucket,pin);
   return json({files:list.objects.map(o=>({id:o.key.slice((ROOT+'pending/').length),name:o.customMetadata?.name,bytes:o.size,received_at:o.customMetadata?.received_at})),cursor:list.truncated?list.cursor:null});
 }

 if(path==='/api/mobile-scratch/inbox/morning-progress'&&request.method==='POST'){
  if(!request.body)return json({error:'Missing report'},400);
  const reader=request.body.getReader(),chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();return json({error:'Report too large'},413)}chunks.push(value)}}finally{reader.releaseLock()}
  let safe;try{const raw=new Uint8Array(size);let at=0;for(const c of chunks){raw.set(c,at);at+=c.length}safe=sanitizeMorning(JSON.parse(new TextDecoder().decode(raw)))}catch{return json({error:'Invalid report'},400)}
  await bucket.put(morningKey,JSON.stringify(safe));
  return json({ok:true});
 }
 if(path==='/api/mobile-scratch/inbox/progress'&&request.method==='POST'){
  // Fixed, bounded telemetry only; no file contents, credentials, or free-text logs.
  if(!request.body)return json({error:'Missing report'},400);
  const reader=request.body.getReader(),chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();return json({error:'Report too large'},413)}chunks.push(value)}}finally{reader.releaseLock()}
  let j;try{const raw=new Uint8Array(size);let at=0;for(const c of chunks){raw.set(c,at);at+=c.length}j=JSON.parse(new TextDecoder().decode(raw))}catch{return json({error:'Invalid report'},400)}
  if(j?.day!==raceDay()||!Array.isArray(j.notices)||j.notices.length>300||j.notices.some(n=>!n||!VALID.test(n.id)||!phases.has(n.phase)||(n.track!=null&&!/^[a-z0-9-]{1,60}$/.test(n.track)))||new Set(j.notices.map(n=>n.id)).size!==j.notices.length)return json({error:'Invalid report'},400);
  await bucket.put(progressKey,JSON.stringify({day:j.day,notices:j.notices.map(n=>({id:n.id,phase:n.phase,track:n.track||null}))}));
  return json({ok:true});
 }
 const delivery=path.match(/^\/api\/mobile-scratch\/inbox\/delivery\/(\d{4}-\d{2}-\d{2})\/([a-z0-9-]+)\/([a-f0-9]{64})$/);
 if(delivery&&request.method==='GET'){
  const [,day,slug,h]=delivery,root='production/scratch-release/'+day+'/'+slug+'/';
  const a=await bucket.get(root+'receipts/'+h+'.json'),b=await bucket.get(root+'delivery-receipts/'+h+'.json');
  if(!a||!b)return json({status:'PENDING'});
  const ar=await a.arrayBuffer(),br=await b.arrayBuffer(),ah=await digest(ar),bh=await digest(br);
  const x=JSON.parse(new TextDecoder().decode(ar)),y=JSON.parse(new TextDecoder().decode(br));
  if(a.customMetadata?.content_sha256!==ah||b.customMetadata?.sha256!==bh||a.customMetadata?.customer_publish_approved!=='true'||b.customMetadata?.customer_publish_approved!=='true'||x.status!=='VERIFIED_SCRATCH_RELEASE'||y.status!=='VERIFIED_CUSTOMER_DELIVERY'||x.date!==day||y.date!==day||x.slug!==slug||y.slug!==slug||x.packet_sha256!==h||y.packet_sha256!==h||y.release_receipt_sha256!==ah||x.results?.native_pick_revision!==true)return json({error:'Delivery receipt integrity mismatch'},409);
  return json({status:'PUBLISHED_VERIFIED',publication_complete:true,raw_sha256:h,notice_sha256:x.notice_sha256,scratches:x.scratches});
 }
 const parent=path.match(/^\/api\/mobile-scratch\/inbox\/pick-parent\/(\d{4}-\d{2}-\d{2})\/([a-z0-9-]+)$/);
 if(parent&&request.method==='GET'){
  const [,day,slug]=parent;
  const d=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
  const parts=Object.fromEntries(d.map(x=>[x.type,x.value]));const local=new Date(Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour-3));
  if(day!==local.toISOString().slice(0,10))return json({error:'Current racing day only'},400);
  const primary=await bucket.get('projections/qa/'+day+'/staged-release.json');
  let primaryMatch=false,primaryText=null;
  if(primary&&primary.size<=1048576){try{primaryText=await primary.text();primaryMatch=JSON.parse(primaryText).tracks.some(x=>x.slug===slug)}catch{}}
  const supplementary=primaryMatch?null:await bucket.get('projections/qa/'+day+'/supplements/'+slug+'/staged-release.json');
  const stage=supplementary||primary;
  const pkey='pick-tickets/native-reference-stage/'+day+(supplementary?'/'+slug:'')+'.json';
  const p=await bucket.get(pkey);
  if(!stage||!p||stage.size>1048576||p.size>1048576)return json({error:'Approved pick parent unavailable'},409);
  const sm=stage.customMetadata||{},pm=p.customMetadata||{},raw=await p.arrayBuffer(),h=await digest(raw);
  let a,b;try{a=JSON.parse(supplementary?await stage.text():primaryText);b=JSON.parse(new TextDecoder().decode(raw))}catch{return json({error:'Invalid pick parent'},409)}
  const t=a.tracks?.filter(x=>x.slug===slug),r=b.tracks?.filter(x=>x.slug===slug);
  if(sm.customer_publish_approved!=='true'||a.status!=='VERIFIED_STAGED'||a.scope!=='OWNER_TIMEFORM_NATIVE_CORE_V1'||a.race_date!==day||sm.release_at!==a.release_at||pm.sha256!==h||pm.stage_only!=='true'||pm.customer_publish_approved!=='false'||pm.source_sha256!==a.source_sha256||pm.release_at!==a.release_at||b.edition!=='OWNER_TIMEFORM_COMPETITIVE_PICK_V2'||b.date!==day||b.source_sha256!==a.source_sha256||b.release_at!==a.release_at||t?.length!==1||r?.length!==1||t[0].dashboard_sha256!==r[0].source_card_sha256||t[0].name!==r[0].track)return json({error:'Approved pick parent integrity mismatch'},409);
  return new Response(raw,{headers:{...headers,'Content-Type':'application/json','X-Parent-SHA256':h}});
 }
 const m=path.match(/^\/api\/mobile-scratch\/inbox\/([a-f0-9]{64})(\/ack)?$/);
 if(!m)return json({error:'Not found'},404);
 const id=m[1];
 if(!m[2]&&request.method==='GET'){
  const o=await bucket.get(key(id));if(!o)return json({error:'Not found'},404);
  return new Response(o.body,{headers:{...headers,'Content-Type':'application/octet-stream','Content-Length':String(o.size)}});
 }
 if(m[2]&&request.method==='POST'){
  const o=await bucket.get(key(id));if(!o){return (await bucket.head(done(id)))?json({ok:true}):json({error:'Not found'},404)}
  // Preserve immutable source, then remove queue marker. Retrying is idempotent.
  const b=await o.arrayBuffer();
  if(await digest(b)!==id)return json({error:'Checksum mismatch'},409);
  if(!await bucket.head(done(id)))await bucket.put(done(id),b,{customMetadata:o.customMetadata});
  await bucket.delete(key(id));return json({ok:true});
 }
 return json({error:'Method not allowed'},405);
}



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
   return json({files:list.objects.map(o=>({id:o.key.slice((ROOT+'pending/').length),name:o.customMetadata?.name,bytes:o.size,received_at:o.customMetadata?.received_at})),cursor:list.truncated?list.cursor:null});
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

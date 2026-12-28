import assert from 'node:assert/strict';
import {ownerMobileScratch as owner,desktopMobileScratch as desk} from '../src/mobile-scratch.js';
const map=new Map(),bucket={
 async get(k){let x=map.get(k);return x&&{body:x.b,size:x.b.length,uploaded:x.uploaded,customMetadata:x.m,text:async()=>new TextDecoder().decode(x.b),arrayBuffer:async()=>x.b.buffer.slice(x.b.byteOffset,x.b.byteOffset+x.b.byteLength)}},
 async head(k){return map.has(k)?{uploaded:map.get(k).uploaded}:null},async put(k,b,o){map.set(k,{b:typeof b==='string'?new TextEncoder().encode(b):new Uint8Array(b),m:o?.customMetadata,uploaded:new Date()})},async delete(k){map.delete(k)},
 async list(o){return {objects:[...map].filter(([k])=>k.startsWith(o.prefix)).map(([key,x])=>({key,size:x.b.length,customMetadata:x.m})),truncated:false}}
};
const r=(p,method='GET',body,headers={})=>new Request('https://test.invalid'+p,{method,body,headers});
assert.equal((await desk(r('/api/mobile-scratch/inbox'),bucket)).status,401);
let pair=await (await owner(r('/api/admin/mobile-scratch/pair','POST'),bucket)).json();
const h={Authorization:'Bearer '+pair.token};
const upload=()=>owner(r('/api/admin/mobile-scratch/upload','POST','sample',{'X-Scratch-Filename':'scratch.txt'}),bucket);
let f=await (await upload()).json();assert.equal(f.status,'QUEUED_FOR_DESKTOP');
const connection=()=>owner(r('/api/admin/mobile-scratch/upload','POST',undefined,{'X-Desktop-Connection-Status':'1'}),bucket);
assert.equal((await (await connection()).json()).last_check_in,null);
let x=await (await desk(r('/api/mobile-scratch/inbox','GET',undefined,h),bucket)).json();assert.equal(x.files.length,1);assert.equal((await (await connection()).json()).checked_recently,true);assert.equal(x.files[0].name,'scratch.txt');assert.ok(Number.isFinite(Date.parse(x.files[0].received_at)));const status=()=>owner(r('/api/admin/mobile-scratch/upload','POST',undefined,{'X-Scratch-Status':f.id}),bucket);assert.equal((await (await status()).json()).status,'QUEUED_FOR_DESKTOP');
assert.equal(await (await desk(r('/api/mobile-scratch/inbox/'+f.id,'GET',undefined,h),bucket)).text(),'sample');
assert.equal((await (await desk(r('/api/mobile-scratch/inbox/'+f.id+'/ack','POST',undefined,h),bucket)).json()).ok,true);
assert.equal((await (await upload()).json()).status,'RECEIVED_BY_DESKTOP');assert.equal((await (await status()).json()).status,'RECEIVED_BY_DESKTOP');
assert.equal((await (await desk(r('/api/mobile-scratch/inbox','GET',undefined,h),bucket)).json()).files.length,0);
await new Promise(resolve=>setTimeout(resolve,5));
await owner(r('/api/admin/mobile-scratch/pair','POST'),bucket);
assert.equal((await (await connection()).json()).last_check_in,null);
assert.equal((await desk(r('/api/mobile-scratch/inbox','GET',undefined,h),bucket)).status,401);
assert.equal((await owner(r('/api/admin/mobile-scratch/upload','POST','bad',{'X-Scratch-Filename':'../bad.txt'}),bucket)).status,400);
console.log('Mobile queue pairing, authorization, upload, delivery, acknowledgement, duplicate and key rotation passed');

const secret='c'.repeat(64),pin=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const qr=until=>owner(r('/api/admin/mobile-scratch/pair','POST',undefined,{'X-Desktop-Pair-Pin':pin,'X-Desktop-Pair-Until':String(until)}),bucket);
assert.equal((await qr(Date.now()-1)).status,400);
assert.equal((await qr(Date.now()+600000)).status,400);
assert.equal((await desk(r('/api/mobile-scratch/inbox','GET',undefined,{Authorization:'Bearer '+secret}),bucket)).status,401);
assert.deepEqual(await (await qr(Date.now()+240000)).json(),{ok:true});
assert.equal((await desk(r('/api/mobile-scratch/inbox','GET',undefined,{Authorization:'Bearer '+pin}),bucket)).status,401);
assert.equal((await desk(r('/api/mobile-scratch/inbox','GET',undefined,{Authorization:'Bearer '+secret}),bucket)).status,200);
console.log('QR approval: expired and overlong approvals rejected; public hash cannot authenticate; desktop secret accepted');

const nowParts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
const day=new Date(Date.UTC(+nowParts.year,+nowParts.month-1,+nowParts.day,+nowParts.hour-3)).toISOString().slice(0,10),slug='parx-racing',due=day+'T08:00:00Z',src='d'.repeat(64),card='e'.repeat(64);
const base={status:'VERIFIED_STAGED',scope:'OWNER_TIMEFORM_NATIVE_CORE_V1',race_date:day,release_at:due,source_sha256:src,tracks:[{slug,name:'Parx Racing',dashboard_sha256:card}]};
const packet={edition:'OWNER_TIMEFORM_COMPETITIVE_PICK_V2',date:day,release_at:due,source_sha256:src,tracks:[{slug,track:'Parx Racing',source_card_sha256:card,rows:[]}]};
const braw=JSON.stringify(packet),hash=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const k='pick-tickets/native-reference-stage/'+day+'.json',sk='projections/qa/'+day+'/staged-release.json';
await bucket.put(sk,JSON.stringify(base),{customMetadata:{customer_publish_approved:'true',release_at:due}});
await bucket.put(k,braw,{customMetadata:{sha256:await hash(braw),stage_only:'true',customer_publish_approved:'false',source_sha256:src,release_at:due}});
const pp='/api/mobile-scratch/inbox/pick-parent/'+day+'/'+slug,auth={Authorization:'Bearer '+secret};
assert.equal((await desk(r(pp),bucket)).status,401);
assert.equal(await (await desk(r(pp,'GET',undefined,auth),bucket)).text(),braw);
await bucket.put(k,braw,{customMetadata:{sha256:'f'.repeat(64)}});
assert.equal((await desk(r(pp,'GET',undefined,auth),bucket)).status,409);
const rh='a'.repeat(64),root='production/scratch-release/'+day+'/'+slug+'/',rk=root+'receipts/'+rh+'.json',dk=root+'delivery-receipts/'+rh+'.json';
const release=JSON.stringify({status:'VERIFIED_SCRATCH_RELEASE',date:day,slug,packet_sha256:rh,notice_sha256:'c'.repeat(64),scratches:5,results:{native_pick_revision:true}});
const proof=JSON.stringify({status:'VERIFIED_CUSTOMER_DELIVERY',date:day,slug,packet_sha256:rh,release_receipt_sha256:await hash(release)});
const dp='/api/mobile-scratch/inbox/delivery/'+day+'/'+slug+'/'+rh;
assert.equal((await (await desk(r(dp,'GET',undefined,auth),bucket)).json()).status,'PENDING');
await bucket.put(rk,release,{customMetadata:{content_sha256:await hash(release),customer_publish_approved:'true'}});
await bucket.put(dk,proof,{customMetadata:{sha256:await hash(proof),customer_publish_approved:'true'}});
assert.equal((await (await desk(r(dp,'GET',undefined,auth),bucket)).json()).publication_complete,true);
console.log('Exact live parent, authorization, mismatch rejection and delivery receipt checks passed');

const progress=()=>owner(r('/api/admin/mobile-scratch/upload','POST',undefined,{'X-Scratch-Progress':'1'}),bucket);
const report=(phase,authorization=auth)=>desk(r('/api/mobile-scratch/inbox/progress','POST',JSON.stringify({day,notices:[{id:f.id,phase,track:'belmont'}]}),authorization),bucket);
assert.equal((await report('PUBLISHED_VERIFIED')).status,400);
assert.equal((await report('NUMERICAL_RERUN',{})).status,401);
assert.equal((await report('NUMERICAL_RERUN')).status,200);
let ownerReport=await (await progress()).json();
assert.equal(ownerReport.notices.find(n=>n.id===f.id).status,'NUMERICAL_RERUN');
assert.equal((await report('DESKTOP_VERIFIED')).status,200);
ownerReport=await (await progress()).json();
assert.equal(ownerReport.notices.find(n=>n.id===f.id).status,'DESKTOP_VERIFIED');
await bucket.put('private/mobile-scratch/v1/publication-status/'+day+'.json',JSON.stringify({date:day,notices:[{notice_sha256:f.id,status:'PUBLISHED_VERIFIED',track:'belmont'}]}));
ownerReport=await (await progress()).json();
assert.equal(ownerReport.notices.find(n=>n.id===f.id).status,'PUBLISHED_VERIFIED');
assert.equal(ownerReport.notices.length,1);
console.log('Owner progress: paired report, status distinctions, and independent publication audit passed');


const morning=()=>owner(r('/api/admin/mobile-scratch/upload','POST',undefined,{'X-Morning-Progress':'1'}),bucket);
const morningPost=(body,authorization=auth)=>desk(r('/api/mobile-scratch/inbox/morning-progress','POST',JSON.stringify(body),authorization),bucket);
const mday=new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const mbody={desktop_busy:true,days:[{date:mday,phase:'SCORING_STARTED',products_ready:false,stage_signal:'NONE',tracks:[{code:'PRX',phase:'SCORED',races:9,private:'never stored'}],raw:'never stored'}]};
assert.equal((await morningPost(mbody,{})).status,401);
assert.equal((await morningPost({...mbody,days:[{...mbody.days[0],phase:'FAKE'}]})).status,400);
assert.equal((await morningPost(mbody)).status,200);
const stored=map.get('private/mobile-scratch/v1/morning-progress-v1');
assert.ok(!new TextDecoder().decode(stored.b).includes('never stored'));
let mr=await (await morning()).json();
assert.equal(mr.desktop_fresh,true);assert.equal(mr.days.find(x=>x.date===mday).desktop_phase,'SCORING_STARTED');
assert.equal(mr.days.find(x=>x.date===mday).tracks[0].races,9);
assert.equal(mr.days.find(x=>x.date===day).server_stage_verified,true);
stored.uploaded=new Date(Date.now()-180000);
mr=await (await morning()).json();assert.equal(mr.desktop_fresh,false);assert.equal(mr.desktop_busy,null);
console.log('Morning telemetry: auth, bounded status, sanitization, future date, independent stage proof, stale handling passed');

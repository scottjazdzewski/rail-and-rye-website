import assert from 'node:assert/strict';
import {ownerMobileScratch as owner,desktopMobileScratch as desk} from '../src/mobile-scratch.js';
const map=new Map(),bucket={
 async get(k){let x=map.get(k);return x&&{body:x.b,size:x.b.length,customMetadata:x.m,text:async()=>new TextDecoder().decode(x.b),arrayBuffer:async()=>x.b.buffer.slice(x.b.byteOffset,x.b.byteOffset+x.b.byteLength)}},
 async head(k){return map.has(k)?{}:null},async put(k,b,o){map.set(k,{b:typeof b==='string'?new TextEncoder().encode(b):new Uint8Array(b),m:o?.customMetadata})},async delete(k){map.delete(k)},
 async list(o){return {objects:[...map].filter(([k])=>k.startsWith(o.prefix)).map(([key,x])=>({key,size:x.b.length,customMetadata:x.m})),truncated:false}}
};
const r=(p,method='GET',body,headers={})=>new Request('https://test.invalid'+p,{method,body,headers});
assert.equal((await desk(r('/api/mobile-scratch/inbox'),bucket)).status,401);
let pair=await (await owner(r('/api/admin/mobile-scratch/pair','POST'),bucket)).json();
const h={Authorization:'Bearer '+pair.token};
const upload=()=>owner(r('/api/admin/mobile-scratch/upload','POST','sample',{'X-Scratch-Filename':'scratch.txt'}),bucket);
let f=await (await upload()).json();assert.equal(f.status,'QUEUED_FOR_DESKTOP');
let x=await (await desk(r('/api/mobile-scratch/inbox','GET',undefined,h),bucket)).json();assert.equal(x.files.length,1);assert.equal(x.files[0].name,'scratch.txt');assert.ok(Number.isFinite(Date.parse(x.files[0].received_at)));const status=()=>owner(r('/api/admin/mobile-scratch/upload','POST',undefined,{'X-Scratch-Status':f.id}),bucket);assert.equal((await (await status()).json()).status,'QUEUED_FOR_DESKTOP');
assert.equal(await (await desk(r('/api/mobile-scratch/inbox/'+f.id,'GET',undefined,h),bucket)).text(),'sample');
assert.equal((await (await desk(r('/api/mobile-scratch/inbox/'+f.id+'/ack','POST',undefined,h),bucket)).json()).ok,true);
assert.equal((await (await upload()).json()).status,'RECEIVED_BY_DESKTOP');assert.equal((await (await status()).json()).status,'RECEIVED_BY_DESKTOP');
assert.equal((await (await desk(r('/api/mobile-scratch/inbox','GET',undefined,h),bucket)).json()).files.length,0);
await owner(r('/api/admin/mobile-scratch/pair','POST'),bucket);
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

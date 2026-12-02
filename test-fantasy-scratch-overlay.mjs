import assert from "node:assert/strict";
import fs from "node:fs";
import {mergeScratchNotices,applyScratchOverlay,readFantasyScratchOverlay,scratchHash,fantasyScratchKey} from "./src/fantasy-scratch-overlay.js";
import {fantasyPreviewResponse,frozenBetaSlate,betaEntryProblem} from "./src/fantasy-beta-slate.js";
import {formatPrice,FORMATS} from "./src/fantasy-formats.js";
const data=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-12-02.json","utf8"));
const r=data.races[0],h=r.horses[0],at=Date.parse(data.date+"T15:00:00Z"),n={track:r.track,race:r.num,program:h.program,horse:h.name,observed_at:new Date(at).toISOString(),source:"OWNER_SUPPLIED_OFFICIAL_NOTICE"};
const x=mergeScratchNotices(data,null,[n],at),raw=JSON.stringify(x),md={official_scratch_only:"true",sha256:await scratchHash(raw)};
assert.equal(x.revision,1);assert.deepEqual(mergeScratchNotices(data,x,[n],at),x);
assert.throws(()=>mergeScratchNotices(data,x,[{...n,horse:"Incorrect name"}],at),/match frozen roster/);
assert.throws(()=>mergeScratchNotices(data,null,[{...n,source:"https://example.com"}],at),/invalid official notice/);
const d={...data,manualRaceChanges:applyScratchOverlay(data,x)},id=r.track+"-"+r.num+"-"+h.program;
for(const f of Object.values(FORMATS)){const a=formatPrice(data,f),b=formatPrice(d,f);assert.deepEqual([...a.horses.values()].map(z=>[z.id,z.name,z.post,z.salary]),[...b.horses.values()].map(z=>[z.id,z.name,z.post,z.salary]));assert.equal(b.horses.get(id).scratched,true);assert.match(betaEntryProblem([id],[],b.horses,at,f.slots),/scratched/);}
const env={ASSETS:{fetch:async()=>new Response(JSON.stringify(data))},CARDS_BUCKET:{get:async key=>key===fantasyScratchKey(data.date)?{text:async()=>raw,customMetadata:md}:null,list:async()=>({objects:[]})}};
assert.deepEqual(await readFantasyScratchOverlay(env,data),x);
const live=await (await fantasyPreviewResponse(env,new URL("https://example.com/"),data.date)).json();
assert.equal(live.scratchRevision,1);assert.equal(frozenBetaSlate(live).horses.get(id).scratched,true);assert.deepEqual(live.pricing.salaries,Object.fromEntries([...frozenBetaSlate(data).horses].map(([id,h])=>[id,h.salary])));
await assert.rejects(readFantasyScratchOverlay({CARDS_BUCKET:{get:async()=>({text:async()=>raw,customMetadata:{...md,sha256:"wrong"}})}},data),/checksum/);
console.log("DFS scratch-only overlay PASS: exact identity, idempotency, all format salary ledgers, server entry validation, actual customer preview and integrity rejection");

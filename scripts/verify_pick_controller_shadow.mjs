// Private-workspace command for the existing controller. Read-only qualification;
// no R2 client, secrets, live key, publication endpoint or production mode.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {preflightReferenceControllerShadow} from '../src/pick-reference-preflight.js';
const sha=b=>createHash('sha256').update(b).digest('hex');
const need=(v,m)=>{if(!v)throw Error('Controller handoff: '+m)};
const isHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const rawFile=p=>{
 const s=fs.lstatSync(p);need(s.isFile()&&!s.isSymbolicLink()&&s.size>0&&s.size<=32*1024*1024,'bounded regular input');
 return fs.readFileSync(p);
};
export async function verifyControllerHandoff(jobPath,jobSha){
 need(isHash(jobSha),'independent job digest required');
 const raw=rawFile(jobPath);need(sha(raw)===jobSha,'job bytes');
 const j=JSON.parse(raw);need(j.kind==='RR_PICK_CONTROLLER_HANDOFF_SHADOW'&&j.qualification_only===true&&j.release_eligible===false,'qualification job only');
 const root=fs.realpathSync(path.dirname(path.resolve(jobPath)));
 function pinned(ref){
  need(ref&&typeof ref.path==='string'&&ref.path&&!path.isAbsolute(ref.path)&&isHash(ref.sha256),'pinned relative input');
  const p=path.resolve(root,ref.path);
  need(p.startsWith(root+path.sep)&&fs.realpathSync(p)===p,'private workspace input escape');
  const b=rawFile(p);need(sha(b)===ref.sha256,'input digest');
  return b.toString('utf8');
 }
 const wire=pinned(j.candidate),source=pinned(j.source_expectation),audit=pinned(j.private_audit);
 const parent=j.parent?pinned(j.parent):null;
 const legacyScratchCards=j.legacy_scratch_cards?{prior:pinned(j.legacy_scratch_cards.prior),current:pinned(j.legacy_scratch_cards.current)}:null;
 // Python atomic() emits exact compact audit JSON followed by one LF. Pin both
 // the actual file and the original compact payload used in the wire.
 need(audit.endsWith('\n')&&!audit.endsWith('\n\n')&&isHash(j.private_audit_sha256)&&sha(audit.slice(0,-1))===j.private_audit_sha256,'private replay audit binding');
 const w=JSON.parse(wire),a=JSON.parse(audit);
 need(Array.isArray(a)&&Array.isArray(w.sequences)&&a.length===w.sequences.length,'complete private audit inventory');
 const byPool=new Map(a.map(x=>[x.pool?.id,x]));
 need(byPool.size===a.length,'duplicate private audit pool');
 const old=new Map((parent?JSON.parse(parent).sequences:[]).map(s=>[s.pool_id,s]));
 for(const s of w.sequences){
  const r=byPool.get(s.pool_id);need(r,'missing private pool audit');
  if(['ISSUED_HISTORY','UNAFFECTED_REUSED'].includes(r.reason)){
   const p=old.get(s.pool_id);need(p&&same(p,s),'private reuse audit changed parent');continue;
  }
  need(r.status===s.play_status&&Object.hasOwn(r,'house_ticket'),'private decision audit');
  if(s.reference_state==='NO_REFERENCE'){need(r.house_ticket===null,'private no-reference mismatch');continue;}
  const q=r.house_ticket,t=s.tickets?.[0];
  need(q&&t&&q.combinations===t.combinations&&q.cost_cents===t.total_cents&&same(q.programs,t.legs?.map(l=>l.programs)),'private selected rectangle mismatch');
 }
 const result=await preflightReferenceControllerShadow(wire,source,{candidate_sha256:j.candidate.sha256,source_expectation_sha256:j.source_expectation.sha256,private_audit_sha256:j.private_audit_sha256},j.clock,parent,legacyScratchCards);
 need(result.publication_eligible===false&&result.qualification_only===true,'qualification result');
 return {...result,job_sha256:jobSha,audit_file_sha256:j.private_audit.sha256,private_audit_bound:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{
  need(process.argv.length===4,'usage: node scripts/verify_pick_controller_shadow.mjs JOB.json TRUSTED_JOB_SHA');
  const result=await verifyControllerHandoff(process.argv[2],process.argv[3]);console.log(JSON.stringify(result));
 }catch(e){console.error('PICK_CONTROLLER_HANDOFF_HOLD',String(e.message??e).slice(0,160));process.exitCode=1;}
}

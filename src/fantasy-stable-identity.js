// Stable branding is separate from the immutable username and all contest records.
// Names pass server-side screening and save immediately; logos require human approval.
const MAX_LOGO=48000;
const TABLE="CREATE TABLE IF NOT EXISTS fantasy_stable_identity(account_id TEXT PRIMARY KEY,approved_name TEXT,pending_name TEXT,approved_logo TEXT,pending_logo TEXT,name_status TEXT NOT NULL DEFAULT 'default',logo_status TEXT NOT NULL DEFAULT 'default',revision INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL DEFAULT 0)";
export async function ensureStableIdentity(db){await db.prepare(TABLE).run();}
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
const fail=(error,status=400)=>json({error},status);
export function validStableName(value){
 if(typeof value!=="string")return null;
 const name=value.normalize("NFKC").trim().replace(/ +/g," ");
 if(name.length<3||name.length>30||!/^[A-Za-z0-9][A-Za-z0-9 &'’\-]*[A-Za-z0-9]$/.test(name)||/[&'’\-]{2,}/.test(name)||!/[a-z]/i.test(name))return null;
 const folded=name.toLowerCase().replace(/0/g,"o").replace(/1/g,"i").replace(/3/g,"e").replace(/4/g,"a").replace(/5/g,"s").replace(/7/g,"t").replace(/8/g,"b");
 const words=folded.split(/[^a-z]+/).filter(Boolean),compact=words.join(""),squeezed=compact.replace(/(.)\1{2,}/g,"$1");
 // Screen joined, spaced, punctuated, common digit substitutions and exaggerated spellings.
 const severe=/fuck|fuk|phuck|shit|shyt|bitch|biatch|cunt|kunt|porn|nazi|nigg|fagg|whore|slut|pussy|asshole|motherfuck|retard|killall|heilhitler|whitepower|admin|moderator|support|officialrail|douchebag|jackoff|jerkoff|blowjob|handjob|rimjob|cumshot|dickhead|dipshit|bastard/;
 if(severe.test(compact)||severe.test(squeezed)||words.some(w=>/^(ass|dick|cock|cum|sex|rape|rapist|pedophile|pedo|kike|chink|spic|dyke|twat|prick|douche|wank|wanker|bollocks|penis|vagina|tits|boobs|anal|xxx|kkk)$/.test(w))||/^(ass|dick|cock|cum|sex|rape|rapist|pedo|twat|wank|xxx|kkk)(stable|stables|racing|runners|horses|barn|farm)?$/.test(compact))return null;
 return name;
}
export function validatedLogo(value){
 if(typeof value!=="string"||value.length>MAX_LOGO*4/3+4||! /^[A-Za-z0-9+/]+={0,2}$/.test(value))return null;
 let b;try{b=Uint8Array.from(atob(value),c=>c.charCodeAt(0));}catch{return null;}
 if(b.length<100||b.length>MAX_LOGO||b[0]!==255||b[1]!==216||b.at(-2)!==255||b.at(-1)!==217)return null;
 // Accept bounded baseline/progressive JPEG with a real frame and scan. No SVG, HTML, remote URLs or metadata-bearing EXIF.
 let pos=2,frame=false;
 while(pos+4<b.length){if(b[pos++]!==255)return null;while(b[pos]===255)pos++;const marker=b[pos++];if(marker===0xda)return frame?value:null;
 const n=b[pos]*256+b[pos+1];if(n<2||pos+n>b.length-2)return null;
 if(marker===0xc0||marker===0xc2){if(n<8||b[pos+2]!==8)return null;const height=b[pos+3]*256+b[pos+4],width=b[pos+5]*256+b[pos+6];if(!width||!height||width>256||height>256)return null;frame=true;}
 if((marker>=0xe1&&marker<=0xef)||marker===0xfe)return null;
 pos+=n;
 }return null;
}
// Public identifiers are random, independent of private usernames and account IDs.
const defaultStableName=id=>"Stable "+id.slice(0,8).toUpperCase();
async function ensurePublicIds(db){
 await ensureStableIdentity(db);
 // Resolve old queued names once under the same filter, preserving any prior approved name on rejection.
 const {results:pending}=await db.prepare("SELECT i.account_id,i.pending_name,i.revision,a.username FROM fantasy_stable_identity i JOIN fantasy_accounts a ON a.id=i.account_id WHERE i.pending_name IS NOT NULL LIMIT 100").all();
 for(const r of pending||[]){const safe=validStableName(r.pending_name),allowed=safe&&safe.toLowerCase()!==String(r.username).toLowerCase();await db.prepare("UPDATE fantasy_stable_identity SET approved_name=CASE WHEN ? THEN ? ELSE approved_name END,pending_name=NULL,name_status=?,revision=revision+1 WHERE account_id=? AND revision=? AND pending_name=?").bind(allowed?1:0,safe,allowed?"approved":"rejected",r.account_id,r.revision,r.pending_name).run();}
 await db.prepare("CREATE TABLE IF NOT EXISTS fantasy_public_stables(account_id TEXT PRIMARY KEY,public_id TEXT NOT NULL UNIQUE)").run();
 await db.prepare("INSERT OR IGNORE INTO fantasy_public_stables(account_id,public_id) SELECT id,lower(hex(randomblob(16))) FROM fantasy_accounts WHERE username IS NOT NULL AND id NOT IN (SELECT account_id FROM fantasy_public_stables)").run();
}
const logoUrl=(id,revision)=>"/api/fantasy/account/stable-logo?stable="+encodeURIComponent(id)+"&v="+revision;
export async function privateNameForStable(db,id){
 if(typeof id!=="string"||! /^[a-f0-9]{32}$/.test(id))return null;
 await ensurePublicIds(db);
 return (await db.prepare("SELECT a.username FROM fantasy_public_stables p JOIN fantasy_accounts a ON a.id=p.account_id WHERE p.public_id=?").bind(id).first())?.username||null;
}
export async function decorateStableIdentities(db,rows){
 if(!rows.length)return rows;
 await ensurePublicIds(db);
 const {results}=await db.prepare("SELECT a.username,p.public_id,i.approved_name,CASE WHEN i.approved_logo IS NOT NULL THEN 1 ELSE 0 END AS has_logo,i.revision FROM fantasy_accounts a JOIN fantasy_public_stables p ON p.account_id=a.id LEFT JOIN fantasy_stable_identity i ON i.account_id=a.id").all();
 const map=new Map((results||[]).map(r=>[r.username.toLowerCase(),r]));
 return rows.map(({username,...row})=>{const r=map.get(String(username).toLowerCase());return {...row,stableId:r?.public_id||null,stableName:r?.approved_name&&r.approved_name.toLowerCase()!==String(username).toLowerCase()?r.approved_name:r?defaultStableName(r.public_id):"Stable",stableLogoUrl:r?.has_logo?logoUrl(r.public_id,r.revision):null};});
}
async function state(db,a){
 await ensurePublicIds(db);
 const r=await db.prepare("SELECT p.public_id,i.approved_name,i.pending_name,i.approved_logo IS NOT NULL AS has_logo,i.pending_logo IS NOT NULL AS has_pending_logo,i.name_status,i.logo_status,i.revision FROM fantasy_public_stables p LEFT JOIN fantasy_stable_identity i ON i.account_id=p.account_id WHERE p.account_id=?").bind(a.id).first();
 return {stableId:r?.public_id||null,stableName:r?.approved_name&&r.approved_name.toLowerCase()!==a.username.toLowerCase()?r.approved_name:r?defaultStableName(r.public_id):"Stable",stableLogoUrl:r?.has_logo?logoUrl(r.public_id,r.revision):null,pendingName:r?.pending_name||null,hasPendingLogo:Boolean(r?.has_pending_logo),nameStatus:r?.name_status||"default",logoStatus:r?.logo_status||"default",revision:r?.revision||0};
}
export async function publicStableLogo(db,url){await ensurePublicIds(db);const id=url.searchParams.get("stable")||"";if(!/^[a-f0-9]{32}$/.test(id))return fail("Not found",404);const r=await db.prepare("SELECT i.approved_logo AS logo FROM fantasy_stable_identity i JOIN fantasy_public_stables p ON p.account_id=i.account_id WHERE p.public_id=?").bind(id).first();if(!r?.logo)return fail("Not found",404);return new Response(Uint8Array.from(atob(r.logo),c=>c.charCodeAt(0)),{headers:{"Content-Type":"image/jpeg","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'"}});}
export async function handleStableIdentity(req,db,a){
 if(!a.username)return fail("Choose a username first.",409);
 await ensureStableIdentity(db);
 if(req.method==="GET")return json({identity:await state(db,a)});
 if(req.method!=="POST")return fail("Method not allowed",405);
 const size=Number(req.headers.get("content-length")||0);if(size>66000)return fail("Image too large.",413);
 const raw=await req.text();if(raw.length>66000)return fail("Image too large.",413);let input;try{input=JSON.parse(raw);}catch{return fail("Invalid request.");}
 const action=input.action;let field,value,status;
 if(action==="name"){field="name";value=validStableName(input.name);if(!value||value.toLowerCase()===a.username.toLowerCase())return fail("Choose an appropriate stable name different from your username (3–30 characters).");status="approved";}
 else if(action==="logo"){field="logo";value=validatedLogo(input.logo);if(!value)return fail("Use a valid small JPEG logo.");status="pending";}
 else if(action==="remove-logo"||action==="reset-name"){field=action==="remove-logo"?"logo":"name";value=null;status="default";}
 else return fail("Invalid action.");
 // Only one pending and one approved image per account; replacements overwrite pending content.
 await db.prepare("INSERT OR IGNORE INTO fantasy_stable_identity(account_id) VALUES(?)").bind(a.id).run();
 const sql=status==="approved"?`UPDATE fantasy_stable_identity SET approved_name=?,pending_name=NULL,name_status=?,revision=revision+1,updated_at=? WHERE account_id=?`:status==="pending"?`UPDATE fantasy_stable_identity SET pending_${field}=?,${field}_status=?,revision=revision+1,updated_at=? WHERE account_id=?`:`UPDATE fantasy_stable_identity SET approved_${field}=NULL,pending_${field}=?,${field}_status=?,revision=revision+1,updated_at=? WHERE account_id=?`;
 await db.prepare(sql).bind(value,status,Date.now(),a.id).run();
 return json({identity:await state(db,a)});
}
export async function moderateStableIdentity(req,db){
 await ensureStableIdentity(db);
 if(req.method==="GET"){const {results}=await db.prepare("SELECT a.username,i.pending_name,i.pending_logo,i.revision,i.name_status,i.logo_status FROM fantasy_stable_identity i JOIN fantasy_accounts a ON a.id=i.account_id WHERE i.pending_name IS NOT NULL OR i.pending_logo IS NOT NULL ORDER BY i.updated_at LIMIT 50").all();return json({pending:results||[]});}
 if(req.method!=="POST")return fail("Method not allowed",405);
 const input=await req.json();const {username,revision,field,decision}=input;
 if(!["name","logo"].includes(field)||!["approve","reject"].includes(decision)||!Number.isSafeInteger(revision)||typeof username!=="string")return fail("Invalid review");
 const sql=`UPDATE fantasy_stable_identity SET ${decision==="approve"?`approved_${field}=pending_${field},`:""}pending_${field}=NULL,${field}_status=?,revision=revision+1 WHERE account_id=(SELECT id FROM fantasy_accounts WHERE username=? COLLATE NOCASE) AND revision=? AND pending_${field} IS NOT NULL RETURNING revision`;
 const r=await db.prepare(sql).bind(decision==="approve"?"approved":"rejected",username,revision).first();return r?json({ok:true,revision:r.revision}):fail("Submission changed. Reload review queue.",409);
}

import {activeContestDate,requestContestDate,validStage,shiftDate} from "./fantasy-calendar.js";
export const followKey=name=>String(name||"").normalize("NFC").trim().replace(/\s+/g," ").toLowerCase();
const schema=[
"CREATE TABLE IF NOT EXISTS fantasy_horse_follows (account_id TEXT NOT NULL,horse_key TEXT NOT NULL,name TEXT NOT NULL,followed_at INTEGER NOT NULL,PRIMARY KEY(account_id,horse_key))",
"CREATE INDEX IF NOT EXISTS fantasy_horse_follow_key ON fantasy_horse_follows(horse_key)",
"CREATE TABLE IF NOT EXISTS fantasy_entry_inbox (account_id TEXT NOT NULL,notice_id TEXT NOT NULL,race_date TEXT NOT NULL,horse_key TEXT NOT NULL,name TEXT NOT NULL,track TEXT NOT NULL,race INTEGER NOT NULL,program TEXT NOT NULL,post INTEGER NOT NULL,read_at INTEGER,PRIMARY KEY(account_id,notice_id))",
"CREATE INDEX IF NOT EXISTS fantasy_entry_inbox_recent ON fantasy_entry_inbox(account_id,race_date)"
];
async function ensure(db){await db.batch(schema.map(sql=>db.prepare(sql)));}
async function loadSlate(env,url,date){const res=await env.ASSETS.fetch(new Request(new URL("/fantasy/slate-"+date+".json",url)));if(!res.ok)return null;const d=await res.json();return validStage(d,date)?d:null;}
export function listedEntries(slate){return slate.races.flatMap(r=>r.horses.map(h=>({key:followKey(h.name),name:h.name,track:r.track,race:r.num,program:h.program,post:r.post,id:JSON.stringify([slate.date,r.track,r.num,h.program,followKey(h.name)])})));}
// Use a single indexed set-based insert; scheduler and account reads are safely idempotent.
async function generate(db,slate,accountId=null){
 const entries=listedEntries(slate);
 await db.prepare("INSERT OR IGNORE INTO fantasy_entry_inbox(account_id,notice_id,race_date,horse_key,name,track,race,program,post) SELECT f.account_id,json_extract(e.value,'$.id'),?,f.horse_key,json_extract(e.value,'$.name'),json_extract(e.value,'$.track'),json_extract(e.value,'$.race'),json_extract(e.value,'$.program'),json_extract(e.value,'$.post') FROM json_each(?) e JOIN fantasy_horse_follows f ON f.horse_key=json_extract(e.value,'$.key') WHERE (? IS NULL OR f.account_id=?)").bind(slate.date,JSON.stringify(entries),accountId,accountId).run();
}
export async function refreshHorseInbox(env,url,at=Date.now()){
 if(!env.STORE_DB)return;const db=env.STORE_DB;await ensure(db);const day=activeContestDate(at);
 if(await db.prepare("SELECT 1 AS present FROM fantasy_horse_follows LIMIT 1").first()){
 const slate=await loadSlate(env,url,day);if(slate)await generate(db,slate);
 }
 await db.prepare("DELETE FROM fantasy_entry_inbox WHERE race_date<?").bind(shiftDate(day,-60)).run();
}
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"}});
export async function handleHorseFollowing(req,env,url,a){
 const db=env.STORE_DB;await ensure(db);const day=activeContestDate(),path=url.pathname;
 if(req.method==="POST"){
  const raw=await req.text();if(raw.length>4000)return reply({error:"Invalid request."},400);const input=JSON.parse(raw);
  if(path.endsWith("/horse-inbox")){
   if(input.action!=="read-all")return reply({error:"Invalid inbox action."},400);
   await db.prepare("UPDATE fantasy_entry_inbox SET read_at=? WHERE account_id=? AND read_at IS NULL").bind(Date.now(),a.id).run();
  }else if(input.action==="unfollow"){
   if(typeof input.key!=="string"||input.key.length>200)return reply({error:"Invalid horse."},400);
   await db.prepare("DELETE FROM fantasy_horse_follows WHERE account_id=? AND horse_key=?").bind(a.id,input.key).run();
  }else if(input.action==="follow"){
   const date=requestContestDate(url),slate=date&&await loadSlate(env,url,date);if(!slate)return reply({error:"Slate unavailable."},409);
   const h=listedEntries(slate).find(h=>h.track+"-"+h.race+"-"+h.program===input.id);
   if(!h)return reply({error:"Horse not found on this slate."},400);
   await db.prepare("INSERT OR IGNORE INTO fantasy_horse_follows(account_id,horse_key,name,followed_at) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM fantasy_horse_follows WHERE account_id=?)<500").bind(a.id,h.key,h.name,Date.now(),a.id).run();
   if(!await db.prepare("SELECT 1 AS present FROM fantasy_horse_follows WHERE account_id=? AND horse_key=?").bind(a.id,h.key).first())return reply({error:"Following list limit reached (500 horses)."},409);
  }else return reply({error:"Invalid following action."},400);
 }else if(req.method!=="GET")return reply({error:"Method not allowed."},405);
 const slate=await loadSlate(env,url,day);if(slate)await generate(db,slate,a.id);
 const following=(await db.prepare("SELECT horse_key AS key,name FROM fantasy_horse_follows WHERE account_id=? ORDER BY name COLLATE NOCASE").bind(a.id).all()).results||[];
 const notices=(await db.prepare("SELECT notice_id AS id,race_date AS date,name,track,race,program,post,read_at AS readAt FROM fantasy_entry_inbox WHERE account_id=? AND race_date>=? ORDER BY race_date DESC,post DESC,notice_id LIMIT 100").bind(a.id,shiftDate(day,-60)).all()).results||[];
 const unread=(await db.prepare("SELECT COUNT(*) AS n FROM fantasy_entry_inbox WHERE account_id=? AND read_at IS NULL AND race_date>=?").bind(a.id,shiftDate(day,-60)).first())?.n||0;
 return reply({following,notices,unread,activeDate:day,sourceReady:Boolean(slate)});
}

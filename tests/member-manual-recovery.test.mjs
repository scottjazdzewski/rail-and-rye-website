import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {handleAdminMembershipRecovery,handleMembershipApi} from "../src/memberships.js";
const site="https://railandryeracing.com",email="member@example.test",id="sub_fixture123",customer="cus_fixture123",price="price_fixture123";
const digest=v=>createHash("sha256").update(v).digest("hex");
test("verified manual recovery, expiration, single use, rate limit and normal email delivery",async t=>{
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE products(id TEXT PRIMARY KEY,category TEXT,status TEXT,race_date TEXT,created_at TEXT); CREATE TABLE orders(id TEXT PRIMARY KEY,product_id TEXT,pdf_key TEXT); CREATE TABLE bundle_order_items(product_id TEXT);");
 const store={prepare(sql){function bound(args){return {first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)};}return {...bound([]),bind(...args){return bound(args);}};},async batch(stmts){db.exec("BEGIN");try{const out=[];for(const s of stmts)out.push(await s.run());db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}}};
 const env={STORE_DB:store,STRIPE_LIVE_SECRET_KEY:"sk_live_fixture",RESEND_API_KEY:"re_fixture",ADMIN_EMAIL:"owner@example.test"};
 const now=Math.floor(Date.now()/1000);
 let state="active",mail=[];
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  if(String(url).endsWith("/subscriptions/"+id))return Response.json({id,livemode:true,customer,status:state,items:{data:[{price:{id:price},current_period_end:now+86400}]}});
  if(String(url).endsWith("/customers/"+customer))return Response.json({id:customer,email});
  if(String(url)==="https://api.resend.com/emails"){mail.push(JSON.parse(options.body));return Response.json({id:"mail_fixture"});}
  throw Error("Unexpected external request");
 });
 const post=(path,data,origin=site)=>new Request(site+path,{method:"POST",headers:{"Content-Type":"application/json",Origin:origin},body:JSON.stringify(data)});
 const admin=(data,origin)=>handleAdminMembershipRecovery(post("/api/admin/membership-recovery",{email,subscription_id:id,...data},origin),env);
 const verify=token=>{const r=post("/api/membership/verify",{token});return handleMembershipApi(r,env,new URL(r.url));};
 // Initialize schema with a mismatched email; no credentials can be issued.
 assert.equal((await admin({email:"wrong@example.test",manual:true})).status,409);
 db.prepare("INSERT INTO membership_price_history VALUES(?,?,?,?,?)").run(price,"monthly","live",2900,now);
 assert.equal((await admin({manual:true}, "https://example.test")).status,403);
 assert.equal((await admin({manual:true,send:true})).status,400);
 const issued=await admin({manual:true});assert.equal(issued.status,200);assert.match(issued.headers.get("cache-control"),/no-store/);
 const data=await issued.json();assert.equal(data.active,true);assert.equal(mail.length,0);
 assert.ok(data.expires_at>=now+3595&&data.expires_at<=now+3610);
 const token=new URL(data.manual_link).hash.slice(7);assert.match(token,/^[0-9a-f]{64}$/);
 const stored=db.prepare("SELECT * FROM membership_magic_links").get();assert.equal(stored.token_hash,digest(token));assert.notEqual(stored.token_hash,token);
 const first=await verify(token);assert.equal(first.status,200);assert.match(first.headers.get("set-cookie"),/Max-Age=2592000; Secure; HttpOnly; SameSite=Lax/);
 assert.equal((await verify(token)).status,403);
 const next=await (await admin({manual:true})).json();const expired=new URL(next.manual_link).hash.slice(7);
 db.prepare("UPDATE membership_magic_links SET expires_at=? WHERE token_hash=?").run(now-1,digest(expired));
 assert.equal((await verify(expired)).status,403);
 const third=await admin({manual:true});assert.equal(third.status,200);
 assert.equal((await admin({manual:true})).status,429);
 const publicReq=post("/api/membership/sign-in",{email,manual:true});
 const publicRes=await handleMembershipApi(publicReq,env,new URL(publicReq.url));
 assert.equal(publicRes.status,200);assert.deepEqual(await publicRes.json(),{sent:true});
 assert.equal(mail.length,1);assert.match(mail[0].text,/expires in 60 minutes/);
 state="canceled";const inactive=await (await admin({manual:true})).json();assert.equal(inactive.active,false);assert.equal(inactive.manual_link,undefined);
 db.close();
});

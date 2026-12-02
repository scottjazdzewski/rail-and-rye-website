import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {generateKeyPairSync,sign} from "node:crypto";
import {handleMembershipApi} from "../src/memberships.js";
import {verifiedGoogleGmail,googleClientId} from "../src/member-google-auth.js";
const origin="https://railandryeracing.com",clientId="123456-test.apps.googleusercontent.com",email="member@gmail.com";
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const jwk={...publicKey.export({format:"jwk"}),kid:"fixture",alg:"RS256",use:"sig"};
const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
function token(nonce,overrides={},header={alg:"RS256",kid:"fixture"}){
 const now=Math.floor(Date.now()/1000),payload={iss:"https://accounts.google.com",aud:clientId,iat:now,exp:now+300,nonce,email,email_verified:true,sub:"fixture-user",...overrides};
 const signed=enc(header)+"."+enc(payload);
 return signed+"."+sign("RSA-SHA256",Buffer.from(signed),privateKey).toString("base64url");
}
test("signed Google identity is bound to audience, nonce, lifetime and verified Gmail",async t=>{
 t.mock.method(globalThis,"fetch",async url=>{assert.equal(url,"https://www.googleapis.com/oauth2/v3/certs");return Response.json({keys:[jwk]});});
 const nonce="a".repeat(64),now=Math.floor(Date.now()/1000);
 assert.equal(googleClientId({}),null);assert.equal(googleClientId({GOOGLE_MEMBER_CLIENT_ID:clientId}),clientId);
 assert.equal(await verifiedGoogleGmail(token(nonce),clientId,nonce),email);
 for(const bad of [{aud:"wrong"},{azp:"wrong"},{iss:"https://wrong.test"},{exp:now-1},{iat:now-601},{nonce:"b".repeat(64)},{email_verified:false},{email:"member@example.test"},{sub:""}]){
  assert.equal(await verifiedGoogleGmail(token(nonce,bad),clientId,nonce),null);
 }
 const good=token(nonce),parts=good.split(".");
 parts[2]=(parts[2][0]==="A"?"B":"A")+parts[2].slice(1);
 assert.equal(await verifiedGoogleGmail(parts.join("."),clientId,nonce),null);
 assert.equal(await verifiedGoogleGmail(token(nonce,{}, {alg:"none",kid:"fixture"}),clientId,nonce),null);
});
test("Google recovery requires browser challenge, active membership and single-use token",async t=>{
 t.mock.method(globalThis,"fetch",async()=>Response.json({keys:[jwk]}));
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE products(id TEXT PRIMARY KEY,category TEXT,status TEXT,race_date TEXT,created_at TEXT); CREATE TABLE orders(id TEXT PRIMARY KEY,product_id TEXT,pdf_key TEXT); CREATE TABLE bundle_order_items(product_id TEXT); CREATE TABLE memberships(stripe_subscription_id TEXT PRIMARY KEY,stripe_customer_id TEXT,email TEXT,plan_slug TEXT,stripe_mode TEXT,status TEXT,period_end INTEGER,cancel_at_period_end INTEGER,synced_at INTEGER,created_at INTEGER,updated_at INTEGER);");
 const now=Math.floor(Date.now()/1000);
 db.prepare("INSERT INTO memberships VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("sub_fixture","cus_fixture",email,"monthly","live","active",now+86400,0,now,now,now);
 const store={prepare(sql){function bound(args){return {first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)};}return {...bound([]),bind(...args){return bound(args);}};},async batch(stmts){db.exec("BEGIN");try{const out=[];for(const s of stmts)out.push(await s.run());db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}}};
 const env={STORE_DB:store,ADMIN_EMAIL:"owner@gmail.com",GOOGLE_MEMBER_CLIENT_ID:clientId};
 const call=(route,body={},cookie="",requestOrigin=origin,method="POST")=>{
  const url=new URL("/api/membership/"+route,origin);
  return handleMembershipApi(new Request(url,{method,headers:{"Content-Type":"application/json",Origin:requestOrigin,"CF-Connecting-IP":"192.0.2.1",Cookie:cookie},...(method==="POST"?{body:JSON.stringify(body)}:{})}),env,url);
 };
 const challenge=async()=>{
  const r=await call("google-challenge");assert.equal(r.status,200);
  const cookie=r.headers.get("set-cookie").split(";")[0],data=await r.json();
  assert.match(r.headers.get("set-cookie"),/Secure; HttpOnly; SameSite=Strict/);
  return {cookie,nonce:data.nonce};
 };
 assert.equal((await (await call("google-config",{},"",origin,"GET")).json()).enabled,true);
 assert.equal((await call("google-challenge",{},"","https://wrong.test")).status,403);
 const a=await challenge(),credential=token(a.nonce);
 assert.equal((await call("google-verify",{credential})).status,403);
 const wrongBrowser=await challenge();
 assert.equal((await call("google-verify",{credential},wrongBrowser.cookie)).status,403);
 const login=await call("google-verify",{credential},a.cookie);
 assert.equal(login.status,200);assert.match(login.headers.get("set-cookie"),/Max-Age=2592000; Secure; HttpOnly; SameSite=Lax/);
 assert.equal((await call("google-verify",{credential},a.cookie)).status,403);
 const b=await challenge();assert.equal((await call("google-verify",{credential:token(b.nonce,{email:"other@gmail.com"})},b.cookie)).status,403);
 const c=await challenge();assert.equal((await call("google-verify",{credential:token(c.nonce,{email:"owner@gmail.com"})},c.cookie)).status,403);
 const d=await challenge();db.prepare("UPDATE memberships SET status='canceled'").run();
 assert.equal((await call("google-verify",{credential:token(d.nonce)},d.cookie)).status,403);
 const e=await challenge();db.prepare("UPDATE membership_google_challenges SET expires_at=?").run(now-1);
 assert.equal((await call("google-verify",{credential:token(e.nonce)},e.cookie)).status,403);
 assert.equal(db.prepare("SELECT count(*) AS n FROM membership_sessions").get().n,1);
 delete env.GOOGLE_MEMBER_CLIENT_ID;
 assert.equal((await call("google-challenge")).status,503);
 assert.equal((await (await call("google-config",{},"",origin,"GET")).json()).enabled,false);
 db.close();
});

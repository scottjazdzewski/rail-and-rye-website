import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {handleMembershipApi} from "../src/memberships.js";
import {hashPassword,validPassword,generateRecoveryCodes,recoveryCodeHash} from "../src/member-backup-crypto.js";

const email="member@example.test",password="long unique test password!";
const origin="https://railandryeracing.com",sha=value=>createHash("sha256").update(value).digest("hex");
function fixture(){
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE memberships(stripe_subscription_id TEXT,stripe_customer_id TEXT,email TEXT,plan_slug TEXT,stripe_mode TEXT,status TEXT,period_end INTEGER,cancel_at_period_end INTEGER,synced_at INTEGER); CREATE TABLE membership_sessions(token_hash TEXT PRIMARY KEY,email TEXT,expires_at INTEGER,created_at INTEGER);");
 const now=Math.floor(Date.now()/1000),raw="a".repeat(64);
 db.prepare("INSERT INTO memberships VALUES(?,?,?,?,?,?,?,?,?)").run("sub_fixture","cus_fixture",email,"monthly","live","active",now+86400,0,now);
 db.prepare("INSERT INTO membership_sessions VALUES(?,?,?,?)").run(sha(raw),email,now+86400,now);
 const store={prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {first:async()=>stmt.get(...args)||null,all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)};},run:async()=>db.prepare(sql).run()};},async batch(statements){db.exec("BEGIN");try{const rows=[];for(const stmt of statements)rows.push(await stmt.run());db.exec("COMMIT");return rows;}catch(e){db.exec("ROLLBACK");throw e;}}};
 const env={STORE_DB:store,ADMIN_EMAIL:"owner@example.test"};
 const send=(route,body,cookie="",requestOrigin=origin)=>{
  const url=new URL("/api/membership/"+route,origin);
  return handleMembershipApi(new Request(url,{method:"POST",headers:{Origin:requestOrigin,"Content-Type":"application/json","CF-Connecting-IP":"192.0.2.1",Cookie:cookie},body:JSON.stringify(body)}),env,url);
 };
 return {db,send,cookie:"__Host-rr_member="+raw,now};
}
test("backup credentials are salted and recovery codes are strong, scoped and normalized",async()=>{
 assert.equal(validPassword("short"),false);
 assert.equal(validPassword(password),true);
 const first=await hashPassword(password,"a".repeat(32));
 assert.equal(first,await hashPassword(password,"a".repeat(32)));
 assert.notEqual(first,await hashPassword(password,"b".repeat(32)));
 const codes=generateRecoveryCodes();
 assert.equal(codes.length,8);assert.equal(new Set(codes).size,8);
 assert.match(codes[0],/^[0-9a-f]{8}(-[0-9a-f]{8}){3}$/);
 assert.equal(await recoveryCodeHash(email,codes[0]),await recoveryCodeHash(email,codes[0].replace(/-/g,"").toUpperCase()));
 assert.notEqual(await recoveryCodeHash(email,codes[0]),await recoveryCodeHash("other@example.test",codes[0]));
});
test("enrollment requires a fresh verified session and rejects cross-origin and short passwords",async()=>{
 const f=fixture();
 assert.equal((await f.send("backup-setup",{password})).status,401);
 assert.equal((await f.send("backup-setup",{password},f.cookie,"https://example.test")).status,403);
 assert.equal((await f.send("backup-setup",{password:"short"},f.cookie)).status,400);
 f.db.prepare("UPDATE membership_sessions SET created_at=?").run(f.now-601);
 assert.equal((await f.send("backup-setup",{password},f.cookie)).status,403);
 f.db.close();
});
test("password and recovery login preserve entitlement; recovery codes are single use",async()=>{
 const f=fixture();
 const setup=await f.send("backup-setup",{password},f.cookie);
 assert.equal(setup.status,200);assert.match(setup.headers.get("cache-control"),/no-store/);
 const {recovery_codes:codes}=await setup.json();assert.equal(codes.length,8);
 const stored=f.db.prepare("SELECT * FROM membership_backup_credentials").get();
 assert.notEqual(stored.password_hash,password);assert.equal(stored.salt.length,32);
 assert.equal(f.db.prepare("SELECT count(*) AS n FROM membership_recovery_codes").get().n,8);
 assert.equal((await f.send("backup-sign-in",{email,mode:"password",credential:"wrong but long password"})).status,403);
 const login=await f.send("backup-sign-in",{email,mode:"password",credential:password});
 assert.equal(login.status,200);assert.match(login.headers.get("set-cookie"),/Max-Age=2592000; Secure; HttpOnly; SameSite=Lax/);
 const recovery=await f.send("backup-sign-in",{email,mode:"recovery",credential:codes[0]});
 assert.equal(recovery.status,200);
 assert.equal((await f.send("backup-sign-in",{email,mode:"recovery",credential:codes[0]})).status,403);
 f.db.prepare("UPDATE memberships SET status='canceled'").run();
 assert.equal((await f.send("backup-sign-in",{email,mode:"recovery",credential:codes[1]})).status,403);
 assert.equal(f.db.prepare("SELECT count(*) AS n FROM membership_recovery_codes").get().n,7);
 assert.equal((await f.send("backup-sign-in",{email,mode:"password",credential:password})).status,429);
 f.db.close();
});
test("changing credentials revokes previous recovery codes and other sessions",async()=>{
 const f=fixture();
 const initial=await (await f.send("backup-setup",{password},f.cookie)).json();
 const oldLogin=await f.send("backup-sign-in",{email,mode:"password",credential:password});assert.equal(oldLogin.status,200);
 assert.equal(f.db.prepare("SELECT count(*) AS n FROM membership_sessions").get().n,2);
 const changed=await f.send("backup-setup",{password:"different unique test password!"},f.cookie);
 assert.equal(changed.status,200);
 assert.equal(f.db.prepare("SELECT count(*) AS n FROM membership_sessions").get().n,1);
 assert.equal((await f.send("backup-sign-in",{email,mode:"recovery",credential:initial.recovery_codes[0]})).status,403);
 assert.equal((await f.send("backup-sign-in",{email,mode:"password",credential:password})).status,403);
 f.db.close();
});

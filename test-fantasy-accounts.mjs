import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {handleFantasyAccount,validateDraft} from "./src/fantasy-accounts.js";
const db=new DatabaseSync(":memory:");
const STORE_DB={prepare(sql){const stmt=db.prepare(sql);let vals=[];return {bind(...v){vals=v;return this},async first(){return stmt.get(...vals)||null},async run(){return stmt.run(...vals)}}},async batch(stmts){for(const s of stmts)await s.run()}};
const date="2026-11-29",slate={date,races:[{track:"Test",num:1,horses:[{program:"1"},{program:"2"}]}]};
const env={STORE_DB,RESEND_API_KEY:"re_test_fixture",ASSETS:{fetch:async()=>Response.json(slate)}};
let code="";
globalThis.fetch=async(url,opts)=>{assert.equal(url,"https://api.resend.com/emails");code=JSON.parse(opts.body).text.match(/\b\d{8}\b/)[0];return Response.json({id:"fake-email"});};
const origin="https://railandryeracing.com";
async function call(path,method="GET",data,session,otherOrigin){
 const url=new URL("/api/fantasy/account/"+path,origin),headers={"Origin":otherOrigin||origin,"CF-Connecting-IP":"192.0.2.1"};if(session)headers.Cookie=session;if(data)headers["Content-Type"]="application/json";
 const res=await handleFantasyAccount(new Request(url,{method,headers,...(data?{body:JSON.stringify(data)}:{})}),env,url);return {status:res.status,body:await res.json(),cookie:res.headers.get("Set-Cookie")?.split(";")[0]};
}
const anon=await call("draft");assert.equal(anon.status,401);
assert.equal((await call("code","POST",{email:"test@example.com"},null,"https://evil.example")).status,403);
async function signIn(email){assert.equal((await call("code","POST",{email})).status,200);const actual=code;const v=await call("verify","POST",{email,code:actual});assert.equal(v.status,200);assert.ok(v.cookie.startsWith("__Host-rr_fantasy="));assert.equal((await call("verify","POST",{email,code:actual})).status,403);return v.cookie;}
const a=await signIn("a@example.com"),b=await signIn("b@example.com");
assert.equal((await call("username","POST",{username:"Stable_A"},a)).status,200);
assert.equal((await call("username","POST",{username:"stable_a"},b)).status,409);
assert.equal((await call("me","GET",null,a)).body.account.username,"Stable_A");
assert.equal((await call("draft","PUT",{date,revision:0,selected:["Test-1-1"],watched:["Test-1-2"]},a)).status,200);
assert.deepEqual((await call("draft","GET",null,a)).body.draft.selected,["Test-1-1"]);
assert.deepEqual((await call("draft","GET",null,b)).body.draft.selected,[]);
assert.equal((await call("draft","PUT",{date,revision:0,selected:[],watched:[]},a)).status,409);
assert.equal((await call("draft","PUT",{date,revision:1,selected:["Test-1-1"],watched:["Test-1-1"]},a)).status,400);
assert.equal((await call("draft","PUT",{date,revision:1,selected:["Unknown"],watched:[]},a)).status,400);
assert.equal((await call("draft","PUT",{date,revision:1,selected:[],watched:["Test-1-1"]},a)).status,200);
assert.equal((await call("logout","POST",{},a)).status,200);
assert.equal((await call("draft","GET",null,a)).status,401);
const a2=await signIn("a@example.com");assert.deepEqual((await call("draft","GET",null,a2)).body.draft.watched,["Test-1-1"]);
assert.equal((await call("member","POST",{},b)).status,401);
assert.equal((await call("entry","POST",{},b)).status,404);
console.log("FANTASY_ACCOUNT_ISOLATION_AND_DRAFT_PERSISTENCE_PASS");

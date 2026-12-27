import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const origin='https://koyo141013.github.io',secret='c'.repeat(43);
async function harness(overrides={}){
 let authCalls=0;
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,scriptPath:new URL('./worker.mjs',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'),compatibilityDate:'2026-12-12',d1Databases:['DB'],bindings:{SITE_ORIGIN:origin,FIREBASE_API_KEY:'test-public-key',LOOTLABS_LINK:'https://links.lootlabs.gg/s?BrBroWBc',LOOTLABS_POSTBACK_SECRET:secret,...overrides},outboundService:async request=>{
  assert.equal(new URL(request.url).origin,'https://identitytoolkit.googleapis.com');authCalls++;
  const {email,password}=await request.json();if(password==='incorrect-password')return Response.json({error:{message:'INVALID_LOGIN_CREDENTIALS'}},{status:400});
  return Response.json({localId:email==='bob@example.com'?'uid-bob':'uid-alice',email,idToken:'ignored-provider-token',refreshToken:'ignored-refresh-token'});
 }}));
 let db;try{db=await mf.getD1Database('DB');}catch(error){await mf.dispose();throw new Error('D1 binding setup failed',{cause:error});}
 try{await db.exec(readFileSync(new URL('./migrations/0001_access.sql',import.meta.url),'utf8'));}catch(error){await mf.dispose();throw new Error('D1 schema setup failed',{cause:error});}
 const post=async(path,data={},token='',site=origin)=>{
  const response=await mf.dispatchFetch('https://api.example'+path,{method:'POST',headers:{Origin:site,'Content-Type':'application/json',Authorization:'Bearer '+token,'CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify(data)});
  return {status:response.status,data:await response.json()};
 };
 return {mf,db,post,authCalls:()=>authCalls};
}
test('real workerd/D1: provider authentication, verified completion, parallel claims and expiry',async()=>{
 const {mf,db,post,authCalls}=await harness();
 try{
  assert.equal((await post('/api/access',{key:'fake'})).status,401);
  assert.equal((await post('/api/register',{username:'not-email',password:'password-123'})).status,400);
  assert.equal(authCalls(),0);
  const alice=await post('/api/register',{username:'alice@example.com',password:'password-123'});assert.equal(alice.status,200);const token=alice.data.token;
  assert.equal((await post('/api/login',{username:'alice@example.com',password:'incorrect-password'})).status,401);
  const bob=await post('/api/register',{username:'bob@example.com',password:'password-456'});
  assert.equal((await post('/api/keys/start',{},token,'https://evil.example')).status,403);
  const start=await post('/api/keys/start',{},token);const flow=start.data.flow;assert.equal(start.status,200);assert.equal(start.data.url,`https://links.lootlabs.gg/s?BrBroWBc&puid=${flow}`);assert(!start.data.url.includes('BrBroWBc='));assert.equal(new URL(start.data.url).searchParams.get('puid'),flow);
  assert.equal((await post('/api/keys/claim',{flow},token)).status,202);
  assert.equal((await mf.dispatchFetch('https://api.example/api/lootlabs/wrong?click_id='+flow+'&unique_id=event1')).status,404);
  const callback='https://api.example/api/lootlabs/'+secret+'?click_id='+flow+'&unique_id=event1';
  assert.equal((await mf.dispatchFetch(callback)).status,200);const before=await db.prepare('SELECT completed FROM flows WHERE id=?').bind(flow).first();
  assert.equal((await mf.dispatchFetch(callback)).status,200);assert.deepEqual(await db.prepare('SELECT completed FROM flows WHERE id=?').bind(flow).first(),before);
  const claims=await Promise.all(Array.from({length:8},()=>post('/api/keys/claim',{flow},token)));
  assert.equal(claims.filter(r=>r.status===200).length,1);assert.equal(claims.filter(r=>r.status===409).length,7);
  const issued=claims.find(r=>r.status===200).data;assert.equal(issued.expires,before.completed+86400000);
  assert.equal((await post('/api/access',{key:issued.key},token)).status,200);
  assert.equal((await post('/api/access',{key:issued.key},bob.data.token)).status,403);
  assert.equal((await post('/api/keys/claim',{flow},bob.data.token)).status,400);
  const next=await post('/api/keys/start',{},token);
  assert.equal((await mf.dispatchFetch('https://api.example/api/lootlabs/'+secret+'?click_id='+next.data.flow+'&unique_id=event1')).status,409);
  assert.equal((await post('/api/keys/claim',{flow:next.data.flow},token)).status,202);
  await db.prepare('UPDATE keys SET expires=?').bind(Date.now()-1).run();assert.equal((await post('/api/access',{key:issued.key},token)).status,403);
  assert.equal((await post('/api/logout',{},token)).status,200);assert.equal((await post('/api/access',{key:issued.key},token)).status,401);
  assert.equal((await db.prepare('PRAGMA table_info(users)').all()).results.some(r=>/password|salt/i.test(r.name)),false);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM keys').first()).count,1);
 }finally{await mf.dispose();}
});
test('real workerd/D1: missing provider, CORS, oversized bodies and rate limits',async()=>{
 const {mf,post,authCalls}=await harness({FIREBASE_API_KEY:''});
 try{
  const health=await (await mf.dispatchFetch('https://api.example/health')).json();assert.equal(health.authConfigured,false);
  assert.equal((await post('/api/register',{username:'alice@example.com',password:'password-123'})).status,503);assert.equal(authCalls(),0);
  assert.equal((await mf.dispatchFetch('https://api.example/api/register',{method:'OPTIONS',headers:{Origin:'https://evil.example'}})).status,403);
  assert.equal((await mf.dispatchFetch('https://api.example/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'x'.repeat(4097)})).status,413);
  let result;for(let i=0;i<31;i++)result=await post('/api/login',{});assert.equal(result.status,429);
 }finally{await mf.dispose();}
});
test('email login UI integrates with the real Worker and D1',async()=>{
 const {mf,db}=await harness();const elements=new Map(),storage=new Map();
 const el=id=>{if(!elements.has(id))elements.set(id,{value:'',hidden:['studio','account-bar','key-panel','issued-key','copy-key'].includes(id),textContent:'',removeAttribute(){}});return elements.get(id);};
 const context=vm.createContext({window:{AntiLuaVoidAccessConfig:{apiBase:'https://api.example',loginMode:'email'}},document:{getElementById:el,createElement:()=>({}),body:{append:script=>queueMicrotask(()=>script.onload())}},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},URLSearchParams,location:{search:''},performance,AbortController,setTimeout,clearTimeout,setInterval:()=>1,clearInterval:()=>{},navigator:{clipboard:{writeText:async()=>{}}},fetch:(url,options)=>mf.dispatchFetch(url,{...options,headers:{...options.headers,Origin:origin,'CF-Connecting-IP':'192.0.2.2'}})});
 try{
  vm.runInContext(readFileSync(new URL('../access.js',import.meta.url),'utf8'),context);assert.equal(el('username').type,'email');assert.equal(el('username-label').textContent,'로그인 이메일');
  el('register-toggle').onclick();el('username').value='alice@example.com';el('password').value='password-123';await el('access-form').onsubmit({preventDefault(){}});assert(el('access-message').textContent.includes('계정을 만들었습니다'));assert(el('studio').hidden);
  await el('get-key').onclick();assert.equal(context.location.href,el('loot-link').href);const flow=new URL(el('loot-link').href).searchParams.get('puid');assert(flow);
  await el('check-key').onclick();assert(el('issued-key').hidden);
  await mf.dispatchFetch('https://api.example/api/lootlabs/'+secret+'?click_id='+flow+'&unique_id=ui-event');await el('check-key').onclick();assert(el('issued-key').textContent.startsWith('ALV-'));
  await el('open-studio').onclick();assert.equal(el('studio').hidden,false);assert(await context.window.AntiLuaVoidAccess.assert());
  await db.prepare('UPDATE keys SET expires=1').run();assert.equal(await context.window.AntiLuaVoidAccess.assert(),false);assert(el('studio').hidden);
  await el('logout').onclick();assert.equal(storage.size,0);
 }finally{await mf.dispose();}
});

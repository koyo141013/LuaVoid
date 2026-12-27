import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createService } from './server.mjs';
test('account, verified completion, ownership, one-time delivery, expiry and logout',async()=>{
 let now=1900000000000;const origin='https://koyo141013.github.io',secret='a'.repeat(43);
 const server=createService({database:':memory:',origin,secret,lootLink:'https://loot-link.com/s?example',clock:()=>now});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const root='http://127.0.0.1:'+server.address().port;
 let session='';
 const post=async(path,data={},bearer=session,site=origin)=>{const response=await fetch(root+path,{method:'POST',headers:{Origin:site,'Content-Type':'application/json',Authorization:'Bearer '+bearer},body:JSON.stringify(data)});return {status:response.status,data:await response.json()};};
 try{
  assert.equal((await post('/api/access',{key:'fake'})).status,401);
  assert.equal((await post('/api/register',{username:'alice',password:'short'})).status,400);
  let result=await post('/api/register',{username:'alice',password:'long-password-123'});assert.equal(result.status,200);session=result.data.token;
  assert.equal((await post('/api/login',{username:'alice',password:'wrong-password'})).status,401);
  assert.equal((await post('/api/access',{key:'ALV-fake'})).status,403);
  assert.equal((await post('/api/keys/start',{},session,'https://evil.example')).status,403);
  result=await post('/api/keys/start');assert.equal(result.status,200);const flow=result.data.flow;assert.equal(new URL(result.data.url).searchParams.get('puid'),flow);
  assert.equal((await post('/api/keys/claim',{flow})).status,202);
  assert.equal((await fetch(root+'/api/lootlabs/wrong?click_id='+flow+'&unique_id=event1')).status,404);
  const callback='/api/lootlabs/'+secret+'?click_id='+flow+'&unique_id=event1';
  now+=5000;assert.equal((await fetch(root+callback)).status,200);assert.equal((await fetch(root+callback)).status,200);
  result=await post('/api/keys/claim',{flow});assert.equal(result.status,200);const key=result.data.key,expires=result.data.expires;assert.equal(expires,now+86400000);
  assert.equal((await post('/api/keys/claim',{flow})).status,409);assert.equal((await post('/api/access',{key})).status,200);
  const other=await post('/api/register',{username:'bob',password:'long-password-456'});
  assert.equal((await post('/api/access',{key},other.data.token)).status,403);
  assert.equal((await post('/api/keys/claim',{flow},other.data.token)).status,400);
  const second=await post('/api/keys/start');assert.equal((await fetch(root+'/api/lootlabs/'+secret+'?click_id='+second.data.flow+'&unique_id=event1')).status,409);
  assert.equal((await post('/api/logout')).status,200);assert.equal((await post('/api/access',{key})).status,401);
  now=expires;result=await post('/api/login',{username:'alice',password:'long-password-123'});session=result.data.token;assert.equal((await post('/api/access',{key})).status,403);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test('rate limit and unconfigured provider fail closed',async()=>{
 const server=createService({database:':memory:'});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const root='http://127.0.0.1:'+server.address().port;
 try{const health=await (await fetch(root+'/health')).json();assert.equal(health.lootlabsConfigured,false);
  for(let i=0;i<31;i++){const response=await fetch(root+'/api/login',{method:'POST',headers:{Origin:'https://koyo141013.github.io','Content-Type':'application/json'},body:'{}'});assert.equal(response.status,i===30?429:400);await response.text();}
 }finally{await new Promise(resolve=>server.close(resolve));}
});

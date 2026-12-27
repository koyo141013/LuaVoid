import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createService} from './server.mjs';
test('login UI talks to real API, unlocks only after verified key, and locks on expiry',async()=>{
 let now=1900000000000;const secret='b'.repeat(43),origin='https://koyo141013.github.io';
 const server=createService({database:':memory:',origin,secret,lootLink:'https://loot-link.com/s?test',clock:()=>now});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 const elements=new Map(),storage=new Map();let tick;
 const el=id=>{if(!elements.has(id))elements.set(id,{value:'',hidden:['studio','account-bar','key-panel','issued-key','copy-key'].includes(id),disabled:false,textContent:''});return elements.get(id);};
 const context=vm.createContext({window:{AntiLuaVoidAccessConfig:{apiBase:base}},document:{getElementById:el,createElement:()=>({}),body:{append:script=>queueMicrotask(()=>script.onload())}},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},URLSearchParams,location:{search:''},performance:{now:()=>now},fetch:(url,options)=>fetch(url,{...options,headers:{...options.headers,Origin:origin}}),AbortController,setTimeout,clearTimeout,setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{},navigator:{clipboard:{writeText:async()=>{}}}});
 try{
  vm.runInContext(readFileSync(new URL('../access.js',import.meta.url),'utf8'),context);
  assert(el('studio').hidden);
  await el('get-key').onclick();assert(el('access-message').textContent.includes('아이디'));assert(el('studio').hidden);
  el('register-toggle').onclick();el('username').value='ui_alice';el('password').value='browser-test-password';await el('access-form').onsubmit({preventDefault(){}});
  assert(el('access-message').textContent.includes('계정을 만들었습니다'));assert(el('studio').hidden);assert.equal(el('password').value,'');
  await el('get-key').onclick();const flow=new URL(el('loot-link').href).searchParams.get('puid');assert(flow);
  await el('check-key').onclick();assert(el('issued-key').hidden);assert(el('studio').hidden);
  await fetch(base+'/api/lootlabs/'+secret+'?click_id='+flow+'&unique_id=ui-event');await el('check-key').onclick();assert(el('issued-key').textContent.startsWith('ALV-'));
  await el('open-studio').onclick();assert.equal(el('studio').hidden,false);assert(el('access-gate').hidden);
  assert(await context.window.AntiLuaVoidAccess.assert());
  now+=86400000;tick();assert(el('studio').hidden);assert.equal(el('access-gate').hidden,false);
  await el('logout').onclick();assert.equal(storage.size,0);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

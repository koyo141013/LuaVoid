'use strict';
(() => {
 const byId=id=>document.getElementById(id), cfg=window.AntiLuaVoidAccessConfig || {};
 const base=(cfg.apiBase||'').replace(/\/$/,'');
 if(cfg.loginMode==='email'){
  const username=byId('username');username.type='email';username.removeAttribute('pattern');username.minLength=3;username.maxLength=254;username.placeholder='you@example.com';byId('username-label').textContent='로그인 이메일';
 }
 let session='',key='',flow='',owner='',opened='',deadline=0,mode='login',loaded=false,expiryTimer;
 try{session=sessionStorage.getItem('alv-session')||'';key=sessionStorage.getItem('alv-key')||'';flow=sessionStorage.getItem('alv-flow')||'';
  owner=sessionStorage.getItem('alv-owner')||'';
  opened=sessionStorage.getItem('alv-opened')||'';}catch{}
 function persist(){try{for(const [name,value] of Object.entries({session,key,flow,owner,opened}))value?sessionStorage.setItem('alv-'+name,value):sessionStorage.removeItem('alv-'+name);}catch{}}
 const cacheName='antiluavoid:active:v1';
 function savedAccess(){
  try{
   const saved=JSON.parse(localStorage.getItem(cacheName));
   if(!saved)return null;
   if(saved.until>Date.now()&&saved.owner&&saved.key)return saved;
   localStorage.removeItem(cacheName);
  }catch{}
  return null;
 }
 function forgetSaved(){
  try{
   const saved=savedAccess();
   if(saved&&saved.owner===owner&&saved.key===key)localStorage.removeItem(cacheName);
  }catch{}
 }
 function remember(result){
  const until=Date.now()+result.expires-result.serverTime;
  try{
   localStorage.setItem(cacheName,JSON.stringify({owner,key,session,until}));
   return true;
  }catch{return false;}
 }
 // A pending ad flow always belongs to the tab that started it.
 const saved=savedAccess();
 if(!flow&&!key&&saved&&(!session||owner===saved.owner)){
  session=session||saved.session;
  owner=saved.owner;
  if(session)key=saved.key;
 }
 const message=text=>{byId('access-message').textContent=text;};
 async function api(path,input={}){
  if(!base)throw new Error('로그인 서버 연결 준비 중입니다. 운영자가 서버 주소와 LootLabs 설정을 완료해야 합니다.');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const response=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session}:{})},body:JSON.stringify(input),signal:controller.signal,credentials:'omit',cache:'no-store'});
   const result=await response.json();
   if(!response.ok){if(response.status===401){
     const previous=savedAccess();
     if(previous?.session===session&&session){
      try{localStorage.setItem(cacheName,JSON.stringify({...previous,session:''}));}catch{}
     }
     session='';clearKey();
    }
    if(response.status===403&&path==='/api/access'){forgetSaved();clearKey();}
    throw new Error(result.error||'요청에 실패했습니다.');}
   return result;
  }catch(e){if(e.name==='AbortError')throw new Error('서버 연결 시간이 초과되었습니다. 다시 시도하세요.');if(e instanceof TypeError)throw new Error('로그인 서버에 연결할 수 없습니다. 잠시 후 다시 시도하세요.');throw e;}finally{clearTimeout(timer);}
 }
 function clearKey(){
  clearInterval(expiryTimer);
  key='';opened='';deadline=0;
  byId('login-key').value='';
  byId('gate-logout').hidden=true;
  byId('issued-key').textContent='';
  byId('studio-key').textContent='';
  byId('studio-key').hidden=true;
  byId('toggle-key').textContent='키 보기';
  byId('key-panel').hidden=true;
  byId('key-remaining').textContent='';
  persist();
 }
 function lock(text){
  opened='';persist();
  if(!key)clearInterval(expiryTimer);
  byId('studio').hidden=true;byId('account-bar').hidden=true;byId('access-gate').hidden=false;
  if(typeof invalidate==='function')invalidate();
  if(text)message(text);
 }
 function setMode(next){
  byId('key-panel').hidden=true;
  mode=next;
  if(key)byId('username').oninput();
  byId('access-title').textContent=mode==='register'?'계정 만들기':'로그인';byId('access-submit').textContent=mode==='register'?'계정 만들기':'로그인';
  byId('login-key-label').hidden=mode==='register';byId('password').autocomplete=mode==='register'?'new-password':'current-password';
  byId('register-toggle').textContent=mode==='register'?'로그인으로 돌아가기':'계정 만들기';message('');
 }
 async function authenticate(){
  const email=byId('username').value.trim().toLowerCase();
  if(session&&(!email||email===owner))return;
  if(email!==owner){
   forgetSaved();
   session='';owner='';flow='';
   clearKey();
  }
  const result=await api('/api/'+(mode==='register'?'register':'login'),{username:byId('username').value,password:byId('password').value});
  session=result.token;owner=result.username;
  const saved=savedAccess();
  if(saved?.owner===owner&&!flow)key=saved.key;
  byId('password').value='';persist();
 }
 function trackExpiry(result){
  deadline=performance.now()+Math.max(0,result.expires-result.serverTime);
  const tick=()=>{
   const remaining=Math.max(0,deadline-performance.now());
   if(!remaining){
    forgetSaved();clearKey();
    lock('24시간 키가 만료되었습니다. 새 키를 받아 주세요.');
    return;
   }
   const seconds=Math.ceil(remaining/1000);
   const time='남은 시간 '+Math.floor(seconds/3600)+'시간 '+Math.floor(seconds%3600/60)+'분 '+seconds%60+'초';
   byId('key-remaining').textContent=time;
   byId('access-remaining').textContent=owner+' · '+time;
  };
  clearInterval(expiryTimer);
  expiryTimer=setInterval(tick,1000);
  tick();
 }
 function showKey(result){
  owner=result.username||owner;
  byId('username').value=owner;
  byId('login-key').value=key;
  byId('issued-key').textContent=key;
  byId('key-panel').hidden=false;
  byId('loot-link').hidden=true;
  byId('check-key').hidden=true;
  byId('issued-key').hidden=false;
  byId('copy-key').hidden=false;
  persist();
  byId('gate-logout').hidden=false;
  byId('storage-note').hidden=remember(result);
  trackExpiry(result);
 }
 async function unlock(){
  const result=await api('/api/access',{key});
  showKey(result);
  if(!key)return;
  if(!loaded){
   for(const file of ['app.js'])await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=file+'?v=0.10.0';script.onload=resolve;script.onerror=()=>reject(new Error('난독화 도구를 불러오지 못했습니다.'));document.body.append(script);});
   loaded=true;
  }
  byId('access-gate').hidden=true;byId('studio').hidden=false;byId('account-bar').hidden=false;
  opened='yes';persist();
 }
 byId('username').oninput=()=>{
  const changed=mode==='register'||byId('username').value.trim().toLowerCase()!==owner;
  if(!key)return;
  byId('key-panel').hidden=changed;
  byId('login-key').value=changed?'':key;
 };
 byId('register-toggle').onclick=()=>setMode(mode==='login'?'register':'login');
 byId('access-form').onsubmit=async event=>{
  event.preventDefault();byId('access-submit').disabled=true;
  try{
   // Explicit form submission authenticates the credentials entered on this screen.
   const entered=byId('login-key').value.trim();
   session='';persist();await authenticate();
   if(mode==='register'){setMode('login');message('계정을 만들었습니다. 로그인 키 얻기를 눌러 24시간 키를 받아 주세요.');return;}
   key=entered||key;await unlock();
  }catch(e){message(e.message);}finally{byId('access-submit').disabled=false;}
 };
 byId('get-key').onclick=async()=>{
  byId('get-key').disabled=true;
  try{
   if(mode==='register')throw new Error('계정을 먼저 만든 뒤 로그인 키 얻기를 눌러 주세요.');
   await authenticate();
   if(key){showKey(await api('/api/access',{key}));return;}
   byId('check-key').hidden=false;
   const result=await api('/api/keys/start');flow=result.flow;persist();
   const link=byId('loot-link');link.href=result.url;link.hidden=false;byId('key-panel').hidden=false;byId('issued-key').hidden=true;byId('copy-key').hidden=true;
   message('LootLabs로 이동합니다. 광고를 완료하면 키 발급 화면으로 돌아옵니다.');
   location.href=result.url;
  }catch(e){message(e.message);}finally{byId('get-key').disabled=false;}
 };
 async function claim(){
  byId('check-key').disabled=true;
  try{
   if(!flow)throw new Error('로그인 키 얻기부터 시작하세요.');
   const result=await api('/api/keys/claim',{flow});
   if(result.pending){message('광고 완료 확인을 기다리고 있습니다. 광고를 마친 뒤 다시 눌러 주세요.');return;}
   key=result.key;flow='';opened='';
   showKey(result);
   message('24시간 키가 발급되었습니다. 키를 복사해 보관하고 도구 열기를 눌러 주세요.');
  }catch(e){message(e.message);}finally{byId('check-key').disabled=false;}
 }
 byId('check-key').onclick=claim;
 byId('copy-key').onclick=async()=>{try{await navigator.clipboard.writeText(key);message('로그인 키를 복사했습니다.');}catch{message('키를 직접 선택해서 복사해 주세요.');}};
 byId('open-studio').onclick=async()=>{try{await unlock();}catch(e){message(e.message);}};
 byId('toggle-key').onclick=()=>{
  const display=byId('studio-key');
  display.hidden=!display.hidden;
  display.textContent=display.hidden?'':key;
  byId('toggle-key').textContent=display.hidden?'키 보기':'키 숨기기';
 };
 byId('studio-copy').onclick=async()=>{
  try{
   await navigator.clipboard.writeText(key);
   byId('studio-copy').textContent='복사 완료';
   setTimeout(()=>{byId('studio-copy').textContent='키 복사';},1800);
  }catch{if(byId('studio-key').hidden)byId('toggle-key').onclick();}
 };
 window.addEventListener?.('storage',event=>{
  if(event.key!==cacheName||event.newValue||!event.oldValue)return;
  const previous=JSON.parse(event.oldValue);
  if(previous.session!==session||previous.key!==key)return;
  session='';owner='';flow='';clearKey();lock('다른 탭에서 로그아웃했거나 키가 만료되었습니다.');
 });
 byId('gate-logout').onclick=byId('logout').onclick=async()=>{
  const revoke=session?api('/api/logout').catch(()=>{}):null;
  forgetSaved();
  byId('username').value='';
  byId('password').value='';
  session='';owner='';flow='';clearKey();
  lock('로그아웃했습니다.');
  await revoke;
 };
 window.AntiLuaVoidAccess=Object.freeze({assert:async()=>{
  try{const result=await api('/api/access',{key});trackExpiry(result);return !!key;}
  catch(e){lock(e.message);return false;}
 }});
 if(owner)byId('username').value=owner;
 if(!session&&saved)message('같은 계정으로 로그인하면 남은 키 시간을 복원합니다.');
 if(session&&key&&!flow){
  message('저장된 로그인 키를 확인하고 있습니다.');
  const restore=opened?unlock():api('/api/access',{key}).then(showKey);
  return restore.then(()=>message('')).catch(e=>lock(e.message));
 }else if(new URLSearchParams(location.search).get('key')==='return'){
  byId('key-panel').hidden=false;byId('loot-link').hidden=true;
  if(session&&flow)return claim();else message('광고를 시작한 브라우저 탭에서 돌아오거나 다시 로그인해 주세요.');
 }
 else if(!base)message('로그인 서버와 LootLabs 연결 준비 중입니다.');
})();

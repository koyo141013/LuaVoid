const DAY=86400000,encoder=new TextEncoder();
const fail=(status,message)=>Object.assign(new Error(message),{status});
const random=()=>{const bytes=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');};
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
async function equalSecret(a,b){if(!a||!b)return false;const x=await digest(a),y=await digest(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x.charCodeAt(i)^y.charCodeAt(i);return diff===0;}
async function readBody(request){
 const reader=request.body?.getReader();if(!reader)throw fail(400,'JSON 요청이 필요합니다.');
 const chunks=[];let length=0;
 for(;;){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>4096){await reader.cancel();throw fail(413,'요청이 너무 큽니다.');}chunks.push(value);}
 const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 let input;try{input=JSON.parse(new TextDecoder().decode(bytes));}catch{throw fail(400,'올바른 JSON 요청이 필요합니다.');}
 if(!input||typeof input!=='object'||Array.isArray(input))throw fail(400,'요청이 올바르지 않습니다.');return input;
}
async function limit(db,bucket,max,now){
 const row=await db.prepare(`INSERT INTO limits(bucket,count,expires) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END, expires=CASE WHEN expires<=? THEN ? ELSE expires END RETURNING count`).bind(bucket,now+3600000,now,now,now+3600000).first();
 if(row.count>max)throw fail(429,'요청이 너무 많습니다. 잠시 후 다시 시도하세요.');
}
async function firebaseAuth(input,register,env){
 if(!env.FIREBASE_API_KEY)throw fail(503,'무료 인증 서버 연결 준비 중입니다.');
 const email=typeof input.username==='string'?input.username.trim().toLowerCase():'';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof input.password!=='string'||input.password.length<10||encoder.encode(input.password).length>256)throw fail(400,'이메일과 10자 이상 256바이트 이하의 비밀번호를 입력하세요.');
 const method=register?'signUp':'signInWithPassword';
 let response;
 try{response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+method+'?key='+encodeURIComponent(env.FIREBASE_API_KEY),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:input.password,returnSecureToken:true}),signal:AbortSignal.timeout(10000)});}catch{throw fail(503,'인증 서비스 연결에 실패했습니다. 잠시 후 다시 시도하세요.');}
 if(!response.ok){await response.body?.cancel();throw fail(register?400:401,register?'계정을 만들 수 없습니다. 이메일과 비밀번호를 확인하세요.':'이메일 또는 비밀번호를 확인하세요.');}
 const result=await response.json();
 if(typeof result.localId!=='string'||!result.localId||typeof result.email!=='string')throw fail(503,'인증 서비스 응답을 확인할 수 없습니다.');
 // Only trust UID/email returned by Firebase over HTTPS. Client-supplied IDs/tokens are never identities.
 return {id:result.localId,username:result.email.toLowerCase()};
}
export default {
 async fetch(request,env){
  const origin=env.SITE_ORIGIN||'https://koyo141013.github.io',now=Date.now();
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
  if(request.headers.get('Origin')===origin)headers['Access-Control-Allow-Origin']=origin;
  const send=(status,data)=>new Response(status===204?null:JSON.stringify(data),{status,headers});
  try{
   const url=new URL(request.url),db=env.DB;
   if(request.method==='OPTIONS'){if(request.headers.get('Origin')!==origin)throw fail(403,'허용되지 않은 출처입니다.');return send(204);}
   if(request.method==='GET'&&url.pathname==='/health'){
    if(!db)throw fail(503,'계정 DB 연결 준비 중입니다.');await db.prepare('SELECT id FROM users LIMIT 1').first();
    return send(200,{ok:true,provider:'cloudflare-d1-firebase',authConfigured:!!env.FIREBASE_API_KEY,lootlabsConfigured:!!(env.LOOTLABS_LINK&&env.LOOTLABS_POSTBACK_SECRET)});
   }
   if(!db)throw fail(503,'계정 DB 연결 준비 중입니다.');
   if(request.method==='GET'&&url.pathname.startsWith('/api/lootlabs/')){
    const secret=env.LOOTLABS_POSTBACK_SECRET;
    if(!secret||!/^[a-zA-Z0-9_-]{43,128}$/.test(secret)||!await equalSecret(url.pathname,'/api/lootlabs/'+secret))throw fail(404,'경로를 찾을 수 없습니다.');
    const id=url.searchParams.get('click_id'),event=url.searchParams.get('unique_id');
    if(!id||!/^[A-Za-z0-9_-]{43}$/.test(id)||!event||event.length>200)throw fail(400,'Postback 값이 올바르지 않습니다.');
    const flow=await db.prepare('SELECT expires FROM flows WHERE id=?').bind(id).first();if(!flow||flow.expires<=now)throw fail(400,'키 발급 요청이 만료되었습니다.');
    // Batch and trigger are a single transaction. A duplicate event never changes another flow.
    const result=await db.batch([
     db.prepare('INSERT INTO events(id,flow,created) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING').bind(event,id,now),
     db.prepare('SELECT flow FROM events WHERE id=?').bind(event)
    ]);
    if(result[1].results[0]?.flow!==id)throw fail(409,'이미 처리된 완료 알림입니다.');return send(200,{ok:true});
   }
   if(request.method!=='POST')throw fail(404,'경로를 찾을 수 없습니다.');
   if(request.headers.get('Origin')!==origin)throw fail(403,'허용되지 않은 출처입니다.');
   if(!request.headers.get('Content-Type')?.startsWith('application/json'))throw fail(415,'JSON 요청이 필요합니다.');
   const input=await readBody(request);
   if(url.pathname==='/api/register'||url.pathname==='/api/login'){
    const peer=await digest(request.headers.get('CF-Connecting-IP')||'unknown');
    await limit(db,'auth:'+peer,30,now);
    const register=url.pathname==='/api/register';if(register)await limit(db,'register:'+peer,5,now);
    const account=await firebaseAuth(input,register,env);
    await db.prepare('INSERT INTO users(id,username) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET username=excluded.username').bind(account.id,account.username).run();
    const raw=random();await db.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(await digest(raw),account.id,now+DAY).run();
    return send(200,{token:raw,username:account.username});
   }
   const raw=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
   const account=raw&&await db.prepare('SELECT s.user,u.username FROM sessions s JOIN users u ON u.id=s.user WHERE s.digest=? AND s.expires>?').bind(await digest(raw),now).first();
   if(!account)throw fail(401,'로그인이 필요하거나 세션이 만료되었습니다.');
   if(url.pathname==='/api/logout'){await db.prepare('DELETE FROM sessions WHERE digest=?').bind(await digest(raw)).run();return send(200,{ok:true});}
   if(url.pathname==='/api/access'){
    const row=typeof input.key==='string'&&input.key.length<=100&&await db.prepare('SELECT expires FROM keys WHERE digest=? AND user=? AND expires>?').bind(await digest(input.key),account.user,now).first();
    if(!row)throw fail(403,'유효한 로그인 키가 필요합니다. 키가 만료되었거나 이 계정의 키가 아닙니다.');return send(200,{...row,username:account.username,serverTime:now});
   }
   if(url.pathname==='/api/keys/start'){
    if(!env.LOOTLABS_LINK||!env.LOOTLABS_POSTBACK_SECRET)throw fail(503,'LootLabs 연결 준비 중입니다.');
    const target=new URL(env.LOOTLABS_LINK);if(target.protocol!=='https:')throw fail(503,'LootLabs 링크 설정을 확인하세요.');
    await limit(db,'flow:'+account.user,20,now);const flow=random();
    await db.prepare('INSERT INTO flows(id,user,expires) VALUES (?,?,?)').bind(flow,account.user,now+1800000).run();
    // LootLabs campaign URLs use a bare query flag (for example ?BrBroWBc).
    // URLSearchParams serializes that flag as ?BrBroWBc=, which the provider rejects.
    const configured=env.LOOTLABS_LINK,hashAt=configured.indexOf('#'),head=hashAt<0?configured:configured.slice(0,hashAt),fragment=hashAt<0?'':configured.slice(hashAt),separator=head.includes('?')?(head.endsWith('?')||head.endsWith('&')?'':'&'):'?';
    return send(200,{flow,url:head+separator+'puid='+encodeURIComponent(flow)+fragment});
   }
   if(url.pathname==='/api/keys/claim'){
    if(typeof input.flow!=='string'||input.flow.length>100)throw fail(400,'발급 요청이 필요합니다.');
    const key='ALV-'+random();
    // UNIQUE(flow) plus INSERT SELECT makes concurrent claims issue only one key.
    const issued=await db.prepare(`INSERT INTO keys(digest,user,flow,expires) SELECT ?,user,id,completed+? FROM flows WHERE id=? AND user=? AND expires>? AND completed IS NOT NULL AND completed+?>? ON CONFLICT(flow) DO NOTHING RETURNING expires`).bind(await digest(key),DAY,input.flow,account.user,now,DAY,now).first();
    if(issued)return send(200,{key,expires:issued.expires,serverTime:now});
    const flow=await db.prepare('SELECT * FROM flows WHERE id=? AND user=?').bind(input.flow,account.user).first();
    if(!flow||flow.expires<=now)throw fail(400,'키 발급 요청이 만료되었습니다. 다시 시작하세요.');
    if(flow.completed===null)return send(202,{pending:true});throw fail(409,'이미 수령했거나 만료된 키입니다. 발급 화면에서 받은 키를 사용하세요.');
   }
   throw fail(404,'경로를 찾을 수 없습니다.');
  }catch(error){return send(error.status||503,{error:error.status?error.message:'서버가 요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요.'});}
 },
 async scheduled(event,env){
  const now=event.scheduledTime;await env.DB.batch([
   env.DB.prepare('DELETE FROM sessions WHERE expires<=?').bind(now),
   env.DB.prepare('DELETE FROM keys WHERE expires<=?').bind(now),
   env.DB.prepare('DELETE FROM limits WHERE expires<=?').bind(now),
   env.DB.prepare('DELETE FROM flows WHERE expires<=?').bind(now-7*DAY)
  ]);
 }
};

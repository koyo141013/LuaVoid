import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
const scrypt = promisify(derive), DAY = 86400000;
const token = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('hex');
const same = (a,b) => typeof a==='string' && typeof b==='string' && Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function createService(config = {}) {
 const origin = config.origin || process.env.SITE_ORIGIN || 'https://koyo141013.github.io';
 const link = config.lootLink || process.env.LOOTLABS_LINK || '';
 const secret = config.secret || process.env.LOOTLABS_POSTBACK_SECRET || '';
 const clock = config.clock || Date.now;
 if (secret && !/^[a-zA-Z0-9_-]{43,128}$/.test(secret)) throw new Error('Postback secret must contain 43-128 URL-safe random characters.');
 if(link && new URL(link).protocol!=='https:') throw new Error('LootLabs link must use HTTPS.');
 const db = new DatabaseSync(config.database || process.env.DATABASE_PATH || 'access.sqlite');
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS keys(digest TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS flows(id TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL, completed INTEGER, claimed INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, flow TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS limits(bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);`);
 const error = (status,message) => Object.assign(new Error(message),{status});
 function limit(bucket,max) {
  db.prepare('DELETE FROM limits WHERE expires<=?').run(clock());
  db.prepare('INSERT INTO limits VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1').run(bucket,clock()+3600000);
  if(db.prepare('SELECT count FROM limits WHERE bucket=?').get(bucket).count>max) throw error(429,'요청이 너무 많습니다. 잠시 후 다시 시도하세요.');
 }
 function session(req) {
  const raw = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  const row = raw && db.prepare('SELECT s.user,s.expires,u.username FROM sessions s JOIN users u ON u.id=s.user WHERE s.digest=? AND s.expires>?').get(hash(raw),clock());
  if(!row) throw error(401,'로그인이 필요하거나 세션이 만료되었습니다.');
  return row;
 }
 function license(user,key) {
  const row = typeof key==='string' && key.length<=100 && db.prepare('SELECT expires FROM keys WHERE digest=? AND user=? AND expires>?').get(hash(key),user,clock());
  if(!row) throw error(403,'유효한 로그인 키가 필요합니다. 키가 만료되었거나 이 계정의 키가 아닙니다.');
  return row;
 }
 async function body(req) {
  let size=0,parts=[];
  for await(const part of req){size+=part.length;if(size>4096)throw error(413,'요청이 너무 큽니다.');parts.push(part);}
  try{return JSON.parse(Buffer.concat(parts).toString());}catch{throw error(400,'올바른 JSON 요청이 필요합니다.');}
 }
 const server = http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  // Reverse proxies must not record URLs for the private postback route.
  if(req.headers.origin===origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');}
  res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
  const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
  try {
   const url=new URL(req.url,'http://localhost');
   if(req.method==='OPTIONS'){if(req.headers.origin!==origin)throw error(403,'허용되지 않은 출처입니다.');res.writeHead(204);res.end();return;}
   if(req.method==='GET'&&url.pathname==='/health'){send(200,{ok:true,lootlabsConfigured:!!(link&&secret)});return;}
   if(req.method==='GET'&&url.pathname.startsWith('/api/lootlabs/')){
    if(!secret||!same(url.pathname,'/api/lootlabs/'+secret))throw error(404,'경로를 찾을 수 없습니다.');
    const id=url.searchParams.get('click_id'),event=url.searchParams.get('unique_id');
    if(!id||!event||event.length>200)throw error(400,'Postback 값이 부족합니다.');
    const flow=db.prepare('SELECT * FROM flows WHERE id=?').get(id);
    if(!flow||flow.expires<=clock())throw error(400,'키 발급 요청이 만료되었습니다.');
    db.exec('BEGIN IMMEDIATE');
    try {
     const prior=db.prepare('SELECT flow FROM events WHERE id=?').get(event);
     if(prior && prior.flow!==id)throw error(409,'이미 처리된 완료 알림입니다.');
     if(!prior){db.prepare('INSERT INTO events VALUES (?,?)').run(event,id);db.prepare('UPDATE flows SET completed=COALESCE(completed,?) WHERE id=?').run(clock(),id);}
     db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    send(200,{ok:true});return;
   }
   if(req.method!=='POST')throw error(404,'경로를 찾을 수 없습니다.');
   if(req.headers.origin!==origin)throw error(403,'허용되지 않은 출처입니다.');
   if(!req.headers['content-type']?.startsWith('application/json'))throw error(415,'JSON 요청이 필요합니다.');
   const input=await body(req);
   if(!input||typeof input!=='object'||Array.isArray(input))throw error(400,'요청이 올바르지 않습니다.');
   const peer=req.socket.remoteAddress || 'unknown';
   if(url.pathname==='/api/register'||url.pathname==='/api/login'){
    limit('auth:'+peer,30);
    const username=typeof input.username==='string'?input.username.toLowerCase().trim():'';
    const password=input.password;
    if(!/^[a-z0-9_]{3,32}$/.test(username)||typeof password!=='string'||password.length<10||Buffer.byteLength(password)>256)throw error(400,'아이디는 영문·숫자·밑줄 3~32자, 비밀번호는 10자 이상 256바이트 이하로 입력하세요.');
    if(url.pathname==='/api/register'){
     limit('register:'+peer,5);
     const salt=token(),encoded=(await scrypt(password,salt,64)).toString('hex');
     try{db.prepare('INSERT INTO users(username,salt,password) VALUES (?,?,?)').run(username,salt,encoded);}catch(e){if(e.code?.startsWith('ERR_SQLITE'))throw error(409,'이 아이디로 계정을 만들 수 없습니다.');throw e;}
    }
    const user=db.prepare('SELECT * FROM users WHERE username=?').get(username);
    const encoded=(await scrypt(password,user?.salt||'missing-user-constant-salt',64)).toString('hex');
    if(!user||!same(encoded,user.password))throw error(401,'아이디 또는 비밀번호를 확인하세요.');
    const raw=token();db.prepare('DELETE FROM sessions WHERE expires<=?').run(clock());
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash(raw),user.id,clock()+DAY);
    send(200,{token:raw,username:user.username});return;
   }
   const account=session(req);
   if(url.pathname==='/api/logout'){db.prepare('DELETE FROM sessions WHERE digest=?').run(hash(req.headers.authorization.slice(7)));send(200,{ok:true});return;}
   if(url.pathname==='/api/access'){send(200,{...license(account.user,input.key),username:account.username,serverTime:clock()});return;}
   if(url.pathname==='/api/keys/start'){
    if(!link||!secret)throw error(503,'LootLabs 연결 준비 중입니다. 운영자가 서버 설정을 완료해야 합니다.');
    limit('flow:'+account.user,20);
    const id=token();db.prepare('INSERT INTO flows(id,user,expires) VALUES (?,?,?)').run(id,account.user,clock()+30*60000);
    const target=new URL(link);target.searchParams.set('puid',id);
    send(200,{flow:id,url:target.href});return;
   }
   if(url.pathname==='/api/keys/claim'){
    if(typeof input.flow!=='string')throw error(400,'발급 요청이 필요합니다.');
    const flow=db.prepare('SELECT * FROM flows WHERE id=? AND user=?').get(input.flow,account.user);
    if(!flow||flow.expires<=clock())throw error(400,'키 발급 요청이 만료되었습니다. 다시 시작하세요.');
    if(!flow.completed){send(202,{pending:true});return;}
    if(flow.claimed)throw error(409,'이미 수령한 키입니다. 발급 화면에서 받은 키를 사용하세요.');
    const expires=flow.completed+DAY,key='ALV-'+token();
    db.exec('BEGIN IMMEDIATE');
    try{db.prepare('INSERT INTO keys VALUES (?,?,?)').run(hash(key),account.user,expires);db.prepare('UPDATE flows SET claimed=1 WHERE id=?').run(flow.id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
    send(200,{key,expires,serverTime:clock()});return;
   }
   throw error(404,'경로를 찾을 수 없습니다.');
  }catch(e){send(e.status||500,{error:e.status?e.message:'서버 처리에 실패했습니다.'});}
 });
 server.on('close',()=>db.close());return server;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 createService().listen(Number(process.env.PORT||8787),'0.0.0.0',()=>console.log('AntiLuaVoid access service ready.'));
}

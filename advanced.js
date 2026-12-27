(function(root){
 'use strict';
 const parser=typeof module!=='undefined'&&module.exports?require('./vendor/luaparse.js'):root.luaparse;
 function advanced(source,options={}){
  if(!parser)throw new Error('구문 분석기를 불러오지 못했습니다. 페이지를 다시 열어 주세요.');
  let ast;
  try{ast=parser.parse(source,{ranges:true,luaVersion:'5.1',comments:!!options.operators});}
  catch(e){throw new Error('고급 모드는 Lua 5.1 호환 구문만 지원합니다. Luau 타입·continue·백틱 등은 고급 옵션을 끄고 사용하세요. '+e.message);}
  const edits=[],used=new Set(),random=()=>{
   const a=new Uint32Array(1);root.crypto.getRandomValues(a);return a[0];
  };
  function collect(node){if(!node||typeof node!=='object')return;if(node.type==='Identifier')used.add(node.name);for(const v of Object.values(node)){if(Array.isArray(v))v.forEach(collect);else if(v&&typeof v==='object')collect(v);}}
  collect(ast);
  if(options.globals&&used.has('setfenv'))throw new Error('전역 이름 숨김은 고정 전역 환경용입니다. setfenv 코드에서는 전역 이름 숨김 옵션을 꺼 주세요.');
  function newName(){let name;do{name='_LV'+random().toString(36)+random().toString(36);}while(used.has(name));used.add(name);return name;}
  const pool=[],poolMap=new Map(),rawCache=new Map();
  const needsPool=options.pool||options.fields||options.globals;
  const decoderName=needsPool?newName():null,envName=options.globals?newName():null;let globalCount=0;
  const numericItems=[],numericMap=new Map(),numericName=(options.numberpool||options.booleans)?newName():null;
  const operators=new Map(),operatorName=options.operators?newName():null,operatorAddress=addressAllocator();
  function operatorHeader(){if(!operators.size)return '';const a=newName(),b=newName(),ops=newName(),id=newName();return `local ${operatorName}=(function() local ${ops}={${Array.from(operators,([op,key])=>`[${key}]=function(${a},${b}) return ${a}${op}${b} end`).join(',')}};return function(${id},${a},${b}) return ${ops}[${id}](${a},${b}) end end)();\n`;}
  function dispatch(node){
   if(!operators.has(node.operator))operators.set(node.operator,operatorAddress());
   const nested=edits.filter(e=>e.start>=node.range[0]&&e.end<=node.range[1]);
   for(let i=edits.length-1;i>=0;i--)if(nested.includes(edits[i]))edits.splice(i,1);
   function render(child){const parts=[];let cursor=child.range[0];for(const e of nested.filter(e=>e.start>=child.range[0]&&e.end<=child.range[1]).sort((a,b)=>a.start-b.start)){parts.push(source.slice(cursor,e.start),typeof e.text==='function'?e.text():e.text);cursor=e.end;}parts.push(source.slice(cursor,child.range[1]));return parts.join('');}
   const trivia=(ast.comments||[]).filter(c=>c.range[0]>=node.range[0]&&c.range[1]<=node.range[1]&&!([node.left,node.right].some(child=>c.range[0]>=child.range[0]&&c.range[1]<=child.range[1]))).map(c=>source.slice(...c.range)+'\n').join('');
   replace(node,()=>trivia+`${operatorName}(${operators.get(node.operator)},(${render(node.left)}),(${render(node.right)}))`);
  }
  const packed=options.packed||options.permute;
  function addressAllocator(){
   const taken=new Set();
   return ()=>{
    let n;
    do{n=1000+random()%16776216;}while(taken.has(n));
    taken.add(n);
    return n;
   };
  }
  // Render a fresh expression for each reference, keeping one cached value per entry.
  function poolAddress(index){
   return options.sparse||options.numbers?numberExpr(index):index;
  }
  function internNumber(n){let item=numericMap.get(n);if(!item){item={value:n,index:0};numericItems.push(item);numericMap.set(n,item);}return ()=>numericName+'('+poolAddress(item.index)+')';}
  function numericHeader(){
   if(!numericItems.length)return '';
   for(let i=numericItems.length-1;i>0;i--){const j=random()%(i+1);[numericItems[i],numericItems[j]]=[numericItems[j],numericItems[i]];}
   const address=addressAllocator();
   const slots=[0,1,2];
   for(let i=slots.length-1;i>0;i--){
    const j=random()%(i+1);
    [slots[i],slots[j]]=[slots[j],slots[i]];
   }
   const rows=numericItems.map((item,i)=>{
    item.index=options.sparse?address():i+1;
    const a=1000+random()%65000,b=1000+random()%65000;
    const parts=[];
    parts[slots[0]]=item.value+a-b;
    parts[slots[1]]=a;
    parts[slots[2]]=b;
    const prefix=options.sparse?'['+item.index+']=':'';
    return prefix+'{'+parts.join(',')+'}';
   });
   const data=newName(),cache=newName(),id=newName(),row=newName(),value=newName();
   return `local ${numericName}=(function() local ${data}={${rows.join(',')}};local ${cache}={};return function(${id}) local ${value}=${cache}[${id}];if ${value}==nil then local ${row}=${data}[${id}];${value}=${row}[${slots[0]+1}]-${row}[${slots[1]+1}]+${row}[${slots[2]+1}];${cache}[${id}]=${value} end;return ${value} end end)();\n`;
  }
  const alphabet=(()=>{const chars=Array.from('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ');for(let i=chars.length-1;i>0;i--){const j=random()%(i+1);[chars[i],chars[j]]=[chars[j],chars[i]];}return chars.slice(0,16);})();
  function stringBytes(raw){
   // Preserve newer escapes whose meaning differs between Lua 5.1 and Luau.
   if(raw[0]==='"'||raw[0]==="'"){
    for(let i=1;i<raw.length-1;i++){if(raw[i]==='\\'){if(/[xuz]/.test(raw[++i]))return null;}}
   }
   const encoded=new TextEncoder().encode(raw.replace(/\r\n|\n\r|\r/g,'\n'));
   let latin='';for(let i=0;i<encoded.length;i+=8192)latin+=String.fromCharCode(...encoded.subarray(i,i+8192));
   const value=parser.parse('return '+latin,{luaVersion:'5.1',encodingMode:'pseudo-latin1'}).body[0].arguments[0].value;
   return Array.from(value,c=>c.charCodeAt(0));
  }
  function hideString(node){
   if(!rawCache.has(node.raw))rawCache.set(node.raw,stringBytes(node.raw));
   const bytes=rawCache.get(node.raw);if(bytes===null)return;
   replace(node,intern(bytes));
  }
  function intern(bytes){
   const key=bytes.join(',');let item=poolMap.get(key);
   if(!item){item={bytes,index:0};pool.push(item);poolMap.set(key,item);}
   // Parentheses also preserve Lua's f"literal" call shorthand.
   return ()=> '('+decoderName+'('+poolAddress(item.index)+'))';
  }
  const internName=name=>intern(Array.from(new TextEncoder().encode(name)));
  function encodeBytes(bytes){
   const seed=random()%256,mult=5+2*(random()%124),add=1+random()%255;
   let key=seed;const data=[seed,mult,add];
   for(const byte of bytes){key=(key*mult+add)%256;data.push((byte+key)%256);}
   if(!packed)return '{'+data.join(',')+'}';
   const storage=data.slice(3).map((value,index)=>({value,index}));
   if(options.permute){for(let i=storage.length-1;i>0;i--){const j=random()%(i+1);[storage[i],storage[j]]=[storage[j],storage[i]];}if(storage.length>1&&storage.every((c,i)=>c.index===i))storage.push(storage.shift());}
   const order=[];storage.forEach((c,i)=>{order[c.index]=i+1;});
   const text=storage.map(c=>alphabet[c.value>>4]+alphabet[c.value&15]).join('');
   // A leading byte escape keeps the basic string pass from expanding the payload.
   const literal=text?'"\\'+String(text.charCodeAt(0)).padStart(3,'0')+text.slice(1)+'"':'""';
   return '{'+[seed,mult,add,literal].join(',')+(options.permute?',{'+order.join(',')+'}':'')+'}';
  }
  function poolHeader(){
   if(!pool.length)return '';
   for(let i=pool.length-1;i>0;i--){const j=random()%(i+1);[pool[i],pool[j]]=[pool[j],pool[i]];}
   const address=addressAllocator();
   const rows=pool.map((item,index)=>{
    item.index=options.sparse?address():index+1;const prefix=options.sparse?'['+item.index+']=':'';
    if(!options.chunks)return prefix+encodeBytes(item.bytes);
    const chunks=[];
    for(let i=0;i<item.bytes.length;){
     const length=item.bytes.length;
     const size=i===0&&length>=4&&length<=23?1+random()%(length-1):6+random()%18;
     chunks.push({order:chunks.length,code:encodeBytes(item.bytes.slice(i,i+size))});
     i+=size;
    }
    for(let i=chunks.length-1;i>0;i--){const j=random()%(i+1);[chunks[i],chunks[j]]=[chunks[j],chunks[i]];}
    if(chunks.length>1&&chunks.every((c,i)=>c.order===i))chunks.push(chunks.shift());
    const order=[];chunks.forEach((c,i)=>{order[c.order]=i+1;});
    return prefix+'{{'+order.join(',')+'},{'+chunks.map(c=>c.code).join(',')+'}}';
   });
   const p=newName(),cache=newName(),char=newName(),concat=newName(),id=newName(),value=newName(),data=newName(),key=newName(),temp=newName(),j=newName(),entry=newName(),part=newName(),byte=newName(),map=newName(),payload=newName(),cipher=newName();
   const offset=newName();
   const iteration=options.permute?`for ${j}=1,#${data}[5] do local ${offset}=(${data}[5][${j}]-1)*2+1;`:`for ${offset}=1,#${payload},2 do `;
   const decode=packed?`local ${key}=${data}[1];local ${payload}=${data}[4];${iteration}local ${cipher}=${map}[${byte}(${payload},${offset})]*16+${map}[${byte}(${payload},${offset}+1)];${key}=(${key}*${data}[2]+${data}[3])%256;${temp}[#${temp}+1]=${char}((${cipher}-${key})%256) end;`:`local ${key}=${data}[1];for ${j}=4,#${data} do ${key}=(${key}*${data}[2]+${data}[3])%256;${temp}[#${temp}+1]=${char}((${data}[${j}]-${key})%256) end;`;
   const loop=options.chunks?`local ${entry}=${p}[${id}];for ${part}=1,#${entry}[1] do local ${data}=${entry}[2][${entry}[1][${part}]];${decode}end;`:`local ${data}=${p}[${id}];${decode}`;
   const mapping=packed?`local ${byte}=string.byte;local ${map}={${alphabet.map((c,i)=>'['+c.charCodeAt(0)+']='+i).join(',')}};`:'';
   return `local ${decoderName}=(function() local ${p}={${rows.join(',')}};local ${cache}={};local ${char},${concat}=string.char,table.concat;${mapping}return function(${id}) local ${value}=${cache}[${id}];if ${value}==nil then local ${temp}={};${loop}${value}=${concat}(${temp});${cache}[${id}]=${value} end;return ${value} end end)();\n`;
  }
  const scope=parent=>({parent,bindings:new Map()});
  function replace(node,text){edits.push({start:node.range[0],end:node.range[1],text});}
  function declare(node,env){const name=options.rename?newName():node.name;env.bindings.set(node.name,name);if(options.rename)replace(node,name);}
  function reference(node,env,mask=true){for(let s=env;s;s=s.parent){if(s.bindings.has(node.name)){const name=s.bindings.get(node.name);if(name!==node.name)replace(node,name);return;}}if(options.globals&&mask){globalCount++;const call=internName(node.name);replace(node,()=>envName+'['+call()+']');}}
  function numberExpr(n){
   const a=1024+random()%64000,b=1+random()%1024;
   switch(random()%5){case 0:return `(${n+a}-${a})`;case 1:return `((${n-a})+${a})`;case 2:return `((${n+a}-${a+b})+${b})`;case 3:return `((${n+a*b}-${a}*${b}))`;default:return `(${n+a}-0x${a.toString(16)})`;}
  }
  function dotPosition(start,end){
   let i=start;
   while(i<end){if(/\s/.test(source[i])){i++;continue;}if(source.startsWith('--',i)){const m=/^--\[(=*)\[/.exec(source.slice(i));if(m){const close=source.indexOf(']'+m[1]+']',i+m[0].length);i=close+m[1].length+2;}else{while(i<end&&!/[\r\n]/.test(source[i]))i++;}continue;}if(source[i]==='.')return i;break;}
   throw new Error('필드 접근 위치를 분석하지 못했습니다.');
  }
  function fn(node,env){const inner=scope(env);if(node.identifier&&node.identifier.type==='MemberExpression'&&node.identifier.indexer===':')inner.bindings.set('self','self');for(const p of node.parameters){if(p.type==='Identifier')declare(p,inner);}block(node.body,inner);}
  function expr(node,env,mask=true){if(!node)return;
   switch(node.type){
    case 'Identifier':reference(node,env,mask);break;
    case 'NumericLiteral':if(Number.isInteger(node.value)&&node.value>=0&&node.value<=16777215){if(options.numberpool)replace(node,internNumber(node.value));else if(options.numbers)replace(node,numberExpr(node.value));}break;
    case 'StringLiteral':if(options.pool)hideString(node);break;
    case 'BooleanLiteral':if(options.booleans){const n=1000+random()%900000,left=internNumber(n),right=internNumber(node.value?n:n+1);replace(node,()=> '('+left()+'=='+right()+')');}break;
    case 'NilLiteral':case 'VarargLiteral':break;
    case 'UnaryExpression':expr(node.argument,env);break;
    case 'BinaryExpression':expr(node.left,env);expr(node.right,env);if(options.operators)dispatch(node);break;
    case 'LogicalExpression':expr(node.left,env);expr(node.right,env);break;
    case 'MemberExpression':expr(node.base,env,mask);if(options.fields&&mask&&node.indexer==='.'){const dot=dotPosition(node.base.range[1],node.identifier.range[0]),call=internName(node.identifier.name);edits.push({start:dot,end:dot+1,text:'['});replace(node.identifier,()=>call()+']');}break;
    case 'IndexExpression':expr(node.base,env);expr(node.index,env);break;
    case 'CallExpression':expr(node.base,env);node.arguments.forEach(x=>expr(x,env));break;
    case 'StringCallExpression':expr(node.base,env);expr(node.argument,env);break;
    case 'TableCallExpression':expr(node.base,env);expr(node.arguments,env);break;
    case 'TableConstructorExpression':for(const f of node.fields){if(f.type==='TableKey')expr(f.key,env);if(f.type==='TableKeyString'&&options.fields){const call=internName(f.key.name);replace(f.key,()=> '['+call()+']');}expr(f.value,env);}break;
    case 'FunctionDeclaration':fn(node,env);break;
    default:throw new Error('지원하지 않는 표현식: '+node.type);
   }
  }
  function block(body,env){for(const node of body){switch(node.type){
   case 'LocalStatement':node.init.forEach(x=>expr(x,env));node.variables.forEach(x=>declare(x,env));break;
   case 'AssignmentStatement':node.variables.forEach(x=>expr(x,env));node.init.forEach(x=>expr(x,env));break;
   case 'FunctionDeclaration':if(node.isLocal)declare(node.identifier,env);else expr(node.identifier,env,false);fn(node,env);break;
   case 'CallStatement':expr(node.expression,env);break;
   case 'ReturnStatement':node.arguments.forEach(x=>expr(x,env));break;
   case 'IfStatement':for(const clause of node.clauses){expr(clause.condition,env);block(clause.body,scope(env));}break;
   case 'WhileStatement':expr(node.condition,env);block(node.body,scope(env));break;
   case 'RepeatStatement':{const inner=scope(env);block(node.body,inner);expr(node.condition,inner);break;}
   case 'DoStatement':block(node.body,scope(env));break;
   case 'ForNumericStatement':{expr(node.start,env);expr(node.end,env);expr(node.step,env);const inner=scope(env);declare(node.variable,inner);block(node.body,inner);break;}
   case 'ForGenericStatement':{node.iterators.forEach(x=>expr(x,env));const inner=scope(env);node.variables.forEach(x=>declare(x,inner));block(node.body,inner);break;}
   case 'BreakStatement':break;
   default:throw new Error('지원하지 않는 구문: '+node.type);
  }}}
  block(ast.body,scope(null));
  const header=(globalCount?`local ${envName}=(getfenv and getfenv(1)) or _ENV or _G;\n`:'')+((options.numberpool||options.booleans)?numericHeader():'')+(needsPool?poolHeader():'')+(options.operators?operatorHeader():'');
  if(header){const insertion=ast.body[0].range[0];edits.push({start:insertion,end:insertion,text:header});}
  edits.sort((a,b)=>a.start-b.start||a.end-b.end);
  const parts=[];let cursor=0;
  for(const e of edits){if(e.start<cursor)throw new Error('변환 범위가 충돌했습니다.');parts.push(source.slice(cursor,e.start),typeof e.text==='function'?e.text():e.text);cursor=e.end;}
  parts.push(source.slice(cursor));const output=parts.join('');
  // Refuse to return output if the rewritten program fails to parse.
  parser.parse(output,{luaVersion:'5.1'});
  return output;
 }
 root.LuaVoidAdvanced={transform:advanced};if(typeof module!=='undefined'&&module.exports)module.exports={transform:advanced};
})(typeof globalThis!=='undefined'?globalThis:this);

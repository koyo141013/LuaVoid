(function(root){
 'use strict';
 const parser=typeof module!=='undefined'&&module.exports?require('./vendor/luaparse.js'):root.luaparse;
 function transform(source){
  let ast;
  try{ast=parser.parse(source,{ranges:true,luaVersion:'5.1',comments:false});}
  catch(e){throw new Error('흐름 변환은 Lua 5.1 호환 구문만 지원합니다. Luau 전용 구문은 고급 옵션을 모두 끄고 사용하세요. '+e.message);}
  const names=new Set(),edits=[];
  const random=()=>{const a=new Uint32Array(1);root.crypto.getRandomValues(a);return a[0];};
  function collect(node){if(!node||typeof node!=='object')return;if(node.type==='Identifier')names.add(node.name);for(const v of Object.values(node)){if(Array.isArray(v))v.forEach(collect);else if(v&&typeof v==='object')collect(v);}}
  collect(ast);
  function newName(){let name;do{name='_LVflow'+random().toString(36)+random().toString(36);}while(names.has(name));names.add(name);return name;}
  function render(start,end){
   const within=edits.filter(e=>e.start>=start&&e.end<=end).sort((a,b)=>a.start-b.start);
   const parts=[];let cursor=start;
   for(const e of within){parts.push(source.slice(cursor,e.start),e.text);cursor=e.end;}
   parts.push(source.slice(cursor,end));return parts.join('');
  }
  const eligible=node=>['AssignmentStatement','CallStatement','ReturnStatement'].includes(node.type);
  function flatten(nodes){
   const state=newName(),labels=[],seen=new Set();
   for(let i=0;i<=nodes.length;i++){let n;do{n=10000+random()%900000;}while(seen.has(n));seen.add(n);labels.push(n);}
   const branches=nodes.map((node,i)=>{
    const end=i+1<nodes.length?nodes[i+1].range[0]:node.range[1];
    const code=render(node.range[0],end);
    return {index:i,code:state+'=='+labels[i]+' then\n'+code+'\n'+(node.type==='ReturnStatement'?'':state+'='+labels[i+1]+';\n')};
   });
   for(let i=branches.length-1;i>0;i--){const j=random()%(i+1);[branches[i],branches[j]]=[branches[j],branches[i]];}
   if(branches.every((b,i)=>b.index===i))branches.push(branches.shift());
   const start=nodes[0].range[0],end=nodes[nodes.length-1].range[1];
   const text='do local '+state+'='+labels[0]+';while '+state+'~='+labels[nodes.length]+' do\n'+branches.map((b,i)=>(i?'elseif ':'if ')+b.code).join('')+'end\nend end\n';
   // Nested function edits are already included in each rendered statement.
   for(let i=edits.length-1;i>=0;i--)if(edits[i].start>=start&&edits[i].end<=end)edits.splice(i,1);
   edits.push({start,end,text});
  }
  function visit(node){
   if(!node||typeof node!=='object')return;
   if(Array.isArray(node)){node.forEach(visit);return;}
   for(const v of Object.values(node))if(v&&typeof v==='object')visit(v);
   if(Array.isArray(node.body)){
    let run=[];
    function flush(){if(run.length>=2)flatten(run);run=[];}
    for(const statement of node.body){if(eligible(statement)){run.push(statement);if(run.length===32)flush();}else flush();}
    flush();
   }
  }
  visit(ast);
  const output=render(0,source.length);parser.parse(output,{luaVersion:'5.1'});return output;
 }
 root.LuaVoidFlow={transform};if(typeof module!=='undefined'&&module.exports)module.exports={transform};
})(typeof globalThis!=='undefined'?globalThis:this);

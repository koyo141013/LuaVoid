(function(root){
 'use strict';
 const parser=typeof module!=='undefined'&&module.exports?require('./vendor/luaparse.js'):root.luaparse;
 // Split sorted labels at a random point in each gap. Leaf checks keep exact matches.
 function dispatch(state,branches,random){
  const sorted=branches.slice().sort((a,b)=>a.key-b.key);
  function render(start,end){
   if(end-start<=3){
    const group=sorted.slice(start,end);
    if(random()%2)group.reverse();
    return group.map(({key,action},index)=>
     (index?'elseif ':'if ')+state+'=='+key+' then\n'+action+'\n'
    ).join('')+'end\n';
   }
   const middle=Math.floor((start+end)/2);
   const low=sorted[middle-1].key;
   const pivot=low+random()%(sorted[middle].key-low);
   const left=render(start,middle),right=render(middle,end);
   if(random()%2)return 'if '+state+'<='+pivot+' then\n'+left+'else\n'+right+'end\n';
   return 'if '+state+'>'+pivot+' then\n'+right+'else\n'+left+'end\n';
  }
  return render(0,sorted.length);
 }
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
  // A break inside an if/do must still target its original enclosing loop.
  // Nested loops already own their breaks, so their bodies need no further scan.
  function exitsOuterLoop(node){
   if(node.type==='BreakStatement')return true;
   if(node.type==='IfStatement')return node.clauses.some(clause=>clause.body.some(exitsOuterLoop));
   return node.type==='DoStatement'&&node.body.some(exitsOuterLoop);
  }
  const eligibleTypes=new Set([
   'AssignmentStatement','CallStatement','ReturnStatement','IfStatement','DoStatement',
   'ForNumericStatement','ForGenericStatement','WhileStatement','RepeatStatement'
  ]);
  const eligible=node=>eligibleTypes.has(node.type)&&!exitsOuterLoop(node);
  function flatten(nodes){
   const state=newName(),labels=[],seen=new Set();
   for(let i=0;i<=nodes.length;i++){let n;do{n=10000+random()%900000;}while(seen.has(n));seen.add(n);labels.push(n);}
   const branches=nodes.map((node,i)=>{
    const end=i+1<nodes.length?nodes[i+1].range[0]:node.range[1];
    const code=render(node.range[0],end);
    const delta=labels[i+1]-labels[i];
    const advance=node.type==='ReturnStatement'?'':'\n'+state+'='+state+'+('+delta+');';
    return {key:labels[i],action:code+advance};
   });
   const start=nodes[0].range[0],end=nodes[nodes.length-1].range[1];
   const text='do local '+state+'='+labels[0]+';while '+state+'~='+labels[nodes.length]+
    ' do\n'+dispatch(state,branches,random)+'end end\n';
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
    for(const statement of node.body){if(eligible(statement)){run.push(statement);if(run.length===128)flush();}else flush();}
    flush();
   }
  }
  visit(ast);
  const output=render(0,source.length);parser.parse(output,{luaVersion:'5.1'});return output;
 }
 root.LuaVoidFlow={transform,dispatch};if(typeof module!=='undefined'&&module.exports)module.exports={transform,dispatch};
})(typeof globalThis!=='undefined'?globalThis:this);

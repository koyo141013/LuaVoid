(function(root){
 'use strict';
 const parser=typeof module!=='undefined'&&module.exports?require('./vendor/luaparse.js'):root.luaparse;
 function transform(source,options={}){
  let ast;try{ast=parser.parse(source,{ranges:true,comments:true,scope:true,luaVersion:'5.1'});}catch(e){throw new Error('계산 함수 VM은 Lua 5.1 호환 구문만 지원합니다. '+e.message);}
  const used=new Set();
  const containsFunction=new WeakSet(),containsVarargs=new WeakSet();
  function collect(node){
   if(!node||typeof node!=='object')return;
   if(node.type==='Identifier')used.add(node.name);
   // Lua allows a single literal string or table argument without parentheses.
   if(node.type==='StringCallExpression'||node.type==='TableCallExpression'){
    node.arguments=[node.argument||node.arguments];
    delete node.argument;
    node.type='CallExpression';
   }
   if(node.type==='FunctionDeclaration')containsFunction.add(node);
   if(node.type==='VarargLiteral')containsVarargs.add(node);
   function visitChild(child){
    if(!child||typeof child!=='object')return;
    collect(child);
    if(containsFunction.has(child))containsFunction.add(node);
    if(containsVarargs.has(child))containsVarargs.add(node);
   }
   for(const child of Object.values(node)){
    if(Array.isArray(child))child.forEach(visitChild);
    else visitChild(child);
   }
  }
  collect(ast);
  const random=()=>{const a=new Uint32Array(1);root.crypto.getRandomValues(a);return a[0];};
  function name(){let s;do{s='_LVvm'+random().toString(36)+random().toString(36);}while(used.has(s));used.add(s);return s;}
  const helper=name(),opcodes=new Map(),keys=new Set(),kinds=new Map();
  let totalFunctions=0;
  // luaparse omits grouping parentheses from the call node's range.
  function expands(node,outerCall){
   if(node?.type!=='CallExpression'&&node?.type!=='VarargLiteral')return false;
   let end=node.range[1];
   for(const comment of ast.comments){
    if(comment.range[0]<end)continue;
    if(source.slice(end,comment.range[0]).trim())break;
    end=comment.range[1];
   }
   if(outerCall)return !source.slice(end,outerCall.range[1]-1).trim();
   return source.slice(end).trimStart()[0]!==')';
  }
  const packed=!!options.packed;
  const maxInstructions=packed?1536:512;
  const maxStatements=packed?384:128;
  // The packed stream carries the opcode and successor. Only operands stay in rows.
  const layout=packed?[0,1,2,3]:[1,2,3,4,5];
  const first=packed?1:0;
  for(let i=layout.length-1;i>first;i--){
   const j=first+random()%(i-first+1);
   [layout[i],layout[j]]=[layout[j],layout[i]];
  }
  function opcode(op){if(!opcodes.has(op)){let n;do{n=1000+random()%900000;}while(keys.has(n));keys.add(n);opcodes.set(op,n);kinds.set(n,op);}return opcodes.get(op);}
  function compile(fn,prefix='return '){
   if(!fn.body.length||fn.body.length>maxStatements)return null;
   const variadic=fn.parameters.at(-1)?.type==='VarargLiteral';
   const fixed=variadic?fn.parameters.slice(0,-1):fn.parameters;
   const env=new Map(),code=[];let reg=0;
   if(fn.identifier&&fn.identifier.type==='MemberExpression'&&fn.identifier.indexer===':')env.set('self',++reg);
   for(const p of fixed)env.set(p.name,++reg);
   const parameterCount=reg;
   const emit=(op,d,a,b)=>{const row=[opcode(op),d,a,b].filter(x=>x!==undefined);code.push(row);return row;};
   function prepareCall(node,scope){
    // Keep varargs in Lua's native argument list so trailing nils survive.
    if(node.type==='VarargLiteral'){
     if(!variadic)throw 0;
     return {slots:[],arities:['varargs']};
    }
    const method=node.base.type==='MemberExpression'&&node.base.indexer===':';
    if(node.arguments.length>(method?31:32))throw 0;
    const args=[];
    let fn;
    if(method){
     const receiver=expr(node.base.base,scope);
     args.push(receiver);
     const key=expr({type:'StringLiteral',raw:JSON.stringify(node.base.identifier.name)},scope);
     fn=++reg;
     emit('index',fn,receiver,key);
    }else fn=expr(node.base,scope);
    const tail=node.arguments.at(-1);
    const nested=expands(tail,node);
    for(const arg of node.arguments.slice(0,nested?-1:undefined))args.push(expr(arg,scope));
    const slots=[fn,...args];
    const arities=[args.length];
    if(nested){
     const inner=prepareCall(tail,scope);
     slots.push(...inner.slots);
     arities.push(...inner.arities);
    }
    return {slots,arities};
   }
   function expr(n,scope){
    if(n.type==='Identifier'){
     if(scope.has(n.name))return scope.get(n.name);
     // Resolve free names at the point of use, including after a callback changes an upvalue.
     const target=++reg;
     emit('read',target,'function() return '+n.name+' end');
     return target;
    }
    if(['NumericLiteral','BooleanLiteral','NilLiteral','StringLiteral'].includes(n.type)){const d=++reg;emit('const',d,n.type==='NilLiteral'?'nil':n.raw||String(n.value));return d;}
    if(n.type==='UnaryExpression'&&['-','not','#'].includes(n.operator)){const a=expr(n.argument,scope),d=++reg;emit(n.operator==='-'?'neg':n.operator==='not'?'not':'length',d,a);return d;}
    if(n.type==='BinaryExpression'&&['+','-','*','/','%','^','<','<=','>','>=','==','~=','..'].includes(n.operator)){const a=expr(n.left,scope),b=expr(n.right,scope),d=++reg;emit(n.operator,d,a,b);return d;}
    if(n.type==='LogicalExpression'&&['and','or'].includes(n.operator)){const a=expr(n.left,scope),d=++reg;emit('move',d,a);const skip=emit(n.operator==='and'?'falsejump':'truejump',0,d,0);const b=expr(n.right,scope);emit('move',d,b);skip[3]=code.length+1;return d;}
    if(n.type==='IndexExpression'||(n.type==='MemberExpression'&&n.indexer==='.')){const base=expr(n.base,scope),key=expr(n.type==='IndexExpression'?n.index:{type:'StringLiteral',raw:JSON.stringify(n.identifier.name)},scope),d=++reg;emit('index',d,base,key);return d;}
    if(n.type==='TableConstructorExpression'){
     if(n.fields.length>32)throw 0;
     const last=n.fields.at(-1);
     const expandLast=last?.type==='TableValue'&&expands(last.value);
     const values=[],shape=[];
     for(const field of n.fields){
      const keyed=field.type!=='TableValue';
      if(keyed){
       const key=field.type==='TableKey'?field.key:{type:'StringLiteral',raw:JSON.stringify(field.key.name)};
       values.push(expr(key,scope));
      }
      if(expandLast&&field===last)break;
      shape.push(keyed?'k':'v');
      values.push(expr(field.value,scope));
     }
     const tail=expandLast?prepareCall(last.value,scope):null;
     const d=++reg;
     if(tail)values.push(...tail.slots);
     emit('table:'+shape.join('')+':'+(tail?tail.arities.join(':'):''),d,'{'+values.join(',')+'}');
     return d;
    }
    if(n.type==='CallExpression'||n.type==='VarargLiteral'){
     const {slots,arities}=prepareCall(n,scope);
     const d=++reg;
     emit('call:'+arities.join(':'),d,'{'+slots.join(',')+'}');
     return d;
    }
    throw 0;
   }
   function genericLoop(statement,scope){
    const {iterators,variables}=statement;
    if(variables.length>32)throw 0;
    const factory=iterators[0];
    const iterator=++reg,state=++reg,control=++reg;
    if(iterators.length===1&&expands(factory)&&factory.base.type==='Identifier'&&
       ['pairs','ipairs'].includes(factory.base.name)){
     const {slots,arities}=prepareCall(factory,scope);
     const vector=[...slots,iterator,state,control];
     emit('multi:3:'+arities.join(':'),0,'{'+vector.join(',')+'}');
    }else if(iterators.length===3){
     // Evaluate the iterator triple just once, before introducing the loop variables.
     [iterator,state,control].forEach((dest,i)=>emit('move',dest,expr(iterators[i],scope)));
    }else throw 0;
    const inner=new Map(scope);
    const visible=variables.map(variable=>{
     const slot=++reg;
     inner.set(variable.name,slot);
     return slot;
    });
    const nil=++reg,finished=++reg;
    emit('const',nil,'nil');
    const start=code.length+1;
    const vector=[iterator,state,control,...visible];
    emit('multi:'+visible.length+':2',0,'{'+vector.join(',')+'}');
    // False is a valid control value. Assigning the visible variable must not change it.
    emit('move',control,visible[0]);
    emit('==',finished,control,nil);
    const exit=emit('truejump',0,finished,0);
    const breaks=[];
    block(statement.body,inner,breaks);
    emit('jump',0,start);
    exit[3]=code.length+1;
    for(const jump of breaks)jump[2]=code.length+1;
   }
   let statements=0;
   function literalNumber(n){if(n.type==='NumericLiteral'&&Number.isFinite(n.value)&&Math.abs(n.value)<=1000000)return n.value;if(n.type==='UnaryExpression'&&n.operator==='-'&&n.argument.type==='NumericLiteral')return -literalNumber(n.argument);throw 0;}
   function patchBranches(branches,target){
    for(const branch of branches)branch[3]=target;
   }
   // A condition only needs a destination. Keep value-producing and/or in expr().
   function conditionBranches(node,scope,whenTrue=false){
    if(node.type==='UnaryExpression'&&node.operator==='not'){
     return conditionBranches(node.argument,scope,!whenTrue);
    }
    if(node.type==='LogicalExpression'){
     const stopOnTrue=node.operator==='or';
     const left=conditionBranches(node.left,scope,stopOnTrue);
     const right=conditionBranches(node.right,scope,whenTrue);
     if(stopOnTrue===whenTrue)return left.concat(right);
     patchBranches(left,code.length+1);
     return right;
    }
    if(!whenTrue&&node.type==='BinaryExpression'&&['<','>','<=','>=','==','~='].includes(node.operator)){
     const left=expr(node.left,scope);
     const right=expr(node.right,scope);
     return [emit('unless:'+node.operator,left,right,0)];
    }
    return [emit(whenTrue?'truejump':'falsejump',0,expr(node,scope),0)];
   }
   function block(body,scope,breaks){for(const s of body){if(++statements>maxStatements)throw 0;
    if(s.type==='LocalStatement'||s.type==='AssignmentStatement'){
     if(s.variables.length>128)throw 0;
     const declaring=s.type==='LocalStatement';
     // Resolve every target before evaluating the right hand side.
     const targets=s.variables.map(target=>{
      if(target.type==='Identifier'){
       if(!declaring&&!scope.has(target.name)){
        // Only capture lexical bindings, never introduce a global assignment.
        if(!target.isLocal)throw 0;
        const parameter=name();
        return {setter:'function('+parameter+') '+target.name+'='+parameter+' end'};
       }
       return {slot:declaring?++reg:scope.get(target.name)};
      }
      if(declaring||!(target.type==='IndexExpression'||target.indexer==='.'))throw 0;
      const base=expr(target.base,scope),table=++reg;
      emit('move',table,base);
      const keyNode=target.type==='IndexExpression'?target.index:{type:'StringLiteral',raw:JSON.stringify(target.identifier.name)};
      const key=expr(keyNode,scope),savedKey=++reg;
      emit('move',savedKey,key);
      return {table,key:savedKey};
     });
     const values=[];
     const overwritten=new Set(targets.map(target=>target.slot).filter(Boolean));
     for(const [index,node] of s.init.entries()){
      const result=expr(node,scope);
      const count=s.variables.length-index;
      if(index===s.init.length-1&&count>1&&expands(node)){
       if(count>32)throw 0;
       const call=code.pop();
       const destinations=Array.from({length:count},()=>++reg);
       const inputs=call[2].slice(1,-1);
       const vector=inputs?[inputs,...destinations]:destinations;
       emit('multi:'+count+':'+kinds.get(call[0]).slice(5),0,'{'+vector.join(',')+'}');
       values.push(...destinations);
      }else if(overwritten.has(result)&&targets.length>1){
       // In a parallel assignment a later store can overwrite a source, e.g. a,b=b,a.
       const snapshot=++reg;
       emit('move',snapshot,result);
       values.push(snapshot);
      }else{
       const destination=targets[index]?.slot;
       const producer=code.at(-1);
       // Fresh expression results have one producer except for short-circuit values.
       const fresh=node.type!=='LogicalExpression'&&!(node.type==='Identifier'&&scope.has(node.name));
       if(destination&&fresh&&(declaring||s.init.length===1)&&producer?.[1]===result){
        producer[1]=destination;
        values.push(destination);
       }else values.push(result);
      }
     }
     if(declaring)s.variables.forEach((variable,i)=>scope.set(variable.name,targets[i].slot));
     const stores=targets.map((target,i)=>{
      let value=values[i];
      if(value===undefined){value=++reg;emit('const',value,'nil');}
      if(target.setter)return ['write',value,target.setter];
      return target.slot?['move',target.slot,value]:['setindex',target.table,target.key,value];
     });
     if(!declaring)stores.reverse();
     for(const store of stores){
      if(store[0]==='move'&&store[1]===store[2])continue;
      emit(...store);
     }
    }
    else if(s.type==='ReturnStatement'){
     if(s.arguments.length>32)throw 0;
     const values=s.arguments.map(n=>expr(n,scope));
     const last=s.arguments.at(-1);
     if(expands(last)){
      const call=code.pop();
      const prefix=values.slice(0,-1);
      const inputs=call[2].slice(1,-1);
      if(inputs)prefix.push(inputs);
      emit('tail:'+(values.length-1)+':'+kinds.get(call[0]).slice(5),0,'{'+prefix.join(',')+'}');
     }else if(values.length===1)emit('return',0,values[0]);
     else emit('ret'+values.length,0,'{'+values.join(',')+'}');
    }
    else if(s.type==='CallStatement')expr(s.expression,scope);
    else if(s.type==='DoStatement')block(s.body,new Map(scope),breaks);
    else if(s.type==='IfStatement'){
     const exits=[];
     for(const [index,clause] of s.clauses.entries()){
      const skip=clause.condition?conditionBranches(clause.condition,scope):[];
      block(clause.body,new Map(scope),breaks);
      const last=clause.body.at(-1)?.type;
      if(index+1<s.clauses.length&&last!=='ReturnStatement'&&last!=='BreakStatement'){
       exits.push(emit('jump',0,0));
      }
      patchBranches(skip,code.length+1);
     }
     for(const jump of exits)jump[2]=code.length+1;
    }
    else if(s.type==='WhileStatement'){
     const start=code.length+1,inner=[];
     const exit=conditionBranches(s.condition,scope);
     block(s.body,new Map(scope),inner);
     emit('jump',0,start);
     patchBranches(exit,code.length+1);
     for(const jump of inner)jump[2]=code.length+1;
    }
    else if(s.type==='RepeatStatement'){
     const start=code.length+1,localScope=new Map(scope),inner=[];
     block(s.body,localScope,inner);
     patchBranches(conditionBranches(s.condition,localScope),start);
     for(const jump of inner)jump[2]=code.length+1;
    }
    else if(s.type==='ForGenericStatement')genericLoop(s,scope);
    else if(s.type==='ForNumericStatement'){
     const stepValue=s.step?literalNumber(s.step):1;
     if(stepValue===0)throw 0;
     // Evaluate the bounds once in the outer scope. The body can reassign either source.
     const initial=expr(s.start,scope);
     const last=expr(s.end,scope);
     const step=++reg,counter=++reg,limit=++reg,visible=++reg;
     emit('const',step,String(stepValue));
     emit('bound',counter,initial);
     emit('bound',limit,last);
     const start=code.length+1;
     const exit=emit(stepValue>0?'unless:<=':'unless:>=',counter,limit,0);
     const inner=[],loopScope=new Map(scope);
     loopScope.set(s.variable.name,visible);
     emit('move',visible,counter);
     block(s.body,loopScope,inner);
     emit('+',counter,counter,step);
     emit('jump',0,start);
     exit[3]=code.length+1;
     for(const jump of inner)jump[2]=code.length+1;
    }
    else if(s.type==='BreakStatement'&&breaks)breaks.push(emit('jump',0,0));
    else throw 0;
   }}
   try{
    block(fn.body,env,null);
    if(fn.body.at(-1).type!=='ReturnStatement')emit('ret0',0,'{}');
    if(code.length>maxInstructions)return null;
   }catch{return null;}
   const params=[];if(parameterCount>fixed.length)params.push('self');params.push(...fixed.map(p=>p.name));
   const start=fn.body[0].range[0],end=fn.body[fn.body.length-1].range[1];
   const comments=ast.comments.filter(c=>c.range[0]>=start&&c.range[1]<=end).map(c=>source.slice(...c.range)+'\n').join('');
   const opcodeKey=1+random()%1000002,stride=1+random()%4096;
   const registers=new Map(),addresses=new Set();for(let i=1;i<=reg;i++){let address;do{address=1000+random()%999000;}while(addresses.has(address));addresses.add(address);registers.set(i,address);}
   function mapped(id){if(!registers.has(Number(id)))throw new Error('VM 레지스터 주소가 유효하지 않습니다.');return registers.get(Number(id));}
   // Keep the entry at slot 1 and shuffle the remaining instructions.
   const slots=code.map((_,i)=>i+1);
   for(let i=slots.length-1;i>1;i--){
    const j=1+random()%i;
    [slots[i],slots[j]]=[slots[j],slots[i]];
   }
   const rows=new Array(code.length);
   const bytes=packed?new Uint8Array(code.length*4):null;
   const stream=packed?new DataView(bytes.buffer):null;
   function encode(row,index){
    const slot=slots[index];
    const offset=slot*stride;
    const nextSlot=slots[index+1]||0;const values=row.slice(),kind=kinds.get(row[0]);let roles=[];
    if(kind==='const'||kind==='read'||kind==='write')roles=[1];else if(kind==='return')roles=[2];else if(kind==='jump')roles=[];else if(kind==='falsejump'||kind==='truejump')roles=[2];
    else if(kind.startsWith('unless:')||['neg','not','length','move','bound'].includes(kind))roles=[1,2];
    else if(/^ret\d+$/.test(kind)||kind.startsWith('table:')||kind.startsWith('call:')||kind.startsWith('multi:')||kind.startsWith('tail:')){
     if(kind.startsWith('table:')||kind.startsWith('call'))roles=[1];
     const list=String(values[2]).slice(1,-1);values[2]='{'+(list?list.split(',').map(id=>mapped(id)+offset).join(','):'')+'}';
    }else roles=[1,2,3];
    for(const field of roles)values[field]=mapped(values[field])+offset;
    values[0]=(values[0]+opcodeKey+offset)%1000003;
    if(kind==='jump')values[2]=slots[row[2]-1]+offset;
    if(kind.startsWith('unless:')||kind==='falsejump'||kind==='truejump')values[3]=slots[row[3]-1]+offset;
    if(packed){
     // 20 opcode bits and 11 successor bits fit even in signed 32-bit Lua runtimes.
     stream.setUint32((slot-1)*4,values[0]*2048+nextSlot,true);
    }else{
     values[4]=(1+random()%8192)*1024+nextSlot;
    }
    const fields=Array(packed?3:5).fill('0');
    values.forEach((value,i)=>{if(i>=first)fields[layout[i]-1]=value;});
    return '{'+fields.join(',')+'}';
   }
   code.forEach((row,index)=>{rows[slots[index]-1]=encode(row,index);});
   const header=packed?'[0]="'+Array.from(bytes,b=>'\\'+String(b).padStart(3,'0')).join('')+'",':'';
   return {start,end,instructions:code.length,text:comments+prefix+helper+'({'+header+rows.join(',')+'},{'+params.map((param,i)=>'['+mapped(i+1)+']='+param).join(',')+'},'+opcodeKey+','+stride+(variadic?',...':'')+')\n'};
  }
  // A terminal region can return directly to the chunk's caller. Starting after the
  // last closure keeps the declarations it captures in their original scope.
  function compileEntry(){
   let start=ast.body.length;
   while(start>0&&ast.body.length-start<maxStatements){
    const statement=ast.body[start-1];
    if(containsFunction.has(statement))break;
    if(statement.type==='AssignmentStatement'&&statement.variables.some(v=>v.type==='Identifier'&&!v.isLocal))break;
    start--;
   }
   const body=ast.body.slice(start);
   if(!body.length)return null;
   if(body.length===1&&body[0].type==='ReturnStatement'&&
      body[0].arguments.every(arg=>arg.type.endsWith('Literal')))return null;
   const parameters=body.some(statement=>containsVarargs.has(statement))?[{type:'VarargLiteral'}]:[];
   const edit=compile({body,parameters});
   return edit&&{...edit,statements:body.length};
  }
  const edits=[];
  function visit(n){if(!n||typeof n!=='object')return;if(Array.isArray(n)){n.forEach(visit);return;}
   if(n.type==='FunctionDeclaration'){totalFunctions++;const edit=compile(n);if(edit){edits.push(edit);return;}}
   for(const v of Object.values(n))if(v&&typeof v==='object')visit(v);
  }visit(ast);
  const applied=edits.length;
  let topLevel=0;
  if(options.minivm&&!used.has('setfenv')&&!used.has('getfenv')){
   const entry=compileEntry();
   if(entry){
    edits.push(entry);
    topLevel=entry.statements;
   }
   // Earlier locals can be captured by later functions. Keep their declarations in
   // the chunk and evaluate only the initializer list through a VM return.
   for(const statement of ast.body){
    if(entry&&statement.range[0]>=entry.start)break;
    if(statement.type!=='LocalStatement'||!statement.init.length||containsFunction.has(statement))continue;
    const prefix='local '+statement.variables.map(v=>v.name).join(',')+'=';
    const parameters=containsVarargs.has(statement)?[{type:'VarargLiteral'}]:[];
    const result={type:'ReturnStatement',range:statement.range,arguments:statement.init};
    const initializer=compile({body:[result],parameters},prefix);
    if(initializer){
     edits.push(initializer);
     topLevel++;
    }
   }
  }
  options.onVmInstructions?.(edits.reduce((total,edit)=>total+edit.instructions,0));
  options.onVmStats?.({total:totalFunctions,applied});
  options.onVmEntry?.({applied:topLevel,total:ast.body.filter(n=>!containsFunction.has(n)).length});
  if(!edits.length)return source;
  const instructions=name(),registers=name(),pc=name(),offset=name(),instruction=name(),op=name(),opcodeKey=name(),stride=name();
  const branches=Array.from(opcodes,([kind,key])=>{
   let index=0;
   const next=()=>`${registers}[${instruction}[3][${++index}]]`;
   function renderCall(arities){
    if(arities[0]==='varargs')return '...';
    const fn=next();
    const args=Array.from({length:Number(arities[0])},next);
    if(arities.length>1)args.push(renderCall(arities.slice(1)));
    return fn+'('+args.join(',')+')';
   }
   let action;if(kind==='const')action=`${registers}[${instruction}[2]]=${instruction}[3]`;
   else if(kind==='read')action=`${registers}[${instruction}[2]]=${instruction}[3]()`;
   else if(kind==='write')action=`${instruction}[3](${registers}[${instruction}[2]])`;
   else if(kind==='return')action=`return ${registers}[${instruction}[3]]`;
   else if(/^ret\d+$/.test(kind))action='return '+Array.from({length:Number(kind.slice(3))},(_,i)=>`${registers}[${instruction}[3][${i+1}]]`).join(',');
   else if(kind==='neg')action=`${registers}[${instruction}[2]]=-${registers}[${instruction}[3]]`;
   else if(kind==='not')action=`${registers}[${instruction}[2]]=not ${registers}[${instruction}[3]]`;
   else if(kind==='length')action=`${registers}[${instruction}[2]]=#${registers}[${instruction}[3]]`;
   else if(kind==='index')action=`${registers}[${instruction}[2]]=${registers}[${instruction}[3]][${registers}[${instruction}[4]]]`;
   else if(kind==='setindex')action=`${registers}[${instruction}[2]][${registers}[${instruction}[3]]]=${registers}[${instruction}[4]]`;
   else if(kind.startsWith('table:')){
    const [,shape,...arities]=kind.split(':');
    const fields=Array.from(shape,type=>type==='k'?'['+next()+']='+next():next());
    if(arities[0]!=='')fields.push(renderCall(arities));
    action=`${registers}[${instruction}[2]]={${fields.join(',')}}`;
   }
   else if(kind.startsWith('multi:')||kind.startsWith('tail:')){
    const [mode,count,...arities]=kind.split(':');
    if(mode==='tail'){
     const prefix=Array.from({length:Number(count)},next);
     action='return '+[...prefix,renderCall(arities)].join(',');
    }else{
     const call=renderCall(arities);
     const targets=Array.from({length:Number(count)},next);
     action=targets.join(',')+'='+call;
    }
   }
   else if(kind.startsWith('call:'))action=`${registers}[${instruction}[2]]=`+renderCall(kind.split(':').slice(1));
   else if(kind==='bound')action=`${registers}[${instruction}[2]]=${registers}[${instruction}[3]]+0`;
   else if(kind==='move')action=`${registers}[${instruction}[2]]=${registers}[${instruction}[3]]`;
   else if(kind==='jump')action=`${pc}=${instruction}[3]-${offset}`;
   else if(kind.startsWith('unless:')){
    const comparison=kind.slice(7);
    action=`if not (${registers}[${instruction}[2]]${comparison}${registers}[${instruction}[3]]) then ${pc}=${instruction}[4]-${offset} end`;
   }
   else if(kind==='falsejump')action=`if not ${registers}[${instruction}[3]] then ${pc}=${instruction}[4]-${offset} end`;
   else if(kind==='truejump')action=`if ${registers}[${instruction}[3]] then ${pc}=${instruction}[4]-${offset} end`;
   else action=`${registers}[${instruction}[2]]=${registers}[${instruction}[3]]${kind}${registers}[${instruction}[4]]`;
   // Register references vary with instruction position, including call/return vectors.
   action=action.replace(new RegExp(registers+'\\[('+instruction+'\\[[234]\\](?:\\[\\d+\\])?)\\]','g'),(_,address)=>registers+'[('+address+')-'+offset+']');
   action=action.replace(new RegExp(instruction+'\\[([1-4])\\]','g'),(_,n)=>instruction+'['+layout[Number(n)-1]+']');
   return {key,action};
  });
  const flow=typeof module!=='undefined'&&module.exports?require('./flow.js'):root.LuaVoidFlow;
  const dispatch=flow.dispatch(op,branches,random);
  let setup='';
  let fetchInstruction=`
    ${pc}=${instruction}[${layout[4]}]%1024
    local ${op}=(${instruction}[${layout[0]}]-${opcodeKey}-${offset})%1000003`;
  if(packed){
   const raw=name(),library=name(),buf=name(),index=name(),word=name();
   const a=name(),b=name(),c=name(),d=name();
   setup=`
    local ${raw}=${instructions}[0]
    local ${library}=buffer
    local ${buf}=type(${library})=="table" and ${library}.readu32 and ${library}.fromstring and ${library}.fromstring(${raw})`;
   fetchInstruction=`
    local ${index}=(${pc}-1)*4
    local ${word}
    if ${buf} then
     ${word}=${library}.readu32(${buf},${index})
    else
     local ${a},${b},${c},${d}=string.byte(${raw},${index}+1,${index}+4)
     ${word}=${a}+256*(${b}+256*(${c}+256*${d}))
    end
    ${pc}=${word}%2048
    local ${op}=((${word}-${pc})/2048-${opcodeKey}-${offset})%1000003`;
  }
  const implementation=`function(${instructions},${registers},${opcodeKey},${stride},...)
   local ${pc}=1
   ${setup}
   while ${pc}~=0 do
    local ${instruction}=${instructions}[${pc}]
    local ${offset}=${pc}*${stride}
    ${fetchInstruction}
    ${dispatch}
   end
  end`;
  let header=`local ${helper}=${implementation}\n`;
  if(options.decoys){
   const bank=name(),usedIds=new Set(),rows=[],fakeIds=[];
   function id(){let n;do{n=1000+random()%900000;}while(usedIds.has(n));usedIds.add(n);return n;}
   const real=id();rows.push(`[${real}]=${implementation}`);
   const count=8+random()%9;
   for(let i=0;i<count;i++){
    const key=id(),a=name(),b=name(),c=name(),d=name(),value=name(),counter=name(),seed=1000+random()%64000;
    const next=fakeIds.length?fakeIds[random()%fakeIds.length]:null;
    const result=next?`${bank}[${next}](${a},${b},${c},${d})`:value;
    rows.push(`[${key}]=function(${a},${b},${c},${d}) local ${value}=${seed};for ${counter}=1,2 do ${value}=(${value}+${1+random()%3000})%65521 end;if ${value}>=0 then return ${result} end;return ${value} end`);fakeIds.push(key);
   }
   for(let i=rows.length-1;i>0;i--){const j=random()%(i+1);[rows[i],rows[j]]=[rows[j],rows[i]];}
   header=`local ${helper};do local ${bank};${bank}={${rows.join(',')}};${helper}=function(...) return ${bank}[${real}](...) end end\n`;
  }
  edits.push({start:ast.body[0].range[0],end:ast.body[0].range[0],text:header});edits.sort((a,b)=>a.start-b.start||a.end-b.end);
  const parts=[];let cursor=0;for(const e of edits){parts.push(source.slice(cursor,e.start),e.text);cursor=e.end;}parts.push(source.slice(cursor));
  const output=parts.join('');parser.parse(output,{luaVersion:'5.1'});return output;
 }
 root.LuaVoidMiniVM={transform};if(typeof module!=='undefined'&&module.exports)module.exports={transform};
})(typeof globalThis!=='undefined'?globalThis:this);

(function(root){
 'use strict';
 const parser=typeof module!=='undefined'&&module.exports?require('./vendor/luaparse.js'):root.luaparse;
 function transform(source){
  let ast;try{ast=parser.parse(source,{ranges:true,comments:true,luaVersion:'5.1'});}catch(e){throw new Error('함수 선언 변환은 Lua 5.1 호환 구문만 지원합니다. '+e.message);}
  const input=source.startsWith('#!')?source.replace(/^[^\r\n]*/,s=>' '.repeat(s.length)):source;
  parser.parse(input,{wait:true,comments:false,luaVersion:'5.1'});
  const tokens=[];for(let t=parser.lex();t.type!==parser.tokenTypes.EOF;t=parser.lex())tokens.push(t);
  function nextToken(position){let low=0,high=tokens.length;while(low<high){const mid=(low+high)>>>1;if(tokens[mid].range[0]<position)low=mid+1;else high=mid;}return tokens[low];}
  const target=node=>node.type==='Identifier'?node.name:target(node.base)+'.'+node.identifier.name;
  const edits=[];
  function visit(node){if(!node||typeof node!=='object')return;if(Array.isArray(node)){node.forEach(visit);return;}
   if(node.type==='FunctionDeclaration'&&node.identifier){
    const open=nextToken(node.identifier.range[1]);if(!open||open.value!=='(')throw new Error('함수 인자 위치를 찾지 못했습니다.');
    const name=target(node.identifier),method=node.identifier.type==='MemberExpression'&&node.identifier.indexer===':';
    const comments=ast.comments.filter(c=>c.range[0]>=node.range[0]&&c.range[1]<=open.range[1]).map(c=>source.slice(...c.range)+'\n').join('');
    const text=comments+(node.isLocal?'local '+name+';':'')+name+'=function('+(method?'self'+(node.parameters.length?',':'')+' ':'');
    edits.push({start:node.range[0],end:open.range[1],text});
   }
   for(const value of Object.values(node))if(value&&typeof value==='object')visit(value);
  }
  visit(ast);edits.sort((a,b)=>a.start-b.start);const parts=[];let cursor=0;
  for(const edit of edits){parts.push(source.slice(cursor,edit.start),edit.text);cursor=edit.end;}parts.push(source.slice(cursor));
  const output=parts.join('');parser.parse(output,{luaVersion:'5.1'});return output;
 }
 root.LuaVoidDeclarations={transform};if(typeof module!=='undefined'&&module.exports)module.exports={transform};
})(typeof globalThis!=='undefined'?globalThis:this);

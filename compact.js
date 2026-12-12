(function(root){
 'use strict';
 const parser=typeof module!=='undefined'&&module.exports?require('./vendor/luaparse.js'):root.luaparse;
 function tokens(source){
  // The low-level lexer does not strip shebangs, unlike parser.parse/end.
  const input=source.startsWith('#!')?source.replace(/^[^\r\n]*/,s=>' '.repeat(s.length)):source;
  parser.parse(input,{wait:true,ranges:true,comments:false,luaVersion:'5.1'});
  const result=[];for(let t=parser.lex();t.type!==parser.tokenTypes.EOF;t=parser.lex())result.push({...t,raw:source.slice(t.range[0],t.range[1])});return result;
 }
 function transform(source){
  let ast;
  try{ast=parser.parse(source,{ranges:true,comments:true,luaVersion:'5.1'});}
  catch(e){throw new Error('토큰 압축은 Lua 5.1 호환 구문만 지원합니다. '+e.message);}
  const original=tokens(source),stream=[...original,...ast.comments.map(c=>({comment:true,range:c.range,raw:source.slice(...c.range)}))].sort((a,b)=>a.range[0]-b.range[0]);
  const merged=new Set(['..','--','==','~=','<=','>=','::','//','<<','>>','[[','[=']);
  const parts=[];let previous=null;
  if(source.startsWith('#!'))parts.push(source.match(/^[^\r\n]*/)[0]+'\n');
  for(const token of stream){
   if(token.comment){if(parts.length&&!parts[parts.length-1].endsWith('\n'))parts.push('\n');parts.push(token.raw+'\n');previous=null;continue;}
   if(previous){const a=previous.raw.slice(-1),b=token.raw[0];if((/[A-Za-z0-9_]/.test(a)&&/[A-Za-z0-9_]/.test(b))||(previous.type===parser.tokenTypes.NumericLiteral&&b==='.')||(a==='.'&&/[.0-9]/.test(b))||merged.has(a+b))parts.push(' ');}
   parts.push(token.raw);previous=token;
  }
  const output=parts.join('');
  parser.parse(output,{luaVersion:'5.1'});
  const after=tokens(output);
  if(after.length!==original.length||after.some((t,i)=>t.type!==original[i].type||t.raw!==original[i].raw))throw new Error('압축 중 토큰 경계가 바뀌어 출력을 중단했습니다.');
  return output;
 }
 root.LuaVoidCompact={transform};if(typeof module!=='undefined'&&module.exports)module.exports={transform};
})(typeof globalThis!=='undefined'?globalThis:this);

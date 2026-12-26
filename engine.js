(function(root){
 'use strict';
 const bytes=s=>new TextEncoder().encode(s);
 const notice='--- This script has been obfuscated with AntiLuaVoid.';
 const signature=`${notice}
--[[
                         𝓐𝓷𝓽𝓲 𝓔𝓷𝓱𝓪𝓷𝓬𝓮𝓶𝓮𝓷𝓽
                  ██████
                                    ██████████████████
                                ██████████████████████████
                              ██████████████████████████████
                            ██████████████████████████████████
                           ████████████████████████████████████
                          ██████████████████████████████████████
                          ██████████████████████████████████████
                          ██████████████████████████████████████
                          ██████       ████████████       ███████
                          ███████         ██████         ███████
                          ██████████      ███████     ██████████
                           ████████████████████████████████████
                            ██████████████████████████████████
                        ██████████████████████████████████████████
                     ████████████████████████████████████████████████
                   ██████████     ██████████████████████     ██████████
                 ███████         ████████████████████████         ███████
                ██████          ███████ ██████████ ███████          ██████
                █████         ███████   ███████████  ███████         █████
                █████        ██████    █████  █████    ██████         ████
                 █████████  █████      █████  █████      █████  ██████████
                   █████   █████       █████  █████       █████   █████
                           █████       █████  █████       █████
                            █████████   ████  ████   █████████
                              █████      ████████      █████
]]`;
 function transform(source, options={}){
  const transformed=transformBody(source,options);
  const body=options.compact?transformed.trimStart():transformed;
  const shebang=body.match(/^#![^\r\n]*/)?.[0];
  if(!shebang)return signature+'\n'+body;
  return shebang+'\n'+signature+'\n'+body.slice(shebang.length).replace(/^(?:\r\n|\n\r|\r|\n)/,'');
 }
 function transformBody(source, options){
  const start=source.match(/^#![^\r\n]*(?:\r\n|\n\r|\r|\n)/)?.[0]||'';
  const content=source.slice(start.length);
  if(content.startsWith(notice)){
   for(const previous of [signature,notice]){
    const prefix=content.includes('\r\n')?previous.replace(/\n/g,'\r\n')+'\r\n':previous+'\n';
    if(content.startsWith(prefix)){source=start+content.slice(prefix.length);break;}
   }
  }
  if(!source.trim()) throw new Error('Lua / Luau 코드를 입력하세요.');
  const progress=stage=>{if(typeof options.onProgress==='function')options.onProgress(stage);};
  progress('구문·VM 처리');
  if(options.minivm){const vm=typeof module!=='undefined'&&module.exports?require('./minivm.js'):root.LuaVoidMiniVM;source=vm.transform(source,options);}
  if(options.declarations){const declarations=typeof module!=='undefined'&&module.exports?require('./declarations.js'):root.LuaVoidDeclarations;source=declarations.transform(source);}
  progress('실행 흐름 처리');
  if(options.flow){const flow=typeof module!=='undefined'&&module.exports?require('./flow.js'):root.LuaVoidFlow;source=flow.transform(source);}
  progress('이름·상수·문자열 처리');
  if(options.rename||options.numbers||options.numberpool||options.pool||options.fields||options.globals||options.booleans||options.operators){const advanced=typeof module!=='undefined'&&module.exports?require('./advanced.js'):root.LuaVoidAdvanced;source=advanced.transform(source,options);}
  progress('소스 출력 처리');
  let i=0,buffer='',last='',outputLength=0;const parts=[];
  function emit(s){if(!s)return;buffer+=s;last=s.slice(-1);outputLength+=s.length;if(buffer.length>=8192){parts.push(buffer);buffer='';}}
  function trimSpaces(){while(last===' '||last==='\t'){if(!buffer)buffer=parts.pop()||'';buffer=buffer.slice(0,-1);outputLength--;last=buffer?buffer.slice(-1):parts.length?parts[parts.length-1].slice(-1):'';}}
  const longAt=p=>/^\[(=*)\[/.exec(source.slice(p));
  function longEnd(p,m){const end=source.indexOf(']'+m[1]+']',p+m[0].length);if(end<0)throw new Error('닫히지 않은 긴 문자열 또는 주석입니다.');return end+m[1].length+2;}
  while(i<source.length){
   if(i===0&&source.startsWith('#!')){let e=source.indexOf('\n');if(e<0)e=source.length;emit(source.slice(0,e));i=e;continue;}
   if(source.startsWith('--',i)){
    const m=longAt(i+2);let e=m?longEnd(i+2,m):source.indexOf('\n',i);if(e<0)e=source.length;
    const comment=source.slice(i,e);
    // Luau compiler directives must remain at the start of the file.
    emit(options.comments&&!/^--!/.test(comment)?(options.compact?(/[\r\n]/.test(comment)?'\n':' '):comment.replace(/[^\r\n]/g,' ')):comment);i=e;continue;
   }
   const c=source[i];
   if(options.compact&&/\s/.test(c)){
    const start=i;while(i<source.length&&/\s/.test(source[i]))i++;
    const gap=source.slice(start,i);
    // Keep statement line boundaries, including Luau's line-sensitive syntax.
    const separator=/[\r\n]/.test(gap)?'\n':' ';
    if(outputLength&&i<source.length){if(separator==='\n'){trimSpaces();if(last!=='\n')emit('\n');}else if(!/\s/.test(last))emit(' ');}
    continue;
   }
   if(c==='"'||c==="'"){
    const start=i;let hasEscape=false;let value=c;i++;let closed=false;
    while(i<source.length){const ch=source[i];if(ch===c){value+=ch;i++;closed=true;break;}
     if(ch==='\\'){hasEscape=true;value+=ch;i++;if(i<source.length){const escape=source[i++];value+=escape;if(escape==='z'){while(i<source.length&&/\s/.test(source[i]))value+=source[i++];}else if(escape==='\r'&&source[i]==='\n'){value+=source[i++];}}continue;}
     if(ch==='\n'||ch==='\r')throw new Error('문자열 안의 줄바꿈을 확인하세요.');
     const point=String.fromCodePoint(source.codePointAt(i));
     value+=options.strings?Array.from(bytes(point),b=>'\\'+String(b).padStart(3,'0')).join(''):point;i+=point.length;
    }
    if(!closed)throw new Error('닫히지 않은 문자열입니다.');emit(hasEscape?source.slice(start,i):value);continue;
   }
   // Backtick templates contain nested expressions: preserve the entire tail
   // conservatively so comment-looking text within templates is never modified.
   if(c==='`'){emit(source.slice(i));break;}
   const m=longAt(i);if(m){const e=longEnd(i,m);emit(source.slice(i,e));i=e;continue;}
   emit(c);i++;
  }
  let out=parts.concat(buffer).join('');
  progress('압축·결과 확인');
  if(options.tokens){const compact=typeof module!=='undefined'&&module.exports?require('./compact.js'):root.LuaVoidCompact;out=compact.transform(out);}
  return out;
 }
 root.LuaVoid={transform};if(typeof module!=='undefined')module.exports={transform};
})(typeof globalThis!=='undefined'?globalThis:this);

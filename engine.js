(function(root){
 'use strict';
 const bytes=s=>new TextEncoder().encode(s);
 function transform(source, options={}){
  if(!source.trim()) throw new Error('Lua / Luau 코드를 입력하세요.');
  if(options.minivm){const vm=typeof module!=='undefined'&&module.exports?require('./minivm.js'):root.LuaVoidMiniVM;source=vm.transform(source);}
  if(options.declarations){const declarations=typeof module!=='undefined'&&module.exports?require('./declarations.js'):root.LuaVoidDeclarations;source=declarations.transform(source);}
  if(options.flow){const flow=typeof module!=='undefined'&&module.exports?require('./flow.js'):root.LuaVoidFlow;source=flow.transform(source);}
  if(options.rename||options.numbers||options.numberpool||options.pool||options.fields||options.globals||options.booleans||options.operators){const advanced=typeof module!=='undefined'&&module.exports?require('./advanced.js'):root.LuaVoidAdvanced;source=advanced.transform(source,options);}
  let out='',i=0;
  const longAt=p=>/^\[(=*)\[/.exec(source.slice(p));
  function longEnd(p,m){const end=source.indexOf(']'+m[1]+']',p+m[0].length);if(end<0)throw new Error('닫히지 않은 긴 문자열 또는 주석입니다.');return end+m[1].length+2;}
  while(i<source.length){
   if(i===0&&source.startsWith('#!')){let e=source.indexOf('\n');if(e<0)e=source.length;out+=source.slice(0,e);i=e;continue;}
   if(source.startsWith('--',i)){
    const m=longAt(i+2);let e=m?longEnd(i+2,m):source.indexOf('\n',i);if(e<0)e=source.length;
    const comment=source.slice(i,e);
    // Luau compiler directives must remain at the start of the file.
    out+=options.comments&&!/^--!/.test(comment)?(options.compact?(/[\r\n]/.test(comment)?'\n':' '):comment.replace(/[^\r\n]/g,' ')):comment;i=e;continue;
   }
   const c=source[i];
   if(options.compact&&/\s/.test(c)){
    const start=i;while(i<source.length&&/\s/.test(source[i]))i++;
    const gap=source.slice(start,i);
    // Keep statement line boundaries, including Luau's line-sensitive syntax.
    const separator=/[\r\n]/.test(gap)?'\n':' ';
    if(out&&i<source.length){if(separator==='\n'){out=out.replace(/[ \t]+$/,'');if(!out.endsWith('\n'))out+='\n';}else if(!/[\s]$/.test(out))out+=' ';}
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
    if(!closed)throw new Error('닫히지 않은 문자열입니다.');out+=hasEscape?source.slice(start,i):value;continue;
   }
   // Backtick templates contain nested expressions: preserve the entire tail
   // conservatively so comment-looking text within templates is never modified.
   if(c==='`'){out+=source.slice(i);break;}
   const m=longAt(i);if(m){const e=longEnd(i,m);out+=source.slice(i,e);i=e;continue;}
   out+=c;i++;
  }
  if(options.tokens){const compact=typeof module!=='undefined'&&module.exports?require('./compact.js'):root.LuaVoidCompact;out=compact.transform(out);}
  return out;
 }
 root.LuaVoid={transform};if(typeof module!=='undefined')module.exports={transform};
})(typeof globalThis!=='undefined'?globalThis:this);

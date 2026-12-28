'use strict';
importScripts(...['vendor/luaparse.js','minivm.js','declarations.js','advanced.js','flow.js','compact.js','engine.js'].map(path=>path+'?v=0.10.0'));
self.onmessage=({data})=>{
 try{
  if(typeof data.source!=='string'||new TextEncoder().encode(data.source).length>5*1024*1024)throw new Error('5 MB 이하의 코드를 입력하세요.');
  let vmStats,vmInstructions,vmEntry;
  const output=LuaVoid.transform(data.source,{
   ...data.options,
   onVmEntry:entry=>{vmEntry=entry;},
   onVmInstructions:count=>{vmInstructions=count;},
   onVmStats:stats=>{vmStats=stats;},
   onProgress:stage=>self.postMessage({type:'progress',stage})
  });
  if(new TextEncoder().encode(output).length>64*1024*1024)throw new Error('결과가 64 MB를 초과했습니다. 긴 코드 프리셋을 사용하거나 옵션을 줄여 주세요.');
  self.postMessage({type:'result',output,vmStats,vmInstructions,vmEntry});
 }catch(e){self.postMessage({type:'error',message:e instanceof RangeError?'코드의 중첩이나 크기가 엔진 한계를 넘었습니다. 긴 코드 프리셋으로 다시 시도해 주세요.':e.message});}
};

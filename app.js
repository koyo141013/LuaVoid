'use strict';
const $=id=>document.getElementById(id), size=s=>new TextEncoder().encode(s).length.toLocaleString()+' bytes';
const status=(s)=>{$('status').textContent=s;};
const basicOptions=['comments','strings','compact'];
const advancedOptions=['rename','numbers','pool','flow','fields','chunks','tokens','globals','numberpool','packed','declarations','permute','sparse','booleans','operators','minivm'];
const presets={basic:[],strong:advancedOptions.filter(id=>id!=='globals'),maximum:advancedOptions};
function applyPreset(name){if(!presets[name])return;for(const id of basicOptions)$(id).checked=true;for(const id of advancedOptions)$(id).checked=presets[name].includes(id);$('preset').value=name;invalidate();}
function invalidate(){ $('output').value='';$('outputSize').textContent='0 bytes';$('copy').disabled=$('download').disabled=true; }
$('source').addEventListener('input',()=>{invalidate();$('inputSize').textContent=size($('source').value);});
for(const id of [...basicOptions,...advancedOptions])$(id).addEventListener('change',()=>{invalidate();$('preset').value='custom';});
$('preset').addEventListener('change',()=>{applyPreset($('preset').value);status('설정을 적용했습니다. 대상 환경에서 실행 결과를 확인하세요.');});
$('sample').onclick=()=>{$('source').value='-- Welcome to LuaVoid\nlocal function calculate(value)\n  local total = 0\n  repeat\n    total = total + value\n    value = value - 1\n  until value <= 0\n  return total\nend\nlocal config = { message = "Hello, LuaVoid! This string is split into several encoded chunks.", score = calculate(5) }\nprint(config.message)\nconfig.score = config.score + 8\nprint(config.score)\n';$('source').dispatchEvent(new Event('input'));status('예제를 불러왔습니다.');};
$('file').onchange=async e=>{const file=e.target.files[0];if(!file)return;if(file.size>1024*1024){status('1 MB 이하의 파일을 선택하세요.');e.target.value='';return;}try{$('source').value=await file.text();$('source').dispatchEvent(new Event('input'));status(file.name+' 불러오기 완료');}catch{status('파일을 읽지 못했습니다.');}e.target.value='';};
$('run').onclick=()=>{invalidate();try{const inputBytes=new TextEncoder().encode($('source').value).length;if(inputBytes>1024*1024)throw new Error('1 MB 이하의 코드를 입력하세요.');const options=Object.fromEntries([...basicOptions,...advancedOptions].map(id=>[id,$(id).checked]));$('output').value=LuaVoid.transform($('source').value,options);$('outputSize').textContent=size($('output').value);$('copy').disabled=$('download').disabled=false;const ratio=(new TextEncoder().encode($('output').value).length/inputBytes).toFixed(2);status('변환 완료 · 결과 크기 '+ratio+'배 · 대상 Lua / Luau 환경에서 실행 결과를 확인하세요.');}catch(e){status(e.message);}};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('output').value);status('결과를 복사했습니다.');}catch{$('output').focus();$('output').select();status('자동 복사를 사용할 수 없습니다. 선택된 결과를 Ctrl+C로 복사하세요.');}};
$('download').onclick=()=>{const url=URL.createObjectURL(new Blob([$('output').value],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='luavoid-output.lua';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status('다운로드를 시작했습니다.');};
applyPreset('strong');



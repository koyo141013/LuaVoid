'use strict';
const $=id=>document.getElementById(id), byteCount=s=>new TextEncoder().encode(s).length, size=s=>byteCount(s).toLocaleString()+' bytes';
const status=s=>{$('status').textContent=s;};
const basicOptions=['comments','strings','compact'];
const advancedOptions=['rename','numbers','pool','flow','fields','chunks','tokens','globals','numberpool','packed','declarations','permute','sparse','booleans','operators','minivm','decoys'];
const presets={basic:[],strong:advancedOptions.filter(id=>id!=='globals'),maximum:advancedOptions,long:['rename','numbers','pool','chunks','packed','permute','sparse']};
let activeWorker=null,fullOutput='',timer=null,accessPending=false;
function stopJob(){if(activeWorker)activeWorker.terminate();activeWorker=null;if(timer)clearInterval(timer);timer=null;$('run').disabled=false;$('cancel').disabled=true;}
function invalidate(){stopJob();fullOutput='';$('output').value='';$('outputSize').textContent='0 bytes';$('previewNote').textContent='';$('copy').disabled=$('download').disabled=true;}
function applyPreset(name){if(!presets[name])return;invalidate();for(const id of basicOptions)$(id).checked=true;for(const id of advancedOptions)$(id).checked=presets[name].includes(id);$('preset').value=name;}
$('source').addEventListener('input',()=>{invalidate();$('inputSize').textContent=size($('source').value);});
for(const id of [...basicOptions,...advancedOptions])$(id).addEventListener('change',()=>{invalidate();$('preset').value='custom';});
$('preset').addEventListener('change',()=>{applyPreset($('preset').value);status('설정 적용 완료. 긴 코드 프리셋은 VM·흐름 분기화·토큰 압축 등을 끄고 처리 부담을 줄입니다.');});
$('sample').onclick=()=>{
 $('source').value=`-- Rescue route: 0 = wall, positive values = cost to enter
local terrain = {
    {1, 1, 8, 1, 1, 1},
    {1, 0, 1, 0, 6, 1},
    {1, 1, 1, 2, 1, 1},
    {4, 0, 0, 0, 1, 0},
    {1, 1, 1, 9, 1, 1}
}

local function cheapestOpen(frontier, costs)
    local best = 1
    for i = 2, #frontier do
        if costs[frontier[i]] < costs[frontier[best]] then
            best = i
        end
    end
    return table.remove(frontier, best)
end

local function traceRoute(parent, cell)
    local route = {}
    while cell do
        table.insert(route, 1, cell)
        cell = parent[cell]
    end
    return table.concat(route, " -> ")
end

local function rescue(grid, start, goal)
    local height, width = #grid, #grid[1]
    local costs, parent, frontier = { [start] = 0 }, {}, { start }
    local steps = { {0, 1}, {1, 0}, {0, -1}, {-1, 0} }
    local directions = #steps
    while #frontier > 0 do
        local cell = cheapestOpen(frontier, costs)
        if cell == goal then
            return costs[cell], traceRoute(parent, cell)
        end
        local row = math.floor((cell - 1) / width) + 1
        local col = (cell - 1) % width + 1
        for i = 1, directions do
            local r, c = row + steps[i][1], col + steps[i][2]
            if r >= 1 and r <= height and c >= 1 and c <= width then
                local weight = grid[r][c]
                local neighbor = (r - 1) * width + c
                local candidate = costs[cell] + weight
                if weight > 0 and (not costs[neighbor] or candidate < costs[neighbor]) then
                    if not costs[neighbor] then
                        frontier[#frontier + 1] = neighbor
                    end
                    costs[neighbor], parent[neighbor] = candidate, cell
                end
            end
        end
    end
    return nil, "No route"
end

local cost, route = rescue(terrain, 1, 30)
print("Energy:", cost)
print("Route:", route)
`;
 $('source').dispatchEvent(new Event('input'));
 status('구조 경로 예제 · 벽을 피해 1번에서 30번 칸까지 최소 에너지로 이동합니다.');
};
$('file').onchange=async e=>{const file=e.target.files[0];if(!file)return;const input=e.target;input.value='';if(file.size>5*1024*1024){status('5 MB 이하의 파일을 선택하세요.');return;}try{$('source').value=await file.text();$('source').dispatchEvent(new Event('input'));status(file.name+' 불러오기 완료'+(file.size>256*1024?' · 긴 코드 프리셋을 권장합니다.':''));}catch{status('파일을 읽지 못했습니다.');}};
$('cancel').onclick=()=>{if(activeWorker){stopJob();status('작업을 취소했습니다. 입력 코드는 유지됩니다.');}};
$('run').onclick=async()=>{
 if(typeof window!=='undefined'&&window.AntiLuaVoidAccess){if(accessPending||activeWorker)return;accessPending=true;$('run').disabled=true;let allowed;try{allowed=await window.AntiLuaVoidAccess.assert();}finally{accessPending=false;$('run').disabled=false;}if(!allowed)return;}
 invalidate();const source=$('source').value,inputBytes=byteCount(source);
 if(!source.trim()){status('Lua / Luau 코드를 입력하세요.');return;}
 if(inputBytes>5*1024*1024){status('5 MB 이하의 코드를 입력하세요.');return;}
 const options=Object.fromEntries([...basicOptions,...advancedOptions].map(id=>[id,$(id).checked]));
 const started=Date.now();let stage='작업 시작';
 const update=()=>status(stage+' · '+((Date.now()-started)/1000).toFixed(1)+'초 · 취소 가능');
 let worker;try{worker=new Worker('worker.js?v=0.10.0');}catch{status('백그라운드 작업을 시작하지 못했습니다. 공개 GitHub Pages 사이트에서 다시 열어 주세요.');return;}
 activeWorker=worker;$('run').disabled=true;$('cancel').disabled=false;update();timer=setInterval(update,500);
 worker.onmessage=({data})=>{
  if(activeWorker!==worker)return;
  if(data.type==='progress'){stage=data.stage;update();return;}
  if(data.type==='error'){stopJob();status(data.message);return;}
  if(data.type==='result'){
   fullOutput=data.output;stopJob();const limit=200000;$('output').value=fullOutput.slice(0,limit);$('outputSize').textContent=size(fullOutput);
   $('previewNote').textContent=fullOutput.length>limit?'미리보기는 앞 200,000자입니다. 복사·다운로드에는 전체 결과가 포함됩니다.':'';
   $('copy').disabled=$('download').disabled=false;
   const coverage=data.vmStats?.total?' · VM 함수 '+data.vmStats.applied+'/'+data.vmStats.total:'';
   const entry=data.vmEntry?.total?' · VM 최상위 문장 '+data.vmEntry.applied+'/'+data.vmEntry.total:'';
   const instructions=data.vmInstructions?' · 명령 '+data.vmInstructions.toLocaleString()+'개':'';
   status('변환 완료'+coverage+entry+instructions+' · '+((Date.now()-started)/1000).toFixed(1)+'초 · 결과 크기 '+(byteCount(fullOutput)/inputBytes).toFixed(2)+'배');
  }
 };
 worker.onerror=()=>{if(activeWorker!==worker)return;stopJob();status('백그라운드 처리에 실패했습니다. 긴 코드 프리셋을 선택하거나 공개 사이트를 새로고침해 주세요.');};
 try{worker.postMessage({source,options});}catch{stopJob();status('작업 전송에 실패했습니다. 다시 시도해 주세요.');}
};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(fullOutput);status('전체 결과를 복사했습니다.');}catch{status('클립보드 복사에 실패했습니다. 다운로드로 전체 결과를 저장하세요.');}};
$('download').onclick=()=>{const url=URL.createObjectURL(new Blob([fullOutput],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='AntiLuaVoid-output.lua';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status('전체 결과 다운로드를 시작했습니다.');};
applyPreset('strong');

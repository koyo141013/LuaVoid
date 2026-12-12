local title = "Welcome to LuaVoid"
local score = 42
local function addBonus(amount) score=score+amount;score=score*2;return title,score end
return addBonus(8)

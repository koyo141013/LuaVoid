-- Arena finals: drop the lowest round and rank the remaining score
local function scoreRounds(player, ...)
    local rounds = { ... }
    local total, lowest = 0, rounds[1]
    for i = 1, #rounds do
        local points = rounds[i]
        total = total + points
        if points < lowest then
            lowest = points
        end
    end
    return player, total - lowest
end

local function medal(points)
    if points >= 270 then
        return "Gold"
    elseif points >= 240 then
        return "Silver"
    end
    return "Bronze"
end

local player, score = scoreRounds("Nova", 96, 72, 91, 88)
print("Finalist:", player, "Score:", score, "Medal:", medal(score))

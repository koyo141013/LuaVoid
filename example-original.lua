-- Quest reward calculator
local function rewardFor(quest)
    local total = 0
    for stage = 1, 4 do
        total = total + quest.base
    end
    local reward = { coins = total + quest.bonus, rank = quest.rank }
    return reward.coins, reward.rank
end

local coins, rank = rewardFor({ base = 15, bonus = 10, rank = "Silver" })
print("Quest reward:", coins, rank)

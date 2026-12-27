-- Sell spare inventory items and keep equipped gear
local coins = 50
local bag = {
    { name = "Moonstone", count = 3, price = 12 },
    { name = "Iron Sword", count = 1, price = 80, equipped = true },
    { name = "Herb", count = 5, price = 4 }
}

local function sellSpares(items)
    local sold, earned = 0, 0
    for i = #items, 1, -1 do
        local item = items[i]
        if not item.equipped then
            sold = sold + item.count
            earned = earned + item.count * item.price
            table.remove(items, i)
        end
    end
    coins = coins + earned
    return sold, earned
end

local sold, earned = sellSpares(bag)
print("Sold:", sold, "Earned:", earned, "Balance:", coins)
print("Kept:", bag[1].name)

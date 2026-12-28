-- Rescue route: 0 = wall, positive values = cost to enter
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

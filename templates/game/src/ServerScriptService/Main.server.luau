--!strict
-- Builds the arena, spawns coins, keeps score and runs the rounds. What players see on screen is in Hud.client.luau.
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))

local PAD_COLORS = { Color3.fromHex("#2D9CDB"), Color3.fromHex("#2563EB"), Color3.fromHex("#6D3BEB"), Color3.fromHex("#DB2777"), Color3.fromHex("#EA580C") }

-- Every client reads the round from this one's attributes.
local round = Instance.new("Configuration")
round.Name = "Round"
round:SetAttribute("Playing", false)
round:SetAttribute("EndsAt", 0)
round:SetAttribute("Winner", "")
round.Parent = ReplicatedStorage

local arena = Instance.new("Folder")
arena.Name = "Arena"
arena.Parent = workspace

local function coinsOf(player: Player): IntValue?
	local stats = player:FindFirstChild("leaderstats")
	return stats and stats:FindFirstChild("Coins") :: IntValue?
end

local function addCoin(position: Vector3, value: number)
	local coin = Instance.new("Part")
	coin.Name = "Coin"
	coin.Shape = Enum.PartType.Cylinder
	coin.Size = Vector3.new(0.5, 3, 3)
	coin.Position = position
	coin.Anchored = true
	coin.CanCollide = false
	coin.Material = Enum.Material.Neon
	coin.Color = if value > 1 then Color3.fromHex("#FF5D8F") else Color3.fromHex("#FFC531")
	coin:SetAttribute("Value", value)
	coin.Parent = arena
	CollectionService:AddTag(coin, "Coin")

	coin.Touched:Connect(function(hit)
		local player = Players:GetPlayerFromCharacter(hit.Parent :: Model)
		local coins = player and coinsOf(player)
		if not coins or not coin.CanTouch or not round:GetAttribute("Playing") then
			return
		end
		coin.CanTouch = false
		coin.Transparency = 1
		coins.Value += value
		task.delay(Config.COIN_RESPAWN_SECONDS, function()
			coin.CanTouch = true
			coin.Transparency = 0
		end)
	end)
end

local function build()
	-- A ring of pads that climbs around the spawn, each one a jump from the last.
	for index = 1, Config.PADS do
		local angle = (index - 1) / Config.PADS * math.pi * 2
		local pad = Instance.new("Part")
		pad.Name = `Pad{index}`
		pad.Anchored = true
		pad.Size = Vector3.new(10, 1.2, 10)
		pad.CFrame = CFrame.new(math.cos(angle) * 34, 1 + index * 3, math.sin(angle) * 34) * CFrame.Angles(0, -angle, 0)
		pad.Color = PAD_COLORS[(index - 1) % #PAD_COLORS + 1]
		pad.Material = Enum.Material.SmoothPlastic
		pad.Parent = arena
		addCoin(pad.Position + Vector3.new(0, 3.2, 0), if index == Config.PADS then 5 else 2)
	end
	for index = 1, Config.COINS_ON_GROUND do
		local angle = index / Config.COINS_ON_GROUND * math.pi * 2
		addCoin(Vector3.new(math.cos(angle) * 20, 3, math.sin(angle) * 20), 1)
	end
end

local function welcome(player: Player)
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"
	local coins = Instance.new("IntValue")
	coins.Name = "Coins"
	coins.Parent = stats
	stats.Parent = player
end

local function leader(): string
	local best, name = 0, ""
	for _, player in Players:GetPlayers() do
		local coins = coinsOf(player)
		if coins and coins.Value > best then
			best, name = coins.Value, player.DisplayName
		end
	end
	return name
end

build()
Players.PlayerAdded:Connect(welcome)
for _, player in Players:GetPlayers() do
	welcome(player)
end

while true do
	for _, player in Players:GetPlayers() do
		local coins = coinsOf(player)
		if coins then
			coins.Value = 0
		end
	end
	round:SetAttribute("EndsAt", workspace:GetServerTimeNow() + Config.ROUND_SECONDS)
	round:SetAttribute("Playing", true)
	task.wait(Config.ROUND_SECONDS)

	round:SetAttribute("Winner", leader())
	round:SetAttribute("EndsAt", workspace:GetServerTimeNow() + Config.BREAK_SECONDS)
	round:SetAttribute("Playing", false)
	task.wait(Config.BREAK_SECONDS)
end

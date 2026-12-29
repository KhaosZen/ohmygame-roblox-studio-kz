--!strict
-- The timer and coin count at the top of the screen, the winner between rounds, and the turning coins.
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

local player = Players.LocalPlayer
local round = ReplicatedStorage:WaitForChild("Round")
local coins = player:WaitForChild("leaderstats"):WaitForChild("Coins") :: IntValue

local gui = Instance.new("ScreenGui")
gui.Name = "Hud"
gui.ResetOnSpawn = false
gui.Parent = player:WaitForChild("PlayerGui")

local function pill(size: UDim2, position: UDim2): TextLabel
	local label = Instance.new("TextLabel")
	label.AnchorPoint = Vector2.new(0.5, 0)
	label.Position = position
	label.Size = size
	label.BackgroundColor3 = Color3.fromHex("#10172A")
	label.BackgroundTransparency = 0.2
	label.TextColor3 = Color3.new(1, 1, 1)
	label.FontFace = Font.fromEnum(Enum.Font.BuilderSansBold)
	label.TextSize = 26
	label.RichText = true
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(1, 0)
	corner.Parent = label
	label.Parent = gui
	return label
end

local score = pill(UDim2.fromOffset(240, 52), UDim2.new(0.5, 0, 0, 14))
local banner = pill(UDim2.fromOffset(420, 64), UDim2.new(0.5, 0, 0, 84))
banner.TextSize = 24
banner.Visible = false

local pop = Instance.new("UIScale")
pop.Parent = score

local function left(): number
	return math.max(0, math.ceil((round:GetAttribute("EndsAt") :: number) - workspace:GetServerTimeNow()))
end

local function draw()
	local playing = round:GetAttribute("Playing")
	score.Text = `<font color="#FFC531">●</font> {coins.Value}    <font color="#9FB4D9">{left() // 60}:{string.format("%02d", left() % 60)}</font>`
	banner.Visible = not playing
	local winner = round:GetAttribute("Winner") :: string
	banner.Text = if winner ~= "" then `{winner} wins! Next round in {left()}` else `Next round in {left()}`
end

coins.Changed:Connect(function()
	pop.Scale = 1.18
	TweenService:Create(pop, TweenInfo.new(0.25, Enum.EasingStyle.Back), { Scale = 1 }):Play()
end)

RunService.PreRender:Connect(function(step)
	draw()
	for _, coin in CollectionService:GetTagged("Coin") do
		coin.CFrame *= CFrame.Angles(0, step * 2.4, 0)
	end
end)

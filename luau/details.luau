-- One instance: the properties people look for, its attributes, tags and size. With data.select, Studio selects it too.
local instance = locate(data.path)
if not instance then
	return { problem = `{data.path} isn't there any more.` }
end
if data.select then
	pcall(function()
		game:GetService("Selection"):Set({ instance })
	end)
end

local WANTED = {
	"Position", "Size", "Orientation", "Color", "Material", "Transparency", "Reflectance", "Anchored", "CanCollide", "CanTouch", "Shape",
	"MeshId", "TextureID", "PrimaryPart", "Neutral", "TeamColor", "Value", "Text", "TextColor3", "TextSize", "Image", "BackgroundColor3",
	"BackgroundTransparency", "AnchorPoint", "Visible", "ZIndex", "ResetOnSpawn", "IgnoreGuiInset", "Enabled", "Brightness", "Range",
	"Shadows", "SoundId", "Volume", "Looped", "Playing", "PlaybackSpeed", "TimeLength", "WalkSpeed", "JumpPower", "Health", "MaxHealth",
	"Rate", "Lifetime", "Speed", "Texture", "Face", "ActionText", "ObjectText", "HoldDuration", "KeyboardKeyCode", "MaxActivationDistance",
	"RunContext", "ClockTime", "Ambient", "OutdoorAmbient", "ExposureCompensation", "GlobalShadows", "Density", "Offset", "Haze", "Gravity",
	"StreamingEnabled", "MaxPlayers", "RespawnTime", "CharacterAutoLoads", "FieldOfView", "AnimationId", "Adornee", "Part0", "Part1",
	"Attachment0", "Attachment1", "ColorMap", "NormalMap", "Intensity", "Threshold",
}
-- What nobody sets, or what a class shares only by name.
local SKIP = { Terrain = { "Position", "Size", "Orientation", "Color", "Transparency", "Shape", "Anchored", "CanCollide", "CanTouch", "Reflectance", "Material" } }

local properties = {}
for _, name in WANTED do
	if not (SKIP[instance.ClassName] and table.find(SKIP[instance.ClassName], name)) then
		local ok, value = pcall(function()
			return (instance :: any)[name]
		end)
		-- A child can answer to a property's name.
		if ok and value ~= nil and not (typeof(value) == "Instance" and value.Parent == instance and value.Name == name) and typeof(value) ~= "RBXScriptSignal" and type(value) ~= "function" then
			local text, kind = describe(value)
			if text ~= "" then
				table.insert(properties, { name, text, kind })
			end
		end
	end
end

local attributes = {}
for name, value in instance:GetAttributes() do
	local text, kind = describe(value)
	table.insert(attributes, { clip(name, 100), text, kind })
end
table.sort(attributes, function(a, b)
	return a[1] < b[1]
end)

local result = {
	path = address(instance),
	name = clip(instance.Name, 200),
	class = instance.ClassName,
	kind = scriptKind(instance),
	children = #instance:GetChildren(),
	descendants = #instance:GetDescendants(),
	properties = properties,
	attributes = attributes,
	tags = instance:GetTags(),
}
if instance:IsA("Model") and instance ~= workspace then
	local frame, size = instance:GetBoundingBox()
	result.box = { numbers(size.X, size.Y, size.Z), numbers(frame.X, frame.Y, frame.Z) }
end
if result.kind then
	local ok, source = pcall(function()
		return game:GetService("ScriptEditorService"):GetEditorSource(instance)
	end)
	if ok then
		local _, breaks = string.gsub(source, "\n", "")
		result.lineCount = if source == "" then 0 else breaks + (if string.sub(source, -1) == "\n" then 0 else 1)
		result.source = clip(source, 6000)
	end
end
return result

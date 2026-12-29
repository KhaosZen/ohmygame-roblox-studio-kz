-- Put before every snippet. An instance's address is its path from `game`, such as "Workspace.Door[2].Handle":
-- [2] is the second child of that name, and the first one goes without a number.
local SERVICES = {
	"Workspace", "Players", "Lighting", "MaterialService", "ReplicatedFirst", "ReplicatedStorage", "ServerScriptService",
	"ServerStorage", "StarterGui", "StarterPack", "StarterPlayer", "Teams", "SoundService", "TextChatService",
}

-- Text cut to at most `length` bytes, between characters, and safe to put in JSON.
local function clip(text: string, length: number): string
	if #text > length then
		local stop = length
		while stop > 0 and bit32.band(string.byte(text, stop + 1), 0xC0) == 0x80 do
			stop -= 1
		end
		text = string.sub(text, 1, stop) .. "…"
	end
	return if utf8.len(text) then text else (string.gsub(text, "[\128-\255]", "?"))
end

local function find(parent: Instance, path: string): Instance?
	if path == "" then
		return parent
	end
	local seen = {}
	for _, child in parent:GetChildren() do
		local name = child.Name
		if name ~= "" and string.sub(path, 1, #name) == name then
			seen[name] = (seen[name] or 0) + 1
			local rest = string.sub(path, #name + 1)
			local ordinal = string.match(rest, "^%[(%d+)%]")
			if ordinal then
				rest = string.sub(rest, #ordinal + 3)
			end
			if (not ordinal or tonumber(ordinal) == seen[name]) and (rest == "" or string.sub(rest, 1, 1) == ".") then
				local found = find(child, string.sub(rest, 2))
				if found then
					return found
				end
			end
		end
	end
	return nil
end

local function locate(path: string): Instance?
	path = string.gsub(path, "^game%.?", "")
	path = string.gsub(path, "^workspace%f[%W]", "Workspace")
	local found = find(game, path)
	if found then
		return found
	end
	-- A service whose name isn't its class ("Run Service").
	local first, rest = string.match(path, "^([%w_]+)%.?(.*)$")
	local ok, service = pcall(game.FindService, game, first or "")
	return if ok and service then find(service, rest) else nil
end

local function address(instance: Instance): string
	local parts = {}
	local at: Instance? = instance
	while at and at ~= game do
		local ordinal = 0
		if at.Parent then
			for _, child in at.Parent:GetChildren() do
				if child.Name == at.Name then
					ordinal += 1
					if child == at then
						break
					end
				end
			end
		end
		table.insert(parts, 1, if ordinal > 1 then `{at.Name}[{ordinal}]` else at.Name)
		at = at.Parent
	end
	return clip(table.concat(parts, "."), 400)
end

-- What a script is, whichever way it's made: "server", "client", "module" or "plugin".
local function scriptKind(instance: Instance): string?
	if instance:IsA("ModuleScript") then
		return "module"
	elseif instance:IsA("LocalScript") then
		return "client"
	elseif instance:IsA("Script") then
		if instance.RunContext == Enum.RunContext.Client then
			return "client"
		end
		return if instance.RunContext == Enum.RunContext.Plugin then "plugin" else "server"
	end
	return nil
end

local function short(number: number): string
	if number ~= number or math.abs(number) == math.huge then
		return tostring(number)
	end
	local text = string.format("%.3f", number)
	text = string.gsub(text, "%.?0+$", "")
	return if text == "-0" or text == "" then "0" else text
end

local function numbers(...: number): string
	local parts = { ... }
	for index, number in parts do
		parts[index] = short(number)
	end
	return table.concat(parts, ", ")
end

-- A value as a person writes it, and what kind it is.
local function describe(value: any): (string, string)
	local kind = typeof(value)
	if kind == "string" then
		return clip(value, 300), kind
	elseif kind == "number" then
		return short(value), kind
	elseif kind == "Vector3" then
		return numbers(value.X, value.Y, value.Z), kind
	elseif kind == "Vector2" then
		return numbers(value.X, value.Y), kind
	elseif kind == "CFrame" then
		local x, y, z = value:ToOrientation()
		return `{numbers(value.X, value.Y, value.Z)} ∠ {numbers(math.deg(x), math.deg(y), math.deg(z))}`, kind
	elseif kind == "Color3" then
		return "#" .. string.upper(value:ToHex()), kind
	elseif kind == "BrickColor" then
		return value.Name, kind
	elseif kind == "UDim2" then
		return `\{{short(value.X.Scale)}, {short(value.X.Offset)}}, \{{short(value.Y.Scale)}, {short(value.Y.Offset)}}`, kind
	elseif kind == "EnumItem" then
		return value.Name, kind
	elseif kind == "Instance" then
		return address(value), kind
	end
	return clip(tostring(value), 300), kind
end

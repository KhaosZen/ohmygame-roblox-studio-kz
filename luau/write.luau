-- Puts data.items ({ path, kind, class, source }) into the place, making the folders and scripts that aren't there.
local STARTERS = { "StarterPlayer", "StarterGui", "StarterPack", "ReplicatedFirst" }

local function make(item)
	if item.kind == "module" then
		return Instance.new("ModuleScript")
	elseif item.kind == "client" and (item.class == "LocalScript" or table.find(STARTERS, item.path[1])) then
		-- A Script with RunContext Client would run twice where scripts are copied to each player.
		return Instance.new("LocalScript")
	end
	local made = Instance.new("Script")
	if item.kind == "client" then
		made.RunContext = Enum.RunContext.Client
	elseif item.kind == "plugin" then
		made.RunContext = Enum.RunContext.Plugin
	end
	return made
end

local function container(path): Instance
	local ok, at = pcall(game.GetService, game, path[1])
	if not ok or not at then
		error(`There's no service called {path[1]}.`, 0)
	end
	for index = 2, #path - 1 do
		local pick
		for _, child in at:GetChildren() do
			if child.Name == path[index] and (not pick or child:FindFirstChild(path[index + 1])) then
				pick = child
			end
		end
		if not pick then
			pick = Instance.new("Folder")
			pick.Name = path[index]
			pick.Parent = at
		end
		at = pick
	end
	return at
end

local function put(item)
	local parent = container(item.path)
	local name = item.path[#item.path]
	local present, folder
	for _, child in parent:GetChildren() do
		if child.Name == name then
			if scriptKind(child) and not present then
				present = child
			elseif child.ClassName == "Folder" and not folder then
				folder = child
			end
		end
	end
	local created = present == nil
	if present and scriptKind(present) == item.kind then
		local ok = pcall(function()
			Editor:UpdateSourceAsync(present, function()
				return item.source
			end)
		end)
		if not ok or sourceOf(present) ~= item.source then
			(present :: any).Source = item.source
		end
	else
		local made: any = make(item)
		made.Name = name
		made.Source = item.source
		-- What the script (or a folder that is now a script) held moves along.
		local old = present or (if item.init then folder else nil)
		if old then
			for key, value in old:GetAttributes() do
				made:SetAttribute(key, value)
			end
			for _, tag in old:GetTags() do
				made:AddTag(tag)
			end
			for _, child in old:GetChildren() do
				child.Parent = made
			end
			old.Parent = nil
		end
		made.Parent = parent
		present = made
	end
	local _, syntax = loadstring(item.source, "=script")
	return { ok = true, created = created, hash = hash(sourceOf(present)), syntax = syntax and clip(syntax, 500) }
end

local results = {}
for index, item in data.items do
	local ok, result = pcall(put, item)
	table.insert(results, if ok then result else { ok = false, problem = clip(tostring(result), 500) })
	if index % 50 == 0 then
		task.wait()
	end
end
return { results = results }

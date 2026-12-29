-- The Explorer as indented text: data.path, data.depth, data.limit; with data.class or data.name, a flat list instead.
local lines, shown, left = {}, 0, 0

local function note(instance: Instance): string
	if instance:IsA("BasePart") and not instance:IsA("Terrain") then
		return ` {numbers(instance.Size.X, instance.Size.Y, instance.Size.Z)} at {numbers(instance.Position.X, instance.Position.Y, instance.Position.Z)}`
	elseif instance:IsA("ValueBase") then
		return ` = {(describe((instance :: any).Value))}`
	elseif instance:IsA("TextLabel") or instance:IsA("TextButton") or instance:IsA("TextBox") then
		return ` "{clip(instance.Text, 40)}"`
	elseif instance:IsA("Script") and instance.RunContext ~= Enum.RunContext.Legacy then
		return ` RunContext {instance.RunContext.Name}`
	end
	return ""
end

local function add(line: string): boolean
	if shown >= data.limit then
		left += 1
		return false
	end
	shown += 1
	table.insert(lines, line)
	return true
end

local root = if data.path then locate(data.path) else game
if not root then
	return { problem = `There's no {data.path} in this place.` }
end

if data.class or data.name then
	local wanted = data.name and string.lower(data.name)
	for _, each in root:GetDescendants() do
		if (not data.class or each.ClassName == data.class or each:IsA(data.class)) and (not wanted or string.find(string.lower(each.Name), wanted, 1, true)) then
			if shown < data.limit then
				add(`{address(each)}  {each.ClassName}{note(each)}`)
			else
				left += 1
			end
		end
	end
	return { lines = lines, left = left }
end

local function children(parent: Instance): { Instance }
	if parent ~= game then
		return parent:GetChildren()
	end
	local services = {}
	for _, name in SERVICES do
		local service = game:FindService(name)
		if service then
			table.insert(services, service)
		end
	end
	return services
end

local function walk(parent: Instance, depth: number)
	local list = children(parent)
	local index = 1
	while index <= #list do
		local each = list[index]
		local inside = #each:GetChildren()
		-- A run of the same simple thing is one line.
		local run = 1
		if inside == 0 then
			while list[index + run] and list[index + run].Name == each.Name and list[index + run].ClassName == each.ClassName and #list[index + run]:GetChildren() == 0 do
				run += 1
			end
		end
		local name = if each.Name == each.ClassName and parent == game then each.Name else `{each.Name}  {each.ClassName}`
		local line = string.rep("  ", depth) .. name
		if run > 3 then
			add(`{line} ×{run}`)
			index += run
		else
			if add(line .. note(each) .. (if inside > 0 then ` ({inside})` else "")) and inside > 0 and depth + 1 < data.depth then
				walk(each, depth + 1)
			end
			index += 1
		end
	end
end

if root ~= game then
	add(`{address(root)}  {root.ClassName}{note(root)} ({#root:GetChildren()})`)
	walk(root, 1)
else
	walk(game, 0)
end
return { lines = lines, left = left }

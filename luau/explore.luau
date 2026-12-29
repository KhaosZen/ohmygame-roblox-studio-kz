-- For the panel's Explorer: the children of each address in data.open ("" is the game), what Studio has selected, and
-- with data.find, everything with that in its name.
local LIMIT = 250
local function rows(parent: Instance, prefix: string)
	local list, more = {}, 0
	if parent == game then
		for _, name in SERVICES do
			local service = game:FindService(name)
			if service then
				table.insert(list, { service.Name, service.Name, service.ClassName, #service:GetChildren() })
			end
		end
		return { rows = list, more = 0 }
	end
	local seen = {}
	for _, child in parent:GetChildren() do
		seen[child.Name] = (seen[child.Name] or 0) + 1
		if #list >= LIMIT then
			more += 1
		else
			local ordinal = seen[child.Name]
			local at = `{prefix}.{child.Name}{if ordinal > 1 then `[{ordinal}]` else ""}`
			table.insert(list, { clip(at, 400), clip(child.Name, 80), child.ClassName, #child:GetChildren(), scriptKind(child) })
		end
	end
	return { rows = list, more = more }
end

local open = {}
for _, path in data.open do
	local instance = if path == "" then game else locate(path)
	if instance then
		open[if path == "" then "game" else path] = rows(instance, path)
	end
end
local selected = {}
for index, each in game:GetService("Selection"):Get() do
	if index <= 20 and each ~= game and each:IsDescendantOf(game) then
		table.insert(selected, { address(each), each.ClassName, clip(each.Name, 80), scriptKind(each) })
	end
end
local found
if data.find then
	local wanted, rowsFound, more = string.lower(data.find), {}, 0
	for _, name in SERVICES do
		local service = game:FindService(name)
		for _, each in if service then service:GetDescendants() else {} do
			if string.find(string.lower(each.Name), wanted, 1, true) then
				if #rowsFound >= 100 then
					more += 1
				else
					table.insert(rowsFound, { address(each), clip(each.Name, 80), each.ClassName, #each:GetChildren(), scriptKind(each) })
				end
			end
		end
	end
	found = { rows = rowsFound, more = more }
end
return { open = open, selected = selected, found = found }

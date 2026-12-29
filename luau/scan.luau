-- Every script under data.roots (paths of names), as { names, kind, class, hash }, data.from on, as many as fit.
local rows, size, index = {}, 0, 0
local seen = {}
for _, root in data.roots do
	local container = walk(root, #root)
	if container then
		local list = container:GetDescendants()
		-- A root can be a script itself ("$path" to an init folder or a file).
		table.insert(list, 1, container)
		for _, each in list do
			local kind = scriptKind(each)
			if kind and not seen[each] then
				seen[each] = true
				index += 1
				if index > data.from then
					local names = {}
					local at: Instance? = each
					while at and at ~= game do
						table.insert(names, 1, if at.Parent == game then at.ClassName else at.Name)
						at = at.Parent
					end
					local fine = true
					for position, name in names do
						size += #name + 6
						fine = fine and utf8.len(name) ~= nil
					end
					if size > 70000 then
						return { rows = rows, next = index - 1 }
					end
					if fine then
						size += 60
						table.insert(rows, { names, kind, each.ClassName, hash(sourceOf(each)) })
					end
				end
			end
		end
	end
end
return { rows = rows }

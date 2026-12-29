-- Takes out scripts whose files were deleted (data.items: { path, hash }), unless they changed; what they hold stays.
local results = {}
for _, item in data.items do
	local instance = walk(item.path, #item.path)
	if not instance or not scriptKind(instance) then
		table.insert(results, { ok = true })
	elseif hash(sourceOf(instance)) ~= item.hash then
		table.insert(results, { ok = false, problem = "It changed in Studio just now." })
	else
		local parent = instance.Parent
		if #instance:GetChildren() > 0 then
			local folder = Instance.new("Folder")
			folder.Name = instance.Name
			for _, child in instance:GetChildren() do
				child.Parent = folder
			end
			folder.Parent = parent
		end
		-- Not destroyed, so undo in Studio brings it back.
		instance.Parent = nil
		table.insert(results, { ok = true })
	end
end
return { results = results }

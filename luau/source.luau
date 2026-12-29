-- Reading a script as it is in the editor, unsaved edits too, and a hash of it that lib/sync.mjs works out the same way.
local Editor = game:GetService("ScriptEditorService")

local function sourceOf(instance: any): string
	local ok, source = pcall(Editor.GetEditorSource, Editor, instance)
	return if ok then source else instance.Source
end

local function hash(text: string): string
	local bytes = buffer.fromstring(text)
	local a, b = 5381, 0
	for index = 0, buffer.len(bytes) - 1 do
		local byte = buffer.readu8(bytes, index)
		a = (a * 33 + byte) % 4294967296
		b = (b * 65599 + byte) % 4294967296
	end
	return string.format("%08x%08x", a, b)
end

-- A script or its parent by names from `game`; of several with the same name, one that holds what comes next.
local function walk(path: { string }, last: number): Instance?
	local ok, at = pcall(game.FindService, game, path[1])
	at = if ok and at then at else game:FindFirstChild(path[1])
	for index = 2, last do
		if not at then
			return nil
		end
		local pick
		for _, child in (at :: Instance):GetChildren() do
			if child.Name == path[index] then
				if index == #path then
					if scriptKind(child) then
						return child
					end
				elseif child:FindFirstChild(path[index + 1]) then
					pick = child
					break
				end
				pick = pick or child
			end
		end
		at = pick
	end
	return at
end

-- The sources of data.wanted ({ path, from }), in order, as much as fits in one answer; `next` is where a long one goes on.
local BUDGET = 80000
local parts, used = {}, 0
for _, want in data.wanted do
	local instance = walk(want.path, #want.path)
	if not instance or not scriptKind(instance) then
		table.insert(parts, { gone = true })
	else
		local source = sourceOf(instance)
		local text = string.sub(source, want.from + 1, want.from + 60000)
		local size = #Http:JSONEncode(clip(text, #text))
		while size > BUDGET do
			text = string.sub(text, 1, #text // 2)
			size = #Http:JSONEncode(clip(text, #text))
		end
		if used + size > BUDGET and #parts > 0 then
			break
		end
		-- Never stop inside a character.
		local stop = want.from + #text
		while stop < #source and stop > want.from and bit32.band(string.byte(source, stop + 1), 0xC0) == 0x80 do
			stop -= 1
		end
		text = string.sub(source, want.from + 1, stop)
		used += size
		table.insert(parts, { text = clip(text, #text), next = if stop < #source then stop else nil, hash = hash(source) })
	end
end
return { parts = parts }

-- Goes before the agent's code: what it prints is kept for the answer, and still shows in Studio's output.
local _printed, _size = {}, 0
local function _keep(level, original)
	return function(...)
		local parts = table.pack(...)
		for index = 1, parts.n do
			parts[index] = tostring(parts[index])
		end
		local text = table.concat(parts, " ")
		if _size < 40000 then
			_size += math.min(#text, 4000)
			table.insert(_printed, { level, text })
		end
		original(...)
	end
end
local print, warn = _keep("output", print), _keep("warning", warn)
local function _chunk(...)

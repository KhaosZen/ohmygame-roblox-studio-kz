-- Runs the agent's code (`_chunk`, see run-head.luau) and shows every value it returned.
local function show(value, depth, seen)
	local kind = typeof(value)
	if kind == "string" then
		return if depth == 0 then clip(value, 20000) else string.format("%q", clip(value, 2000))
	elseif kind == "Instance" then
		return `{address(value)} ({value.ClassName})`
	elseif kind ~= "table" then
		return if kind == "number" then tostring(value) else (describe(value))
	elseif seen[value] then
		return "<the same table again>"
	elseif depth >= 6 then
		return "{…}"
	end
	seen[value] = true
	local parts, count, keys = {}, 0, 0
	for index, each in ipairs(value) do
		count = index
		if index <= 200 then
			table.insert(parts, show(each, depth + 1, seen))
		end
	end
	if count > 200 then
		table.insert(parts, `… {count - 200} more`)
	end
	local named = {}
	for key in value do
		if not (type(key) == "number" and key >= 1 and key <= count and key % 1 == 0) then
			table.insert(named, { key, if type(key) == "string" and string.match(key, "^[%a_][%w_]*$") then key else `[{show(key, depth + 1, seen)}]` })
		end
	end
	table.sort(named, function(a, b)
		return a[2] < b[2]
	end)
	keys = #named
	for index = 1, math.min(keys, 200) do
		table.insert(parts, `{named[index][2]} = {show(value[named[index][1]], depth + 1, seen)}`)
	end
	if keys > 200 then
		table.insert(parts, `… {keys - 200} more`)
	end
	seen[value] = nil
	local line = table.concat(parts, ", ")
	if #line <= 100 and not string.find(line, "\n") then
		return if line == "" then "{}" else `\{ {line} }`
	end
	local indent = string.rep("  ", depth + 1)
	return `\{\n{indent}{table.concat(parts, ",\n" .. indent)}\n{string.rep("  ", depth)}}`
end

local results = table.pack(xpcall(_chunk, function(message)
	return { message = if type(message) == "table" then show(message, 0, {}) else tostring(message), trace = debug.traceback(nil, 2) }
end))
local lines = {}
for _, line in _printed do
	table.insert(lines, { line[1], clip(line[2], 4000) })
end
if not results[1] then
	return { ok = false, problem = clip(results[2].message, 4000), trace = clip(results[2].trace, 4000), lines = lines }
end
local values, size = {}, 0
for index = 2, results.n do
	local text = clip(show(results[index], 0, {}), math.max(200, 40000 - size))
	size += #text
	table.insert(values, text)
end
return { ok = true, lines = lines, values = values }

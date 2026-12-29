-- Whether data.source compiles; a running game's server and client can't check that themselves.
local chunk, problem = loadstring(data.source, "=" .. data.name)
return { problem = if chunk then nil else clip(problem, 2000) }

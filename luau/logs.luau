-- What this side of the game (or the editor) logged after data.since, the newest when there's too much.
local logs, size, left = {}, 0, 0
local history = game:GetService("LogService"):GetLogHistory()
for index = #history, 1, -1 do
	local entry = history[index]
	if entry.timestamp <= data.since then
		break
	end
	local text = clip(entry.message, 1500)
	if size + #text > 45000 or #logs >= data.limit then
		left += 1
	else
		size += #text + 40
		table.insert(logs, { entry.timestamp, entry.messageType.Name, text })
	end
end
-- Oldest first.
for index = 1, #logs // 2 do
	logs[index], logs[#logs - index + 1] = logs[#logs - index + 1], logs[index]
end
return { logs = logs, left = left, now = DateTime.now().UnixTimestampMillis / 1000 }

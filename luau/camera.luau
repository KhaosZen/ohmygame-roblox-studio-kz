-- Where Studio's camera is and what it looks at, or, with data.path, where to look at that instance from.
local camera = workspace.CurrentCamera
local function point(at: Vector3)
	return { at.X, at.Y, at.Z }
end
if not data.path then
	local from, look = camera.CFrame.Position, camera.CFrame.LookVector
	local hit = workspace:Raycast(from, look * 2000)
	local pivot = if hit then hit.Position else camera.Focus.Position
	-- Too near to turn around, or behind the camera: some way ahead instead.
	if (pivot - from):Dot(look) < 4 then
		pivot = from + look * 40
	end
	return { from = point(from), pivot = point(pivot), fov = camera.FieldOfView }
end

local target = locate(data.path)
if not target then
	return { problem = `There's no {data.path} in this place.` }
end
local low, high
local function include(part: BasePart)
	local half = part.Size / 2
	local frame = part.CFrame
	local reach = Vector3.new(
		math.abs(frame.RightVector.X) * half.X + math.abs(frame.UpVector.X) * half.Y + math.abs(frame.LookVector.X) * half.Z,
		math.abs(frame.RightVector.Y) * half.X + math.abs(frame.UpVector.Y) * half.Y + math.abs(frame.LookVector.Y) * half.Z,
		math.abs(frame.RightVector.Z) * half.X + math.abs(frame.UpVector.Z) * half.Y + math.abs(frame.LookVector.Z) * half.Z
	)
	low = if low then low:Min(frame.Position - reach) else frame.Position - reach
	high = if high then high:Max(frame.Position + reach) else frame.Position + reach
end
if target:IsA("BasePart") and not target:IsA("Terrain") then
	include(target)
end
-- A whole place is framed by what's built in it, not by the ground it stands on.
local whole = target == workspace
for index, each in target:GetDescendants() do
	if index > 20000 then
		break
	end
	if each:IsA("BasePart") and not each:IsA("Terrain") and not (whole and each.Size.Magnitude > 400) then
		include(each)
	end
end
if not low then
	if whole then
		low, high = Vector3.new(-20, 0, -20), Vector3.new(20, 10, 20)
	else
		return { problem = `{data.path} has no parts to look at.` }
	end
end
-- From the front right and above, as near as the corners of its box allow.
local middle = (low + high) / 2
local away = Vector3.new(0.62, 0.5, 0.75).Unit
local right = Vector3.yAxis:Cross(away).Unit
local up = away:Cross(right)
local tall = math.tan(math.rad(camera.FieldOfView / 2))
local wide = tall * camera.ViewportSize.X / math.max(camera.ViewportSize.Y, 1)
local distance = 6
for x = 0, 1 do
	for y = 0, 1 do
		for z = 0, 1 do
			local corner = Vector3.new(if x == 0 then low.X else high.X, if y == 0 then low.Y else high.Y, if z == 0 then low.Z else high.Z) - middle
			local toward = corner:Dot(away)
			distance = math.max(distance, toward + math.abs(corner:Dot(up)) / tall, toward + math.abs(corner:Dot(right)) / wide)
		end
	end
end
return { from = point(middle + away * distance * 1.12), pivot = point(middle), fov = camera.FieldOfView }

-- Whose account an upload goes to: the group that owns the place, or else the person signed in to Studio.
local group = if game.CreatorType == Enum.CreatorType.Group and game.CreatorId > 0 then tostring(game.CreatorId) else nil
return { group = group, user = tostring(game:GetService("StudioService"):GetUserId()) }

# A Roblox game

Luau scripts in `src/`, played in the Roblox Studio on this computer. It starts as a small coin rush: climb the ring of pads, collect coins, the most in a minute wins. Replace it with the real game.

- `omg roblox open` opens the project's place in Studio (the first time it makes one, a baseplate) and `omg roblox status` says whether Studio is connected.
- `omg roblox play` pushes the changed scripts, plays for five seconds (`--seconds 20` for longer) and reports each error with its file and line, plus a screenshot. Run it after every change.
- `omg roblox shot --of Workspace.Arena` takes a picture of what's built. Look at it.
- `omg roblox pull` brings in what the person changed in Studio. `omg roblox save` saves the place, when they ask. Publishing is theirs to do, in Studio.

A file's folder is the service it goes to, and its name says what it is: `Name.server.luau` runs on the server, `Name.client.luau` on each player's computer, `Name.luau` is a module for `require`.

- `src/ReplicatedStorage/Config.luau`: the numbers both sides use.
- `src/ServerScriptService/Main.server.luau`: builds the arena, spawns coins, keeps score, runs the rounds.
- `src/StarterPlayer/StarterPlayerScripts/Hud.client.luau`: the timer, the count and the turning coins.

The server decides everything that counts (scores, items, damage); clients only show it. The Skill `roblox-studio` has the rest. There's no web build: the preview and `omg play` don't run this game.

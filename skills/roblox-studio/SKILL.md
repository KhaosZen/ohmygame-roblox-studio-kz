---
name: roblox-studio
description: Make, change, sync and playtest Roblox games in the person's Roblox Studio with the `omg roblox` commands. Use when they mention Roblox, Roblox Studio or Luau, or the project has a .rbxl/.rbxlx file, a default.project.json, or src/ServerScriptService.
---

# Roblox games in Roblox Studio

`omg roblox …` works in the Roblox Studio open on this computer (as MCP tools: `roblox_status`, `roblox_push`…). The game is a *place*. Its scripts live as files in the project; its parts, models, lighting and UI live in the place.

## The loop

1. **Connect.** `omg roblox status`. If Studio isn't connected or no place is open, `omg roblox open`; it opens the project's place, or makes one. If it still isn't connected, pass on the sentence it prints: only the person can turn that setting on.
2. **Look before changing.** For a game that already exists: `omg roblox pull` brings its scripts into the project, `omg roblox tree` shows what's built (`--path Workspace.Shop --depth 5`, `--class Script`, `--name door`), `omg roblox inspect <path>` one thing.
3. **Change.** Scripts: edit the files. Everything else: `omg roblox run`, with `--file` when it's more than a few lines, so it can be changed and run again.
4. **Play.** `omg roblox play` after every change. It pushes the changed files first, then lists errors as `src/….luau:line`. Fix and play again until there are none. `--seconds 20` when something happens later.
5. **See.** Open the screenshot `play` saved, and `omg roblox shot --of Workspace.Castle` for what you built. Floating, overlapping or grey parts only show in pictures.
6. **Save** with `omg roblox save` when the person wants it kept. Publishing is theirs: File › Publish to Roblox.

An answer that starts with `Not done:` means nothing happened; it says what has to be done first.

**Whose place is it?** When `status` shows a place that isn't linked to this project, make sure it's the one the person means before passing `--studio "<its name>"`; that links it for good.

## Files and scripts

| File | In Studio |
| --- | --- |
| `src/ServerScriptService/Main.server.luau` | Script: runs on the server |
| `src/StarterPlayer/StarterPlayerScripts/Hud.client.luau` | LocalScript: runs for each player |
| `src/StarterGui/Shop/Open.client.luau` | LocalScript inside StarterGui.Shop |
| `src/ReplicatedStorage/Config.luau` | ModuleScript both sides `require` |
| `src/ServerStorage/Data/init.luau` | ModuleScript that holds the other files of its folder |

A `default.project.json` (Rojo) is followed instead when there is one.

- `omg roblox diff` lists what differs and which side is newer; `diff <file>` shows it line by line.
- A script changed on both sides is a conflict and stays as it is. Read the diff, merge Studio's change into the file, then `omg roblox push <file> --force`. Don't force over the person's edits unread.
- Delete or rename a file and the next push does the same in Studio.
- Don't write `Source` with `run`; it would look like the person's edit.

## A closer look at a running game

`omg roblox play --keep` leaves it running. Then `run --side server "return #workspace.Enemies:GetChildren()"`, `run --side client …`, `shot`, `output --errors`. To act as the player: `omg roblox tool character_navigation`, `user_keyboard_input`, `user_mouse_input` (see `omg roblox tools <name>`). Finish with `omg roblox stop`. What changes during a playtest is gone when it stops.

## Look it up

Roblox changes faster than you were trained. Before building a system (input, saving, animation, sound, monetization):

- `omg roblox tool get_best_practices --args '{"query":"input"}'`: what to use now, and what it replaces.
- `omg roblox tool list_roblox_skills`, then `get_roblox_skill --args '{"skill_name":"…"}'`: Roblox's own step-by-step guides.
- `omg roblox tool http_get --args '{"url":"https://create.roblox.com/docs/…","query":"…"}'`: the reference.

## Art and sound

- Ready-made: `tool search_asset`, then `tool insert_asset`. Models from the Creator Store can hold scripts; look with `tree --class LuaSourceContainer` and remove what you don't trust.
- Made in Studio: `tool generate_mesh`, `generate_material`, `generate_procedural_model`.
- From this project: `omg roblox upload assets/sign.png` asks the person, then gives `rbxassetid://…`. Uploads are permanent and go to their account, so upload only what the game uses.
- A character is about 5 studs tall, walks 16 studs a second and jumps 7 high and about 12 far.

## What goes wrong

- The client can't be trusted: scores, purchases and damage are decided on the server; clients ask through a RemoteEvent, and the server checks each argument.
- LocalScripts run before everything has arrived: `WaitForChild` what the server makes.
- Parts fall unless `Anchored = true`.
- `run` freezes Studio until it yields: in loops over hundreds of things, `task.wait()` now and then.
- Give what you build a named Model or Folder in Workspace, so it can be found, framed and replaced: `local old = workspace:FindFirstChild("Castle") if old then old:Destroy() end`.

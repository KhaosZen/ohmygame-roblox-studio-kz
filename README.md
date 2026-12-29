# Roblox Studio for OhMyGame

Make Roblox games from OhMyGame with the Roblox Studio on your computer. It connects through the MCP server Studio comes with, so nothing is installed inside Studio.

**The panel** shows Studio's viewport live: drag to look around, press Play, and send the picture, an instance or an error to the chat. Below it are the Explorer, the output with each error's file and line, the scripts that differ between Studio and the project, and a place to run Luau.

**Agents** get the same through `omg roblox`:

| Command | What it does |
| --- | --- |
| `status`, `open`, `save` | Find Studio, open (or make) the project's place, save it |
| `tree`, `inspect`, `shot` | See what's in the place, as text or as a picture |
| `run` | Run Luau in the editor, or on the server or client of a playtest |
| `diff`, `push`, `pull` | Keep scripts as Luau files in the project |
| `play`, `stop`, `output` | Playtest, with errors as `src/….luau:line` |
| `upload` | Put a picture, model or sound on Roblox (asks first) |
| `tools`, `tool` | Everything else Studio's MCP server offers |

There's a `roblox/game` template (`omg new --template roblox/game`) and a Skill, `roblox-studio`, that teaches agents the workflow.

## What it needs

Windows or macOS, and a current Roblox Studio with **Assistant › ⋯ › Manage MCP Servers › Enable Studio as MCP server** turned on. Keep Studio's window open; it can be behind others, but it draws nothing while it's minimized.

## Scripts as files

The folder is the service, and the name says what it is: `src/ServerScriptService/Main.server.luau`, `src/StarterPlayer/StarterPlayerScripts/Hud.client.luau`, `src/ReplicatedStorage/Config.luau`, `Folder/init.luau` for a script that holds others. A Rojo `default.project.json` is followed instead when there is one.

The plugin remembers what both sides looked like after each sync. It never overwrites a change made on the other side unless you say so (`--force`), and never deletes your files.

## What it touches

- It changes only the place linked to the project. Another open place has to be named first.
- It saves when asked, and never publishes.
- Nothing leaves your computer except what you upload, and what Studio's own cloud tools send when an agent uses them.

## Working on it

- `omg plugin check plugin` checks it, `omg plugin dev plugin --yes` links it in.
- `omg plugin shot roblox` draws the panel; run it in a project whose place is open to see it live.
- What an entry throws is logged as a fault to fix. What someone can put right (no place open, no such file) is a `Refusal`, and comes back as an answer that starts with “Not done:”.
- `entries.mjs` has the commands, `lib/` what's behind them, `luau/` what runs inside Studio, `pages/` the panel.

Not affiliated with Roblox Corporation. Roblox and Roblox Studio are its trademarks; the icon is the plugin's own.

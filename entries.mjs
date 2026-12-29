// The Roblox plugin's entries: what agents and the panel do in Roblox Studio. lib/studio.mjs talks to Studio (its own
// MCP server), lib/sync.mjs keeps scripts as files, lib/play.mjs playtests, lib/place.mjs opens places and
// lib/upload.mjs puts project art on Roblox. Entries with `agents: false` are the panel's.
import path from "node:path";
import { INSTALL, Refusal, StudioProblem, TURN_ON, linkedWindow, luau, memory, moved, ownPlace, pick, placeFiles, placeOf, remember, runLuau, tool, toolList, windows } from "./lib/studio.mjs";
import { MINIMIZED, capture, locate, logs, play, rowText, stop } from "./lib/play.mjs";
import { openPlace, savePlace, startPage } from "./lib/place.mjs";
import { compare, dotted, fileOf, lineDiff, pull, push, readSources } from "./lib/sync.mjs";
import { upload } from "./lib/upload.mjs";

const STUDIO = { type: "string", description: "Which open place, by name or id, when it isn't the one linked to this project. Naming one for a change links the project to it" };
const ONLY = { type: "array", items: { type: "string" }, maxItems: 200, description: "Only these: script files, folders of them, or paths in the game such as ServerScriptService.Main" };

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const block = (heading, lines, limit = 40) => (lines.length ? `${heading}\n${lines.slice(0, limit).map((line) => `  ${line}`).join("\n")}${lines.length > limit ? `\n  … ${lines.length - limit} more` : ""}` : "");
const join = (...parts) => parts.filter(Boolean).join("\n");
const stamp = () => new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");
const coordinates = (text, what) => {
  const numbers = String(text).split(/[\s,]+/).filter(Boolean).map(Number);
  if (numbers.length !== 3 || numbers.some((number) => !Number.isFinite(number))) throw new Refusal(`${what} takes three numbers, such as "40,30,40".`);
  return numbers;
};

async function saveImage(host, image) {
  const file = await host.save(`studio-${stamp()}.${image.mimeType === "image/png" ? "png" : "jpg"}`, Buffer.from(image.data, "base64"));
  return path.relative(host.project, file).replaceAll("\\", "/");
}

/** Says which place was read, when it isn't known to be this project's. */
const whose = (studio) => (studio.unlinked ? `In “${studio.name}”, which isn't linked to this project:` : "");

const syntaxText = (list) => block(`${plural(list.length, "syntax error")}:`, list.map((each) => `${each.file}:${each.line} ${each.message}`));

function pushText(result) {
  const done = result.pushed.length + result.removed.length;
  return join(
    done ? `Pushed ${plural(result.pushed.length, "script")} to Studio${result.removed.length ? `, removed ${result.removed.length} whose files were deleted` : ""}.` : result.conflicts.length || result.behind.length || result.failed.length ? "Pushed nothing." : `Studio already has the project's ${plural(result.total, "script")}.`,
    block("Scripts:", result.pushed.map((each) => `${each.created ? "+" : "~"} ${each.file} → ${each.path}`)),
    block("Removed:", result.removed),
    syntaxText(result.syntax),
    block("Failed:", result.failed.map((each) => `${each.file}: ${each.problem}`)),
    block("Changed in Studio and in the file, so left alone (see `omg roblox diff <file>`; push --force keeps the file, pull --force keeps Studio's):", result.conflicts.map((each) => each.file)),
    block("Newer in Studio (`omg roblox pull` brings them into the project):", result.behind.map((each) => `${each.path} → ${each.file}`)),
    ...result.notes,
  );
}

const STATE_WORDS = { push: "newer in the file", pull: "newer in Studio", conflict: "changed on both sides", remove: "file deleted, still in Studio" };

async function report(host, studio, result) {
  const errors = result.rows.filter((row) => row.level === "error");
  const warnings = result.rows.filter((row) => row.level === "warning");
  const file = result.image?.data ? await saveImage(host, result.image) : undefined;
  const pushed = result.pushed;
  const other = result.rows.filter((row) => row.level === "output" || row.level === "info");
  return {
    text: join(
      pushed?.problem ? `Scripts weren't pushed first: ${pushed.problem}` : pushed && (pushed.pushed.length || pushed.removed.length || pushed.conflicts.length || pushed.syntax.length || pushed.failed.length) ? pushText(pushed) : "",
      result.joined ? "A playtest was running already; this is what it logged so far." : "",
      errors.length ? `${plural(errors.reduce((sum, row) => sum + row.count, 0), "error")} in the playtest of “${studio.name}”:` : `The playtest of “${studio.name}” ran without errors.`,
      ...errors.slice(0, 30).map((row) => rowText(row)),
      errors.length > 30 ? `… ${errors.length - 30} more` : "",
      warnings.length ? `${plural(warnings.length, "warning")}:\n${warnings.slice(0, 15).map((row) => rowText(row)).join("\n")}` : "",
      other.length ? `Output:\n${other.slice(-30).map((row) => rowText(row, { stack: false })).join("\n")}` : "",
      result.image?.problem ? `No screenshot: ${result.image.problem}` : file ? `Screenshot (the player's view): ${file}${result.image.blank ? `\n${MINIMIZED}` : ""}` : "",
      result.kept ? "The playtest is still running; `omg roblox stop` ends it." : "",
    ),
    data: { errors: errors.map(({ time, ...row }) => row), warnings: warnings.length, running: result.kept, ...(file ? { screenshot: file } : {}) },
  };
}

/** Studio tools `tool` won't run: each has a way that asks the person first, or isn't the agent's to use. */
const KEPT_BACK = {
  upload_image: "Use `omg roblox upload`, which asks the person first.",
  submit_feedback: "That writes to Roblox in the person's name; they can do it in Studio.",
};
/** Studio tools this plugin's own commands do better: with the project's place found, files and pictures handled. */
const OWN = {
  list_roblox_studios: "status", get_studio_state: "status", open_place: "open", list_place: "open", save_place: "save", search_game_tree: "tree", inspect_instance: "inspect", execute_luau: "run",
  multi_edit: "push", script_read: "pull", script_search: "tree", start_stop_play: "play", get_console_output: "output", screen_capture: "shot",
};
/** Studio tools that say the same whichever place is open, or none. */
const GUIDES = new Set(["get_best_practices", "list_roblox_skills", "get_roblox_skill", "http_get", "list_place"]);
const NEEDS_CHANGE = (each) => each.annotations?.readOnlyHint !== true;

/**
 * OhMyGame logs whatever an entry throws as a runtime error, for someone to fix. That's for faults. That no place is
 * open, that a path isn't there, or that someone pressed Stop meanwhile is an answer: text that starts with "Not done:",
 * and `data.refused`, which the panel treats as a failed call.
 */
const answering = (entry) => ({
  ...entry,
  async run(input, host) {
    try {
      return await entry.run(input, host);
    } catch (cause) {
      let refusal = cause instanceof Refusal ? cause : undefined;
      if (cause instanceof StudioProblem && (await moved(host, cause.asked))) refusal = new Refusal("The place was closed, or started or stopped playing, while this ran. Try again.", "moved");
      if (!refusal) throw cause;
      return { text: `Not done: ${refusal.message}`, data: { refused: refusal.message, reason: refusal.reason } };
    }
  },
});

const entries = [
  {
    name: "status",
    summary: "Say whether Roblox Studio is connected, which places are open and which one is this project's",
    description: "Start here. Lists the open places, whether each is being edited or played, and the one linked to this project; when Studio isn't connected, says what to do about it.",
    risk: "read",
    examples: [{ input: {} }],
    async run(_input, host) {
      const [server, studio] = await Promise.all([host.which("studio-mcp"), host.which("studio")]);
      if (!server) return { text: studio ? "This Roblox Studio has no MCP server yet: open Studio, let it update, then try again." : `Roblox Studio isn't on this computer. ${INSTALL}`, data: { installed: Boolean(studio), connected: false, windows: [] } };
      const own = host.project && (await ownPlace(host));
      const list = await windows(host, { enough: own ? (all) => linkedWindow(host, all) : undefined });
      const linked = own ? await linkedWindow(host, list) : undefined;
      const { place } = await memory(host);
      const files = await placeFiles(host);
      const text = join(
        !list.length ? `Roblox Studio is installed but not connected. ${host.project ? "`omg roblox open` opens this project's place. " : ""}If Studio is open already: ${TURN_ON}` : "Roblox Studio is connected.",
        ...list.map((each) => (each.open ? `  “${each.name}”${each.placeId ? ` (place ${each.placeId})` : ""}: ${each.mode === "play" ? "playtest running" : "editing"}${each === linked ? ", this project's place" : ""}` : "  A window at the start page, with no place open")),
        own && !linked && list.length ? `This project's place “${own}” isn't open: \`omg roblox open\` opens it.` : "",
        host.project && !own && list.some((each) => each.open) ? "This project has no place yet: pass --studio with a name to work in one of these, or `omg roblox open` for one of its own." : "",
      );
      return { text, data: { installed: true, connected: list.length > 0, windows: list, linked: linked?.id, place, files } };
    },
  },
  {
    name: "open",
    summary: "Open the project's place in Roblox Studio, making a baseplate place if it has none",
    description: "Opens the project's .rbxl or .rbxlx file (or the Roblox place it's linked to) and waits until Studio can be worked in. With no place yet, it makes <project>.rbxlx, a baseplate with a spawn. --place opens another file of the project, or a place on Roblox by its id, and links the project to it.",
    risk: "write",
    scope: "project",
    positional: ["place"],
    input: { type: "object", properties: { place: { type: "string", description: "A .rbxl or .rbxlx file of the project, or the id of a place on Roblox" } } },
    examples: [{ about: "Open the project's own place", input: {} }],
    async run(input, host) {
      const result = await openPlace(host, input.place?.trim());
      const { place, window } = result;
      return {
        text: join(result.created ? `Made ${place.file}, a baseplate with a spawn.` : "", window ? `${result.already ? "Studio already has" : "Opened"} “${window.name}”${result.already ? " open" : " in Roblox Studio"}; it's this project's place.` : result.hint ?? `Opened ${place.name} in Roblox Studio.`),
        data: { place: place.file ?? place.placeId, created: result.created, connected: Boolean(window) },
      };
    },
  },
  {
    name: "save",
    summary: "Save the open place, like Ctrl+S in Studio (never publishes)",
    description: "Writes the place back to its file, or saves a new version on Roblox for a place that lives there. Players see nothing new until the person publishes from Studio.",
    risk: "write",
    scope: "project",
    input: { type: "object", properties: { studio: STUDIO } },
    examples: [{ input: {} }],
    async run(input, host) {
      const studio = await pick(host, input.studio, { change: true });
      const answer = await savePlace(host, studio);
      if (answer.status === "Failed") throw new Refusal(answer.message, "studio");
      return { text: answer.status === "NotNeeded" ? `“${studio.name}” has no unsaved changes.` : answer.message, data: { status: answer.status, message: answer.message } };
    },
  },
  {
    name: "tree",
    summary: "Show what's in the place: its services, models, parts and scripts",
    description: "The Explorer as indented text: names, classes, sizes and positions. --path starts lower, --depth goes deeper. With --class (Part, BaseScript, GuiObject…, subclasses too) or --name, a flat list of matches with their full paths instead. Paths are written Workspace.Door[2].Handle, where [2] is the second child of that name.",
    risk: "read",
    scope: "project",
    positional: ["path"],
    input: {
      type: "object",
      properties: {
        path: { type: "string", description: "Where to start, such as Workspace.Castle" },
        depth: { type: "integer", minimum: 1, maximum: 12, default: 3 },
        class: { type: "string", description: "Only instances of this class" },
        name: { type: "string", description: "Only instances whose name has this in it" },
        limit: { type: "integer", minimum: 10, maximum: 1000, default: 200 },
        studio: STUDIO,
      },
    },
    async run(input, host) {
      const studio = await pick(host, input.studio);
      const answer = await luau(host, studio, "tree", { path: input.path, depth: input.depth ?? 3, class: input.class, name: input.name, limit: input.limit ?? 200 }, { target: studio.mode === "play" ? "server" : "edit" });
      if (answer.problem) throw new Refusal(answer.problem);
      const lines = Object.values(answer.lines);
      return { text: join(whose(studio), lines.length ? lines.join("\n") : "Nothing matches.", answer.left ? `… ${answer.left} more; raise --limit or start lower with --path.` : ""), data: { studio: studio.name, lines, left: answer.left } };
    },
  },
  {
    name: "inspect",
    summary: "Show one instance's properties, attributes, tags and size",
    risk: "read",
    scope: "project",
    positional: ["path"],
    input: { type: "object", required: ["path"], properties: { path: { type: "string", description: "Such as Workspace.Door[2].Handle" }, studio: STUDIO } },
    async run(input, host) {
      const studio = await pick(host, input.studio);
      const each = await luau(host, studio, "details", { path: input.path }, { target: studio.mode === "play" ? "server" : "edit" });
      if (each.problem) throw new Refusal(each.problem);
      const { source, ...data } = each;
      return {
        text: join(
          whose(studio),
          `${each.path}  ${each.class}, ${plural(each.children, "child", "children")}, ${plural(each.descendants, "descendant")}`,
          each.box ? `Box: ${each.box[0]} studs around ${each.box[1]}` : "",
          block("Properties:", Object.values(each.properties).map(([name, text]) => `${name} = ${text}`), 100),
          block("Attributes:", Object.values(each.attributes).map(([name, text]) => `${name} = ${text}`)),
          Object.values(each.tags).length ? `Tags: ${Object.values(each.tags).join(", ")}` : "",
          source ? `Source (${plural(each.lineCount, "line")}):\n${source}` : "",
        ),
        data,
      };
    },
  },
  {
    name: "run",
    summary: "Run Luau in Studio and get back what it printed and returned",
    description: "Runs --code, or a Luau --file of the project, in the place being edited, or with --side server or client inside a running playtest. Use it to build and change parts, models, lighting and UI; keep game scripts in files and use `omg roblox push` for them. What it changes is one step to undo in Studio. Everything it returns is shown, tables and instances included. Yield with task.wait() in long loops: Studio is frozen meanwhile.",
    risk: "write",
    scope: "project",
    positional: ["code"],
    input: {
      type: "object",
      properties: {
        code: { type: "string", description: "Luau, such as `return #workspace:GetDescendants()`" },
        file: { type: "string", description: "A Luau file of the project to run instead" },
        side: { type: "string", enum: ["edit", "server", "client"], default: "edit" },
        timeout: { type: "integer", minimum: 1, maximum: 600, default: 120, description: "Seconds before it's stopped" },
        studio: STUDIO,
      },
    },
    examples: [{ about: "Count the parts", input: { code: "return #workspace:GetDescendants()" } }],
    async run(input, host) {
      if (Boolean(input.code?.trim()) === Boolean(input.file)) throw new Refusal("Pass Luau in --code, or a file of the project in --file.");
      const source = input.file
        ? new TextDecoder().decode(
            await host.read(input.file).catch((cause) => {
              throw new Refusal(`${input.file} can't be read: ${cause.message}`);
            }),
          )
        : input.code;
      const studio = await pick(host, input.studio, { change: true });
      const side = input.side ?? "edit";
      if (side !== "edit" && studio.mode !== "play") throw new Refusal(`Nothing is running on the ${side}: start a playtest with \`omg roblox play --keep\` first.`);
      const name = input.file ? path.posix.basename(input.file.replaceAll("\\", "/")).replace(/[^\w.-]/g, "_") : "code";
      const answer = await runLuau(host, studio, { source: source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), name, side, timeoutMs: (input.timeout ?? 120) * 1000 });
      const lines = answer.lines.map(([level, text]) => (level === "warning" ? `warning: ${text}` : text));
      const values = answer.values ?? [];
      if (!answer.ok) return { text: join(`Error: ${answer.problem}`, ...answer.trace.slice(1).map((line) => `    from ${line}`), block("It printed:", lines)), data: { ok: false, error: answer.problem, printed: lines } };
      return { text: join(...lines, values.length ? `→ ${values.join("\n→ ")}` : lines.length ? "" : "Done."), data: { ok: true, printed: lines, returned: values } };
    },
  },
  {
    name: "diff",
    summary: "Compare the project's script files with the scripts in Studio",
    description: "Files under src/ are scripts: the folder is the service (src/ServerScriptService, src/ReplicatedStorage, src/StarterPlayer/StarterPlayerScripts…), Name.server.luau a Script, Name.client.luau a LocalScript, Name.luau a ModuleScript, Folder/init.luau a script that holds others. A Rojo default.project.json is followed instead if there is one. Says for each script which side is newer. With --file, shows that script's changes line by line.",
    risk: "read",
    scope: "project",
    positional: ["file"],
    input: { type: "object", properties: { file: { type: "string", description: "A script file, or a path in the game, to show line by line (- in Studio, + in the file)" }, studio: STUDIO } },
    async run(input, host) {
      const studio = await pick(host, input.studio);
      const result = await compare(host, studio);
      const rows = result.items.map((item) => ({ file: fileOf(result, item), path: dotted(item.names), kind: item.kind, state: item.state, isNew: item.isNew }));
      if (input.file) {
        const wanted = input.file.replaceAll("\\", "/").replace(/^\.\//, "");
        const index = rows.findIndex((row) => row.file === wanted || row.path === wanted);
        if (index < 0) throw new Refusal(`No script matches ${input.file}.`);
        const item = result.items[index];
        const theirs = item.script ? (await readSources(host, studio, [item])).get(item.id)?.source ?? "" : "";
        const text = lineDiff(theirs, item.file?.source ?? "");
        return { text: text ? `${rows[index].file} (${STATE_WORDS[item.state] ?? "the same"}; - in Studio, + in the file)\n${text}` : `${rows[index].file} is the same in Studio.`, data: { ...rows[index], diff: text } };
      }
      const changed = rows.filter((row) => row.state !== "same");
      return {
        text: join(
          changed.length ? `${plural(changed.length, "script")} of ${rows.length} ${changed.length === 1 ? "differs" : "differ"} from “${studio.name}”:` : rows.length ? `All ${plural(rows.length, "script")} are the same in the files and in “${studio.name}”.` : `No scripts yet, neither in the project's files nor in “${studio.name}”.`,
          ...["push", "pull", "conflict", "remove"].map((state) => block(`${STATE_WORDS[state][0].toUpperCase()}${STATE_WORDS[state].slice(1)}:`, changed.filter((row) => row.state === state).map((row) => `${row.file} ↔ ${row.path}${row.isNew ? ` (only in ${state === "push" ? "the project" : "Studio"})` : ""}`))),
          ...result.notes,
        ),
        data: { studio: studio.name, scripts: rows, notes: result.notes, rojo: result.map.rojo },
      };
    },
  },
  {
    name: "push",
    summary: "Put the project's script files into Studio, and report syntax errors",
    description: "Creates and updates the scripts whose files changed (see `omg roblox diff` for how files are named) and takes out those whose files were deleted. A script that was edited in Studio since the last sync is left alone and listed; --force overwrites it. Each push is a step to undo in Studio. `omg roblox play` pushes by itself first.",
    risk: "write",
    scope: "project",
    positional: ["only"],
    input: { type: "object", properties: { only: ONLY, force: { type: "boolean", default: false, description: "Overwrite scripts that were changed in Studio too" }, studio: STUDIO } },
    examples: [{ about: "Push what changed", input: {} }],
    async run(input, host) {
      const studio = await pick(host, input.studio, { change: true });
      const result = await push(host, studio, { only: input.only, force: input.force });
      return { text: pushText(result), data: { ...result, studio: studio.name } };
    },
  },
  {
    name: "pull",
    summary: "Bring scripts from Studio into the project as Luau files",
    description: "Writes the scripts that are new or newer in Studio to files (see `omg roblox diff` for how they're named). Use it on a place that already has scripts, and after the person edited in Studio. Files that changed since the last sync are left alone and listed; --force overwrites them. Files are never deleted.",
    risk: "write",
    scope: "project",
    positional: ["only"],
    input: { type: "object", properties: { only: ONLY, force: { type: "boolean", default: false, description: "Overwrite files that were changed in the project too" }, studio: STUDIO } },
    examples: [{ about: "Pull what changed in Studio", input: {} }],
    async run(input, host) {
      const studio = await pick(host, input.studio, { change: true });
      const result = await pull(host, studio, { only: input.only, force: input.force });
      return {
        text: join(
          result.pulled.length ? `Pulled ${plural(result.pulled.length, "script")} from “${studio.name}”:` : result.conflicts.length || result.failed.length ? "Pulled nothing." : `The files already have everything in “${studio.name}”.`,
          ...result.pulled.slice(0, 60).map((each) => `  ${each.created ? "+" : "~"} ${each.file}`),
          result.pulled.length > 60 ? `  … ${result.pulled.length - 60} more` : "",
          block("Failed:", result.failed.map((each) => `${each.file}: ${each.problem}`)),
          block("Changed in the file and in Studio, so left alone (`omg roblox diff <file>` shows how):", result.conflicts.map((each) => each.file)),
          result.ahead.length ? `${plural(result.ahead.length, "file")} ${result.ahead.length === 1 ? "is" : "are"} newer than Studio: \`omg roblox push\`.` : "",
          ...result.notes,
        ),
        data: { ...result, studio: studio.name },
      };
    },
  },
  {
    name: "play",
    summary: "Playtest the place in Studio: errors by file and line, output and a screenshot",
    description: "Pushes changed script files, presses Play in Studio, lets the game run for --seconds, then reports errors (server and client, with the project file and line), warnings, output and the player's view, and stops. --keep leaves it running, to look closer with `omg roblox run --side server|client`, `shot` and `output`; `omg roblox stop` ends it. Joins a playtest that's already running and leaves that one alone.",
    risk: "write",
    scope: "project",
    input: {
      type: "object",
      properties: {
        seconds: { type: "integer", minimum: 1, maximum: 120, default: 5, description: "How long to let it run" },
        keep: { type: "boolean", default: false, description: "Leave the playtest running" },
        sync: { type: "boolean", default: true, description: "Push changed script files first" },
        studio: STUDIO,
      },
    },
    examples: [{ about: "Run for ten seconds", input: { seconds: 10 } }],
    async run(input, host) {
      const studio = await pick(host, input.studio, { change: true });
      return report(host, studio, await play(host, studio, { seconds: input.seconds ?? 5, keep: input.keep, sync: input.sync ?? true }));
    },
  },
  {
    name: "stop",
    summary: "Stop the running playtest and go back to editing",
    risk: "write",
    scope: "project",
    input: { type: "object", properties: { studio: STUDIO } },
    examples: [{ input: {} }],
    async run(input, host) {
      const studio = await pick(host, input.studio, { change: true });
      if (studio.mode !== "play") return { text: "No playtest is running.", data: { stopped: false } };
      await stop(host, studio);
      return { text: "Stopped the playtest.", data: { stopped: true } };
    },
  },
  {
    name: "output",
    summary: "Read Studio's output: what the running playtest, or the editor, logged",
    risk: "read",
    scope: "project",
    input: { type: "object", properties: { errors: { type: "boolean", default: false, description: "Only errors and warnings" }, limit: { type: "integer", minimum: 1, maximum: 500, default: 100 }, studio: STUDIO } },
    async run(input, host) {
      const studio = await pick(host, input.studio);
      const { rows: all, left } = await logs(host, studio, { limit: input.limit ?? 100 });
      const rows = (await locate(host, studio, all)).filter((row) => !input.errors || row.level === "error" || row.level === "warning");
      return { text: join(whose(studio), left ? `(${left} earlier rows left out)` : "", rows.length ? rows.map((row) => rowText(row)).join("\n") : studio.mode === "play" ? "The playtest hasn't logged anything." : "Nothing in the output."), data: { running: studio.mode === "play", rows } };
    },
  },
  {
    name: "shot",
    summary: "Take a picture of the Studio viewport and save it in the project",
    description: "What Studio shows now, or the player's view during a playtest. --of frames one instance (Workspace.Castle; Workspace for everything built so far); --from and --at place the camera instead. Look at the picture to check what was built.",
    risk: "write",
    scope: "project",
    positional: ["of"],
    input: {
      type: "object",
      properties: {
        of: { type: "string", description: "Frame this instance" },
        from: { type: "string", description: 'Camera position, "x,y,z"' },
        at: { type: "string", description: 'What it looks at, "x,y,z"; default the origin' },
        studio: STUDIO,
      },
    },
    examples: [{ about: "Frame one model", input: { of: "Workspace.Castle" } }],
    async run(input, host) {
      const studio = await pick(host, input.studio);
      const camera = input.from ? { from: coordinates(input.from, "--from"), at: coordinates(input.at ?? "0,0,0", "--at") } : undefined;
      const image = await capture(host, studio, { camera, of: camera ? undefined : input.of });
      const file = await saveImage(host, image);
      return { text: `${studio.mode === "play" ? "The player's view" : "The viewport"} of “${studio.name}”: ${file}${image.camera ? `\nCamera from ${image.camera.from.map(Math.round).join(",")} at ${image.camera.at.map(Math.round).join(",")}` : ""}${image.blank ? `\n${MINIMIZED}` : ""}`, data: { file, camera: image.camera, blank: image.blank } };
    },
  },
  {
    name: "upload",
    summary: "Upload a picture, 3D model or sound of the project to Roblox and get its asset id",
    description: "Uploads to the Roblox account (or group) that owns the open place, where Roblox reviews it; it stays there for good. Returns rbxassetid://… to use in properties and scripts; the same file isn't uploaded twice. --into also puts it in the place: a Decal, the model or a Sound. Takes PNG, JPEG, BMP and TGA pictures, GLB, FBX and RBXM models, and MP3, OGG, WAV and FLAC sounds up to 20 MB. A GLB arrives at 1 metre = 1 stud, about 3.6 times too small beside a character.",
    risk: "public",
    scope: "project",
    tool: { media: ["image", "3d", "audio"], title: { en: "Upload to Roblox", "zh-CN": "上传到 Roblox" } },
    positional: ["file"],
    input: {
      type: "object",
      required: ["file"],
      properties: {
        file: { type: "string", description: "A file of the project" },
        name: { type: "string", maxLength: 50, description: "Its name on Roblox; default the file's" },
        into: { type: "string", description: "Also insert it here, such as Workspace or Workspace.Shop" },
        studio: STUDIO,
      },
    },
    examples: [{ about: "Upload a sign's picture", input: { file: "assets/sign.png" } }],
    async run(input, host) {
      const studio = await pick(host, input.studio, { change: Boolean(input.into) });
      const asset = await upload(host, studio, input);
      const review = asset.review && asset.review !== "approved" ? ` Roblox's review of it: ${asset.review}.` : "";
      return { text: `${asset.known ? "Uploaded before" : "Uploaded"}: rbxassetid://${asset.id} (${asset.type})${asset.into ? `, inserted into ${asset.into}` : ""}.${review}`, data: { id: asset.id, uri: `rbxassetid://${asset.id}`, type: asset.type, known: asset.known } };
    },
  },
  {
    name: "tools",
    summary: "List Studio's own tools (assets, meshes, materials, input, guides…), or one with its inputs",
    description: "Everything Studio's MCP server offers beyond this plugin's commands, such as searching and inserting Creator Store assets, generating meshes, materials and scenes, pressing keys in a playtest, and Roblox's own guides and best practices. `omg roblox tool <name>` runs one.",
    risk: "read",
    scope: "project",
    positional: ["name"],
    input: { type: "object", properties: { name: { type: "string", description: "Show this tool in full" } } },
    async run(input, host) {
      const list = (await toolList(host)).filter((each) => !KEPT_BACK[each.name]);
      if (input.name) {
        const each = list.find((one) => one.name === input.name);
        if (!each) throw new Refusal(`Studio has no tool called ${input.name}.`);
        const { studio_id: _studio, ...properties } = each.inputSchema?.properties ?? {};
        const schema = { ...each.inputSchema, properties, required: (each.inputSchema?.required ?? []).filter((name) => name !== "studio_id") };
        return { text: `${each.name}\n${each.description}\n\nInput (studio_id is filled in): ${JSON.stringify(schema)}`, data: { name: each.name, input: schema } };
      }
      const line = (each) => `${each.name}: ${(each.description ?? "").split(/\n|(?<=\.)\s/)[0].slice(0, 160)}`;
      const rest = list.filter((each) => !OWN[each.name]).sort((a, b) => a.name.localeCompare(b.name));
      return { text: `${rest.map(line).join("\n")}\n\nLeft out because a command here does it: ${list.filter((each) => OWN[each.name]).map((each) => `${each.name} (omg roblox ${OWN[each.name]})`).join(", ")}.`, data: { tools: list.map((each) => ({ name: each.name, title: each.title, changes: NEEDS_CHANGE(each) })) } };
    },
  },
  {
    name: "tool",
    summary: "Run one of Studio's own tools, such as search_asset, insert_asset or get_best_practices",
    description: "`omg roblox tools <name>` shows a tool's inputs. studio_id is filled in, and datamodel_type too when left out. Pictures it returns are saved in the project. Example: omg roblox tool search_asset --args '{\"query\":\"oak tree\",\"assetType\":\"Model\"}'.",
    risk: "write",
    scope: "project",
    positional: ["name"],
    input: { type: "object", required: ["name"], properties: { name: { type: "string" }, args: { type: "object", additionalProperties: true, description: "The tool's inputs" }, studio: STUDIO } },
    examples: [{ about: "What Roblox recommends for input", input: { name: "get_best_practices", args: { area: "input" } } }],
    async run(input, host) {
      if (KEPT_BACK[input.name]) throw new Refusal(KEPT_BACK[input.name]);
      const args = { ...input.args };
      if (input.name === "open_cloud_invoke" && String(args.method ?? "GET").toUpperCase() !== "GET") throw new Refusal("Changing things on Roblox itself (game passes, products, settings, uploads) is the person's to do, on create.roblox.com or in Studio; only GET works here.");
      const each = (await toolList(host)).find((one) => one.name === input.name);
      if (!each) throw new Refusal(`Studio has no tool called ${input.name}. \`omg roblox tools\` lists them.`);
      const properties = each.inputSchema?.properties ?? {};
      if (properties.studio_id) {
        const any = GUIDES.has(input.name) && !input.studio ? (await windows(host, { enough: (all) => all.length > 0 }))[0] : undefined;
        const studio = any ?? (await pick(host, input.studio, { change: NEEDS_CHANGE(each) }));
        args.studio_id = studio.id;
        const sides = properties.datamodel_type?.enum;
        if (sides && !args.datamodel_type) args.datamodel_type = studio.mode === "play" && sides.includes("Client") ? "Client" : sides.includes("Edit") ? "Edit" : sides[0];
      }
      const { text, image } = await tool(host, input.name, args, { timeoutMs: 600_000 }).catch((cause) => {
        // What Studio says to a request of the agent's own making is for the agent to read.
        throw cause instanceof StudioProblem ? new Refusal(cause.message, "studio") : cause;
      });
      const file = image ? await saveImage(host, image) : undefined;
      return { text: join(text.slice(0, 60_000), file ? `Picture: ${file}` : "") || "Done.", data: { text: text.slice(0, 60_000), ...(file ? { file } : {}) } };
    },
  },

  // ── The panel's ───────────────────────────────────────────────────────────────────────────────────────────────
  {
    name: "panel",
    summary: "What the panel shows: Studio, its windows and this project's place",
    risk: "read",
    scope: "project",
    agents: false,
    async run(_input, host) {
      const [server, studio, files, { place }] = await Promise.all([host.which("studio-mcp"), host.which("studio"), placeFiles(host), memory(host)]);
      const base = { project: path.basename(host.project), files, place };
      if (!server) return { text: "", data: { ...base, state: studio ? "old" : "missing", windows: [] } };
      // Whoever is there now: the panel asks again in a moment, sooner while this project's place may be on its way.
      let filling = false;
      const list = await windows(host, { enough: (all, fresh) => ((filling = fresh), all.length > 0), timeoutMs: 10_000 });
      const linked = await linkedWindow(host, list);
      const open = list.filter((each) => each.open);
      const state = linked ? "ready" : open.length ? "other" : list.length ? "start" : "offline";
      return { text: "", data: { ...base, state, windows: list, linked: linked?.id, settling: filling && !linked && list.length > 0 && Boolean(place || files.length) } };
    },
  },
  {
    name: "link",
    summary: "Make an open place this project's place",
    risk: "write",
    scope: "project",
    agents: false,
    input: { type: "object", required: ["studio"], properties: { studio: { type: "string" } } },
    async run(input, host) {
      const wanted = (all) => all.find((each) => each.id === input.studio && each.open);
      const window = wanted(await windows(host, { enough: wanted }));
      if (!window) throw new Refusal("That place isn't open any more.");
      await remember(host, (value) => ({ ...value, place: placeOf(window) }));
      return { text: `Linked to ${window.name}.`, data: { place: placeOf(window) } };
    },
  },
  {
    name: "places",
    summary: "The places Studio's start page lists",
    risk: "read",
    scope: "project",
    agents: false,
    input: { type: "object", properties: { source: { type: "string", enum: ["recent", "mine", "shared"], default: "recent" } } },
    async run(input, host) {
      const window = (await windows(host, { enough: (all) => all.length > 0 })).find((each) => !each.open);
      if (!window) return { text: "", data: { places: [] } };
      return { text: "", data: { places: (await startPage(host, window, input.source ?? "recent")).filter((each) => each.placeId) } };
    },
  },
  {
    name: "view",
    summary: "The viewport for the panel, from Studio's camera or one the panel turns",
    risk: "read",
    scope: "project",
    agents: false,
    input: {
      type: "object",
      required: ["studio"],
      properties: {
        studio: { type: "string" },
        mode: { type: "string", enum: ["edit", "play"] },
        from: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
        at: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 },
        of: { type: "string" },
        locate: { type: "boolean", default: false },
      },
    },
    async run(input, host) {
      const studio = { id: input.studio, mode: input.mode ?? "edit" };
      const [image, camera] = await Promise.all([capture(host, studio, { camera: input.from ? { from: input.from, at: input.at } : undefined, of: input.of }), input.locate ? luau(host, studio, "camera", {}, { target: studio.mode === "play" ? "client" : "edit" }) : undefined]);
      return { text: "", data: { url: `data:${image.mimeType};base64,${image.data}`, blank: image.blank, camera: image.camera ? { from: image.camera.from, pivot: image.camera.at } : camera } };
    },
  },
  {
    name: "explore",
    summary: "The panel's Explorer",
    risk: "read",
    scope: "project",
    agents: false,
    input: { type: "object", required: ["studio"], properties: { studio: { type: "string" }, open: { type: "array", items: { type: "string" }, maxItems: 80 }, find: { type: "string", maxLength: 100 }, side: { type: "string", enum: ["edit", "server", "client"], default: "edit" } } },
    async run(input, host) {
      return { text: "", data: await luau(host, { id: input.studio }, "explore", { open: input.open ?? [""], find: input.find }, { target: input.side ?? "edit", timeoutMs: 20_000 }) };
    },
  },
  {
    name: "details",
    summary: "One instance for the panel; also selects it in Studio",
    risk: "read",
    scope: "project",
    agents: false,
    input: { type: "object", required: ["studio", "path"], properties: { studio: { type: "string" }, path: { type: "string" }, select: { type: "boolean", default: false }, side: { type: "string", enum: ["edit", "server", "client"], default: "edit" } } },
    async run(input, host) {
      const data = await luau(host, { id: input.studio }, "details", { path: input.path, select: input.select }, { target: input.side ?? "edit", timeoutMs: 20_000 });
      if (data.problem) throw new Refusal(data.problem);
      return { text: "", data };
    },
  },
  {
    name: "log",
    summary: "The panel's output",
    risk: "read",
    scope: "project",
    agents: false,
    input: { type: "object", required: ["studio"], properties: { studio: { type: "string" }, mode: { type: "string", enum: ["edit", "play"] }, linked: { type: "boolean", default: false }, since: { type: "number", default: 0 } } },
    async run(input, host) {
      const studio = { id: input.studio, name: "", mode: input.mode ?? "edit" };
      const { rows, left } = await logs(host, studio, { since: input.since ?? 0 });
      return { text: "", data: { rows: await locate(host, studio, rows, input.linked ?? false), left } };
    },
  },
  {
    name: "start",
    summary: "The panel's Play and Stop button",
    risk: "write",
    scope: "project",
    agents: false,
    input: { type: "object", required: ["studio"], properties: { studio: { type: "string" }, on: { type: "boolean", default: true } } },
    async run(input, host) {
      const studio = await pick(host, input.studio);
      if (input.on === false) {
        if (studio.mode === "play") await stop(host, studio);
        return { text: "", data: {} };
      }
      // Only this project's own place gets its scripts.
      const linked = studio.mode !== "play" && (await linkedWindow(host, [studio]));
      const pushed = linked ? await push(host, studio).catch((cause) => ({ problem: cause.message })) : undefined;
      if (studio.mode !== "play") {
        host.progress("Starting");
        await tool(host, "start_stop_play", { studio_id: studio.id, is_start: true }, { timeoutMs: 120_000 });
      }
      return { text: "", data: { pushed } };
    },
  },
];

export default entries.map(answering);

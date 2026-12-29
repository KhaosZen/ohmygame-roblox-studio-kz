// Talks to Roblox Studio through the MCP server Studio itself ships (StudioMCP). OhMyGame starts and pools it
// (`host.mcp`); it finds every Studio window on this computer that has "Enable Studio as MCP server" on. What Studio's
// own tools don't answer well (the tree, logs with levels, whole folders of scripts) is asked with the Luau in luau/.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const SERVER = { program: "studio-mcp" };

export const TURN_ON = "In Studio: Assistant › ⋯ › Manage MCP Servers › turn on “Enable Studio as MCP server”.";
export const INSTALL = "Install Roblox Studio from create.roblox.com, open it once and sign in.";

export const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("Stopped."));
    const timer = setTimeout(done, ms);
    function done() {
      signal?.removeEventListener("abort", stop);
      resolve();
    }
    function stop() {
      clearTimeout(timer);
      reject(new Error("Stopped."));
    }
    signal?.addEventListener("abort", stop, { once: true });
  });

/**
 * Not a fault, but something someone can put right: no place is open, or nothing goes by that name. Entries answer with
 * it instead of failing (`answering` in entries.mjs).
 */
export class Refusal extends Error {
  constructor(message, reason = "input") {
    super(message);
    this.reason = reason;
  }
}

/** Something that went wrong between the plugin and Studio; `asked` is what was asked for: `{ studio, mode }`. */
export class StudioProblem extends Error {
  constructor(message, asked) {
    super(message);
    this.asked = asked;
  }
}

/** Studio's errors start with where in its own Assistant plugin they were raised; only the end is about the game. */
const cleanError = (text) =>
  String(text)
    .replace(/[\w.]*AssistantUI[\w.]*:\d+:\s*/g, "")
    .replace(/^AssistantCommand:(\d+):/gm, "line $1:")
    .trim();

async function needServer(host) {
  if (await host.which("studio-mcp")) return;
  if (await host.which("studio")) throw new Refusal("This Roblox Studio has no MCP server yet. Open Studio, let it update, then try again.", "old");
  throw new Refusal(`Roblox Studio isn't on this computer. ${INSTALL}`, "missing");
}

/** Runs one of Studio's tools: `{ text, texts, image }`, where `image` is `{ mimeType, data }` (base64). */
export async function tool(host, name, args = {}, { timeoutMs = 60_000 } = {}) {
  // A picture of the editor can't be taken during a playtest, and a playtest's server and client are only there in one.
  const side = args.datamodel_type;
  const asked = { studio: args.studio_id, mode: side === "Client" || side === "Server" ? "play" : name === "screen_capture" ? "edit" : undefined };
  let result;
  try {
    result = await host.mcp({ ...SERVER, timeoutMs }, "tools/call", { name, arguments: args });
  } catch (cause) {
    await needServer(host);
    throw new StudioProblem(`Studio didn't answer: ${cause.message}`, asked);
  }
  const parts = result?.content ?? [];
  const texts = parts.filter((part) => part.type === "text").map((part) => part.text);
  const text = texts.join("\n");
  if (result?.isError) throw new StudioProblem(cleanError(text) || `Studio's ${name} failed.`, asked);
  return { text, texts, image: parts.find((part) => part.type === "image") };
}

export async function toolList(host) {
  await needServer(host);
  return (await host.mcp({ ...SERVER, timeoutMs: 60_000 }, "tools/list", {})).tools ?? [];
}

// ── Windows ─────────────────────────────────────────────────────────────────────────────────────────────────────

const window = (each) => {
  const open = Boolean(each.name) && each.mode !== "Unavailable";
  return {
    id: each.id,
    name: each.name ?? "",
    open,
    mode: !open ? "none" : each.mode === "Play" ? "play" : "edit",
    ...(each.file ? { file: each.file } : {}),
    ...(Number(each.placeId) ? { placeId: String(each.placeId) } : {}),
  };
};

async function listOnce(host, timeoutMs) {
  const { text } = await tool(host, "list_roblox_studios", {}, { timeoutMs });
  try {
    // For a second while its place loads, a window has a mode but no name: it can't be worked in yet, and it isn't free.
    return (JSON.parse(text).studios ?? []).filter((each) => each.name || each.mode === "Unavailable").map(window);
  } catch {
    throw new StudioProblem(`Studio's MCP server answered something unexpected: ${text.slice(0, 200)}`);
  }
}

/**
 * How long a window may take to show up. Every Studio window looks for the MCP server on its own: it tries for 2.2
 * seconds, rests for 3, and tries again. So when a server starts (the first command in a while), or the one Studio was
 * connected to ends, the windows come back one at a time, and the list is only complete after a whole round.
 */
const ROUND = 6000;

/** When the list was last empty, and the last round that was waited out: a server that just started, and who answered. */
let emptyAt = 0;
let round = { at: 0, ids: undefined };

/**
 * The Studio windows on this computer. `enough(list, fresh)` says whether the one that's needed is among them; until
 * it is, the rest get a round to show up (once in half a minute, if nothing changes). `fresh` is a list that's still
 * filling up. Without `enough`, the answer is the complete list.
 */
export async function windows(host, { enough, timeoutMs = 20_000 } = {}) {
  const ids = (list) => list.map((each) => each.id).sort().join();
  const begun = Date.now();
  for (;;) {
    const list = await listOnce(host, timeoutMs);
    const now = Date.now();
    if (!list.length) emptyAt = now;
    const fresh = now - emptyAt < ROUND;
    if (enough ? await enough(list, fresh) : !fresh) return list;
    if (now - round.at < 30_000 && round.ids === ids(list)) return list;
    if (now - begun >= ROUND) {
      round = { at: now, ids: ids(list) };
      return list;
    }
    await wait(250, host.signal);
  }
}

/** Whether the window a request failed on has closed, or started or stopped playing, since it was asked. */
export async function moved(host, { studio, mode } = {}) {
  // The list can be half a second behind.
  for (let tries = 0; studio && tries < 3; tries++) {
    if (tries) await wait(300, host.signal);
    const now = (await windows(host, { enough: () => true }).catch(() => [])).find((each) => each.id === studio && each.open);
    if (!now || (mode && now.mode !== mode)) return true;
  }
  return false;
}

// ── What's remembered about this project (in the plugin's own folder, not in the project) ──────────────────────

const memoryFile = (host) => path.join(host.data, "projects", `${createHash("sha256").update(host.project).digest("hex").slice(0, 24)}.json`);

export async function memory(host) {
  if (!host.project) return {};
  try {
    return JSON.parse(await readFile(memoryFile(host), "utf8"));
  } catch {
    return {};
  }
}

let writing = Promise.resolve();

/** Changes what's remembered, one change at a time; `change` gets the current value and returns the next. */
export function remember(host, change) {
  const next = writing.then(async () => {
    const file = memoryFile(host);
    const value = { ...change(await memory(host)), project: host.project };
    await mkdir(path.dirname(file), { recursive: true });
    const partial = `${file}.${process.pid}-${Date.now().toString(36)}`;
    await writeFile(partial, JSON.stringify(value));
    await rename(partial, file);
    return value;
  });
  writing = next.catch(() => {});
  return next;
}

/** Place files at the top of the project, the one named after the project's folder first. */
export async function placeFiles(host) {
  if (!host.project) return [];
  const names = (await host.list(".").catch(() => [])).filter((name) => /\.rbxlx?$/i.test(name));
  const own = path.basename(host.project).toLowerCase();
  const rank = (name) => (name.toLowerCase().replace(/\.rbxlx?$/, "") === own ? 0 : 1);
  return names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** The place a window shows, as it's remembered: a place on Roblox by its id, a file by its name. */
export const placeOf = (each) => (each.placeId ? { placeId: each.placeId, name: each.name } : { file: path.basename(each.file ?? each.name), name: each.name });
const showsPlace = (each, place) => (place.placeId ? each.placeId === place.placeId : Boolean(place.file) && path.basename(each.file ?? each.name) === place.file);

/** The open window that shows this project's place: the linked one, or else one with a place file of the project. */
export async function linkedWindow(host, list) {
  const open = list.filter((each) => each.open);
  const { place } = await memory(host);
  if (place) return open.find((each) => showsPlace(each, place));
  const files = await placeFiles(host);
  return open.find((each) => each.file && files.includes(path.basename(each.file)));
}

/** What this project's place is called: the one it's linked to, or else its place file. */
export const ownPlace = async (host) => (await memory(host)).place?.name ?? (await placeFiles(host))[0];

const say = (each) => `“${each.name}”${each.placeId ? ` (place ${each.placeId})` : ""}`;

/**
 * The window to work on: the project's own place, or the one named with `studio`. When the project has no place yet,
 * looking is fine in the only one that's open (`unlinked`), but a `change` isn't, so one game's scripts never land in
 * another by accident. Naming a place for a change links it.
 */
export async function pick(host, wanted, { change = false } = {}) {
  await needServer(host);
  const text = String(wanted ?? "").toLowerCase();
  const opened = (list) => list.filter((each) => each.open);
  const exact = (list) => opened(list).filter((each) => each.id === wanted || each.placeId === wanted || each.name.toLowerCase() === text);
  const like = (list) => opened(list).filter((each) => each.name.toLowerCase().includes(text));
  const own = await ownPlace(host);
  // Part of a name can fit a window that hasn't shown up yet, too; what gets linked has to be the only one.
  const named = (list, fresh) => exact(list).length > 0 || (!change && !fresh && like(list).length > 0);
  const list = await windows(host, { enough: wanted ? named : own ? (all) => linkedWindow(host, all) : undefined });
  const open = opened(list);
  if (wanted) {
    const matches = exact(list).length ? exact(list) : like(list);
    if (!matches.length) throw new Refusal(`No open place matches “${wanted}”. ${open.length ? `Open: ${open.map(say).join(", ")}.` : "Studio has no place open."}`, "choose");
    if (matches.length > 1) throw new Refusal(`${matches.length} open places match “${wanted}”. Pass the id of one: ${matches.map((each) => `${say(each)} ${each.id}`).join(", ")}.`, "choose");
    if (change && host.project) await remember(host, (value) => ({ ...value, place: placeOf(matches[0]) }));
    return matches[0];
  }
  if (!list.length) throw new Refusal(`Roblox Studio isn't connected. \`omg roblox open\` opens the project's place. If Studio is open already: ${TURN_ON}`, "offline");
  const linked = await linkedWindow(host, list);
  if (linked) return linked;
  if (!open.length) throw new Refusal("Studio is open, but no place is. `omg roblox open` opens the project's place.", "start");
  if (own)
    throw new Refusal(`This project's place “${own}” isn't open in Studio (open: ${open.map(say).join(", ")}). \`omg roblox open\` opens it. To work in another open place instead, name it with --studio, if that's what the person wants.`, "elsewhere");
  if (change)
    throw new Refusal(
      `This project has no place yet, and Studio has ${open.map(say).join(" and ")} open. If that is the place the person means, pass --studio "${open[0].name}", which links it to the project; otherwise \`omg roblox open\` makes one of the project's own.`,
      "unlinked",
    );
  if (open.length > 1) throw new Refusal(`${open.length} places are open: ${open.map(say).join(", ")}. Pass --studio with the name of one.`, "choose");
  return { ...open[0], unlinked: true };
}

// ── Luau ────────────────────────────────────────────────────────────────────────────────────────────────────────

const snippets = new Map();
const snippet = (name) => {
  if (!snippets.has(name)) snippets.set(name, readFileSync(new URL(`../luau/${name}.luau`, import.meta.url), "utf8"));
  return snippets.get(name);
};

/** Any text as a Luau long string. (From level 1 on: a level 0 string can't end in `]`.) */
export function longString(text) {
  let equals = "=";
  while (text.includes(`]${equals}]`)) equals += "=";
  return `[${equals}[\n${text}]${equals}]`;
}

const TARGETS = { edit: "Edit", server: "Server", client: "Client" };
const WITH_SOURCE = new Set(["scan", "read", "write", "remove"]);

const compose = (name, data) => [
  'local Http = game:GetService("HttpService")',
  `local data = Http:JSONDecode(${longString(JSON.stringify(data))})`,
  snippet("common"),
  ...(WITH_SOURCE.has(name) ? [snippet("source")] : []),
  `local function main()\n${snippet(name)}\nend`,
  "return Http:JSONEncode(main())",
].join("\n");

async function execute(host, studio, code, target, timeoutMs) {
  const { text } = await tool(host, "execute_luau", { studio_id: studio.id, datamodel_type: TARGETS[target], code, timeout: Math.ceil(timeoutMs / 1000) }, { timeoutMs: timeoutMs + 5000 });
  try {
    return JSON.parse(text);
  } catch {
    throw new StudioProblem(`Studio's answer was cut off or unreadable: ${text.slice(0, 200)}`);
  }
}

/**
 * Runs luau/<name>.luau in Studio with `data`, and answers the table it returns. Studio makes each call that changes
 * something one step to undo. (Its answers are cut at 100,000 characters; the snippets stay below that.)
 */
export const luau = (host, studio, name, data = {}, { target = "edit", timeoutMs = 60_000 } = {}) => execute(host, studio, compose(name, data), target, timeoutMs);

/** Runs someone's own Luau: `{ ok, lines, values }` or `{ ok: false, problem, trace, lines }`, with its own line numbers. */
export async function runLuau(host, studio, { source, name, side = "edit", timeoutMs = 120_000 }) {
  const { problem } = await luau(host, studio, "syntax", { source, name });
  if (problem) return { ok: false, problem, trace: [], lines: [] };
  const head = snippet("run-head").trimEnd();
  const code = `${head}\n${source}\nend\n${compose("run", {})}`;
  const before = head.split("\n").length;
  const last = before + source.split("\n").length;
  const answer = await execute(host, studio, code, side, timeoutMs);
  const own = (text) => text.replace(/\bAssistantCommand:(\d+)/g, (all, line) => (line > before && line <= last ? `${name}:${line - before}` : all));
  const trace = own(answer.trace ?? "").split("\n").filter((line) => line.startsWith(`${name}:`)).map((line) => line.replace(/ function _chunk$/, ""));
  return { ...answer, ...(answer.problem ? { problem: own(answer.problem) } : {}), trace };
}

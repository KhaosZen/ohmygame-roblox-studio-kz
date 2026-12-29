// Scripts as files. A Luau file in the project stands for a script in the place, and what both looked like after the
// last push or pull is remembered, so it's known which side changed. Neither side's changes are overwritten unless
// told to. Folders under src/ are named after services (src/ServerScriptService/Main.server.luau); a Rojo project file
// (default.project.json) is followed instead when there is one.
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Refusal, luau, memory, placeOf, remember } from "./studio.mjs";

/** Services scripts are kept in, and the folder names people use instead of them. */
const SERVICES = ["Workspace", "ReplicatedFirst", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer"];
const ALIASES = { server: ["ServerScriptService"], client: ["StarterPlayer", "StarterPlayerScripts"], shared: ["ReplicatedStorage"] };
const STARTERS = new Set(["StarterPlayer", "StarterGui", "StarterPack", "ReplicatedFirst"]);
const SCRIPT_FILE = /^(.+?)(?:\.(server|client|local|legacy|plugin))?\.(luau|lua)$/i;
const KIND = { server: "server", legacy: "server", client: "client", local: "client", plugin: "plugin" };
const MAX_FILES = 5000;
const MAX_BYTES = 1_000_000;
/** How much source goes to Studio in one call. */
const BATCH = 150_000;

const normal = (text) => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

/** The same hash as luau/source.luau's, of the text's UTF-8. */
export function hash(text) {
  let a = 5381;
  let b = 0;
  for (const byte of Buffer.from(text)) {
    a = (Math.imul(a, 33) + byte) >>> 0;
    b = (Math.imul(b, 65599) + byte) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

// ── Names ───────────────────────────────────────────────────────────────────────────────────────────────────────

const percent = (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`;

/** An instance's name as a file name: what a file system or the suffixes would misread becomes %XX. */
export function fileName(name) {
  let safe = name.replace(/%(?=[0-9a-f]{2})|[<>:"/\\|?*\u0000-\u001f]/gi, percent).replace(/[. ]$/, percent);
  if (/\.(server|client|local|legacy|plugin)$/i.test(safe)) safe = safe.replace(/\.(?=[^.]*$)/, "%2E");
  if (/^(init|con|prn|aux|nul|com\d|lpt\d)$/i.test(safe)) safe = percent(safe[0]) + safe.slice(1);
  return safe;
}
const instanceName = (file) => file.replace(/%([0-9a-f]{2})/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)));

/** A script's place in the tree as one string, to look things up by. */
const key = (names) => names.map(fileName).join("/");
export const dotted = (names) => names.join(".");

// ── Which folder is which part of the game ──────────────────────────────────────────────────────────────────────

async function rojoRoots(host, text) {
  const project = JSON.parse(text);
  const roots = [];
  const visit = (node, names) => {
    if (!node || typeof node !== "object") return;
    const at = typeof node.$path === "string" ? node.$path : node.$path?.optional;
    if (at && names.length) roots.push({ dir: path.posix.normalize(at.replaceAll("\\", "/")).replace(/\/$/, ""), names });
    for (const [name, child] of Object.entries(node)) if (!name.startsWith("$")) visit(child, [...names, name]);
  };
  visit(project.tree, []);
  return roots.filter((root) => !root.dir.startsWith("..") && !path.isAbsolute(root.dir));
}

/** `{ rojo, roots: [{ dir, names }] }`; without Rojo every service has a folder, whether or not it's there yet. */
export async function mapping(host) {
  const text = await host.read("default.project.json").then((bytes) => new TextDecoder().decode(bytes), () => undefined);
  if (text !== undefined) {
    let roots;
    try {
      roots = await rojoRoots(host, normal(text));
    } catch (cause) {
      throw new Refusal(`default.project.json can't be read: ${cause.message}`);
    }
    if (!roots.length) throw new Refusal("default.project.json has no $path inside a service, so there are no folders to sync.");
    return { rojo: true, roots };
  }
  const present = new Set((await host.list("src").catch(() => [])).filter((name) => name.endsWith("/")).map((name) => name.slice(0, -1)));
  return {
    rojo: false,
    roots: [
      ...SERVICES.map((name) => ({ dir: `src/${name}`, names: [name] })),
      ...Object.entries(ALIASES).filter(([dir]) => present.has(dir)).map(([dir, names]) => ({ dir: `src/${dir}`, names })),
    ],
  };
}

const starts = (names, prefix) => prefix.length <= names.length && prefix.every((name, index) => name === names[index]);

/** The script a file stands for: its names from the service down, its kind, and whether it's an init file. */
export function scriptOf(roots, file) {
  const root = roots.filter((each) => file === each.dir || file.startsWith(`${each.dir}/`)).sort((a, b) => b.dir.length - a.dir.length)[0];
  if (!root) return undefined;
  const match = SCRIPT_FILE.exec(path.posix.basename(file));
  if (!match) return undefined;
  const suffix = match[2]?.toLowerCase();
  const found = { file, kind: suffix ? KIND[suffix] : "module", ...(suffix === "local" ? { class: "LocalScript" } : {}) };
  // "$path" to one file: the instance has the name the project gives it.
  if (file === root.dir) return { ...found, names: root.names, init: false };
  const folders = path.posix.dirname(file.slice(root.dir.length + 1)).split("/").filter((part) => part && part !== ".");
  const init = match[1].toLowerCase() === "init";
  return { ...found, names: [...root.names, ...folders.map(instanceName), ...(init ? [] : [instanceName(match[1])])], init };
}

/** The file a script found in Studio goes to, the project's most specific folder for it. */
function fileFor(roots, script, holds, extension) {
  const root = roots.filter((each) => starts(script.names, each.names) && !SCRIPT_FILE.test(each.dir)).sort((a, b) => b.names.length - a.names.length)[0];
  if (!root) return undefined;
  const rest = script.names.slice(root.names.length).map(fileName);
  const suffix = { server: ".server", plugin: ".plugin", module: "", client: script.class === "LocalScript" && !STARTERS.has(script.names[0]) ? ".local" : ".client" }[script.kind];
  if (!rest.length || holds) return [root.dir, ...rest, `init${suffix}.${extension}`].join("/");
  return [root.dir, ...rest.slice(0, -1), `${rest.at(-1)}${suffix}.${extension}`].join("/");
}

async function readFiles(host, roots) {
  const scripts = new Map();
  const problems = [];
  const visit = async (folder) => {
    const entries = await readdir(path.join(host.project, folder), { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const file = `${folder}/${entry.name}`;
      if (entry.isDirectory()) await visit(file);
      else if (entry.isFile() && SCRIPT_FILE.test(entry.name)) await add(file);
    }
  };
  const add = async (file) => {
    if (scripts.size >= MAX_FILES) return;
    const script = scriptOf(roots, file);
    if (!script || scripts.get(key(script.names))?.file === file) return;
    const id = key(script.names);
    if (scripts.has(id)) return void problems.push(`${file} and ${scripts.get(id).file} are the same script (${dotted(script.names)}); keep one.`);
    const bytes = await readFile(path.join(host.project, file));
    if (bytes.length > MAX_BYTES) return void problems.push(`${file} is too long for a script.`);
    const raw = bytes.toString("utf8");
    const source = normal(raw);
    scripts.set(id, { ...script, id, source, hash: hash(source), crlf: raw.includes("\r\n") });
  };
  for (const root of roots) {
    const info = await lstat(path.join(host.project, root.dir)).catch(() => undefined);
    if (info?.isDirectory()) await visit(root.dir);
    else if (info?.isFile()) await add(root.dir);
  }
  return { scripts, problems };
}

/** Lua files under src/ that are in no folder the mapping knows. */
async function strays(host, roots) {
  const top = await readdir(path.join(host.project, "src"), { withFileTypes: true }).catch(() => []);
  return top.filter((entry) => !entry.name.startsWith(".") && (entry.isDirectory() ? !roots.some((root) => root.dir === `src/${entry.name}` || root.dir.startsWith(`src/${entry.name}/`)) : SCRIPT_FILE.test(entry.name) && !roots.some((root) => root.dir === "src" || root.dir === `src/${entry.name}`))).map((entry) => `src/${entry.name}${entry.isDirectory() ? "/" : ""}`);
}

async function readStudio(host, studio, roots) {
  const scripts = new Map();
  const twins = new Map();
  // Nested roots would list the same scripts twice; the outer one has them all.
  const outer = roots.map((root) => root.names).filter((names, index, all) => !all.some((other, at) => at !== index && starts(names, other) && (other.length < names.length || at < index)));
  for (let from = 0; from !== undefined; ) {
    const page = await luau(host, studio, "scan", { roots: outer, from });
    for (const [names, kind, className, value] of page.rows) {
      const id = key(names);
      // Two scripts in the same spot (or that differ only in case) can't both be the one file.
      const same = id.toLowerCase();
      if (twins.has(same)) {
        twins.set(same, twins.get(same) + 1);
        scripts.delete(id);
        for (const each of scripts.keys()) if (each.toLowerCase() === same) scripts.delete(each);
        continue;
      }
      twins.set(same, 1);
      scripts.set(id, { id, names, kind, class: className, hash: value });
    }
    from = page.next;
  }
  return { scripts, twins: [...twins].filter(([, count]) => count > 1).map(([id, count]) => ({ id, count })) };
}

// ── What changed ────────────────────────────────────────────────────────────────────────────────────────────────

const placeKey = (studio) => {
  const place = placeOf(studio);
  return place.placeId ? `place:${place.placeId}` : `file:${place.file}`;
};

/**
 * What's remembered of a script when both sides agree: `f` the file's hash, `s` Studio's, `k` its kind, and `old` what
 * Studio had before. A place that was closed without saving comes back with those: it's behind, not newer.
 */
const agreed = (was, f, s, k) => ({ f, s, k, old: [...new Set([was?.s, ...(was?.old ?? [])])].filter((each) => each && each !== s).slice(0, 12) });

/**
 * Compares the project's files with the scripts in Studio. Each script gets a state:
 * same · push (the file is newer) · pull (Studio is newer) · conflict (both changed, or never compared) · remove (its
 * file was deleted since the last sync, and Studio's is one this project had).
 */
export async function compare(host, studio) {
  const map = await mapping(host);
  const [files, place, remembered] = await Promise.all([readFiles(host, map.roots), readStudio(host, studio, map.roots), memory(host)]);
  const base = remembered.sync?.[placeKey(studio)] ?? {};
  const twins = new Set(place.twins.map((each) => each.id));
  const items = [];
  for (const id of new Set([...files.scripts.keys(), ...place.scripts.keys()])) {
    if (twins.has(id.toLowerCase())) continue;
    const file = files.scripts.get(id);
    const script = place.scripts.get(id);
    const was = base[id];
    const behind = Boolean(was && script && (was.old?.includes(script.hash) || (was.gone && script.hash === was.s)));
    let state;
    if (file && script) {
      const fileChanged = !was || was.gone || file.hash !== was.f || file.kind !== was.k;
      const studioChanged = !was || was.gone || script.hash !== was.s || script.kind !== was.k;
      if (file.hash === script.hash && file.kind === script.kind) state = "same";
      else if (!fileChanged && !studioChanged) state = "same";
      else if (behind) state = "push";
      else if (fileChanged && studioChanged) state = "conflict";
      else state = fileChanged ? "push" : "pull";
    } else if (file) state = "push";
    else state = behind || (was && script.hash === was.s && script.kind === was.k) ? "remove" : "pull";
    items.push({ id, names: (file ?? script).names, kind: (file ?? script).kind, state, file, script, isNew: !(file && script) });
  }
  const notes = [...files.problems];
  if (place.twins.length) notes.push(`${place.twins.reduce((sum, each) => sum + each.count, 0)} scripts in Studio share their name and parent with another, so they can't be files: ${place.twins.slice(0, 5).map((each) => each.id.replaceAll("/", ".")).join(", ")}${place.twins.length > 5 ? "…" : ""}.`);
  const odd = map.rojo ? [] : await strays(host, map.roots);
  if (odd.length) notes.push(`Not synced: ${odd.join(", ")}. Folders in src/ are named after services: ${SERVICES.join(", ")}.`);
  items.sort((a, b) => a.id.localeCompare(b.id));
  return { map, items, notes, files: files.scripts, place: place.scripts, base };
}

/** The file (there, or to be) of a compared script. */
export function fileOf(result, item) {
  if (item.file) return item.file.file;
  const holds = [...result.place.values()].some((other) => other.names.length > item.names.length && starts(other.names, item.names));
  const lua = [...result.files.values()].filter((each) => each.file.endsWith(".lua")).length;
  return fileFor(result.map.roots, item.script, holds, lua > result.files.size / 2 ? "lua" : "luau");
}

/** Only the scripts named in `only`: files, folders of them, or paths in the game. */
function chosen(result, only) {
  if (!only?.length) return result.items;
  const wanted = only.map((each) => each.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/$/, ""));
  const picked = result.items.filter((item) => {
    const file = fileOf(result, item);
    return wanted.some((want) => file === want || file?.startsWith(`${want}/`) || dotted(item.names) === want || dotted(item.names).startsWith(`${want}.`));
  });
  if (!picked.length) throw new Refusal(`No script matches ${only.join(", ")}. \`omg roblox diff\` lists them.`);
  return picked;
}

const record = (host, studio, change) =>
  remember(host, (value) => {
    const all = { ...value.sync };
    const place = { ...all[placeKey(studio)] };
    change(place);
    const gone = Object.keys(place).filter((id) => place[id].gone);
    for (const id of gone.slice(0, -300)) delete place[id];
    // The most recent place last, and only a few of them.
    delete all[placeKey(studio)];
    const kept = Object.entries(all).slice(-7);
    return { ...value, sync: Object.fromEntries([...kept, [placeKey(studio), place]]) };
  });

const settle = (place, items) => {
  for (const item of items) if (item.state === "same" && item.file && item.script) place[item.id] = agreed(place[item.id], item.file.hash, item.script.hash, item.kind);
};

/** Puts the files' changes into Studio. */
export async function push(host, studio, { only, force = false } = {}) {
  const result = await compare(host, studio);
  const items = chosen(result, only);
  const send = items.filter((item) => item.file && (item.state === "push" || (force && (item.state === "conflict" || item.state === "pull"))));
  const drop = items.filter((item) => item.state === "remove");
  const pushed = [];
  const failed = [];
  for (let at = 0; at < send.length; ) {
    const batch = [];
    for (let size = 0; at < send.length && (!batch.length || size + send[at].file.source.length <= BATCH) && batch.length < 200; at++) {
      size += send[at].file.source.length;
      batch.push(send[at]);
    }
    host.progress(`Pushing ${batch.length} script${batch.length === 1 ? "" : "s"} to Studio`, at / send.length);
    const { results } = await luau(host, studio, "write", { items: batch.map(({ file }) => ({ path: file.names, kind: file.kind, class: file.class, init: file.init, source: file.source })) }, { timeoutMs: 120_000 });
    batch.forEach((item, index) => {
      const answer = results[index];
      if (answer?.ok) pushed.push({ item, created: answer.created, hash: answer.hash, syntax: answer.syntax });
      else failed.push({ file: item.file.file, problem: answer?.problem ?? "Studio didn't say." });
    });
  }
  const removed = [];
  if (drop.length) {
    const { results } = await luau(host, studio, "remove", { items: drop.map((item) => ({ path: item.names, hash: item.script.hash })) });
    drop.forEach((item, index) => (results[index]?.ok ? removed.push(item) : failed.push({ file: dotted(item.names), problem: results[index]?.problem ?? "Studio didn't say." })));
  }
  await record(host, studio, (place) => {
    settle(place, result.items);
    for (const { item, hash: studioHash } of pushed) place[item.id] = agreed(place[item.id], item.file.hash, studioHash, item.file.kind);
    for (const item of removed) place[item.id] = { ...agreed(place[item.id], "", item.script.hash, item.script.kind), gone: true };
  });
  const syntax = pushed.filter((each) => each.syntax).map((each) => ({ file: each.item.file.file, line: Number(/:(\d+):/.exec(each.syntax)?.[1] ?? 0), message: each.syntax.replace(/^script:\d+:\s*/, "") }));
  return {
    pushed: pushed.map(({ item, created }) => ({ file: item.file.file, path: dotted(item.names), created })),
    removed: removed.map((item) => dotted(item.names)),
    failed,
    syntax,
    conflicts: force ? [] : items.filter((item) => item.state === "conflict").map((item) => ({ file: item.file.file, path: dotted(item.names) })),
    behind: force ? [] : items.filter((item) => item.state === "pull").map((item) => ({ file: fileOf(result, item), path: dotted(item.names) })),
    total: result.items.length,
    notes: result.notes,
  };
}

/** Sources from Studio by id, however long they are. */
export async function readSources(host, studio, items) {
  const sources = new Map();
  let queue = items.map((item) => ({ id: item.id, path: item.names, from: 0, text: "" }));
  while (queue.length) {
    const { parts } = await luau(host, studio, "read", { wanted: queue.slice(0, 200).map((each) => ({ path: each.path, from: each.from })) });
    if (!parts.length) throw new Error("Studio didn't answer with the scripts.");
    const again = [];
    parts.forEach((part, index) => {
      const each = queue[index];
      if (part.gone) return;
      each.text += part.text;
      if (part.next === undefined) sources.set(each.id, { source: each.text, hash: part.hash });
      else again.push({ ...each, from: part.next });
    });
    queue = [...again, ...queue.slice(parts.length)];
  }
  return sources;
}

/** Brings Studio's changes into the files. Files whose scripts are gone from Studio stay: a push puts those back. */
export async function pull(host, studio, { only, force = false } = {}) {
  const result = await compare(host, studio);
  const items = chosen(result, only);
  const fetch = items.filter((item) => item.script && (item.state === "pull" || (force && (item.state === "conflict" || item.state === "push" || item.state === "remove"))));
  if (fetch.length) host.progress(`Reading ${fetch.length} script${fetch.length === 1 ? "" : "s"} from Studio`);
  const sources = await readSources(host, studio, fetch);
  const pulled = [];
  const failed = [];
  for (const item of fetch) {
    const got = sources.get(item.id);
    const old = item.file;
    // A script that's another kind now needs another file name.
    const file = old && old.kind === item.script.kind ? old.file : fileOf(result, { ...item, file: undefined });
    if (!got) failed.push({ file: file ?? dotted(item.names), problem: "It's gone from Studio." });
    else if (!file) failed.push({ file: dotted(item.names), problem: "No folder in default.project.json is for it." });
    else {
      await home(host, result, item);
      await host.write(file, old?.crlf ? got.source.replaceAll("\n", "\r\n") : got.source);
      if (old && old.file !== file) await rm(path.join(host.project, old.file), { force: true });
      pulled.push({ item, file, created: !old, f: hash(got.source), s: got.hash });
    }
  }
  await record(host, studio, (place) => {
    settle(place, result.items);
    for (const each of pulled) place[each.item.id] = agreed(place[each.item.id], each.f, each.s, each.item.script.kind);
  });
  return {
    pulled: pulled.map(({ item, file, created }) => ({ file, path: dotted(item.names), created })),
    failed,
    conflicts: force ? [] : items.filter((item) => item.state === "conflict").map((item) => ({ file: item.file.file, path: dotted(item.names) })),
    ahead: force ? [] : items.filter((item) => item.state === "push").map((item) => ({ file: item.file.file, path: dotted(item.names) })),
    total: result.items.length,
    notes: result.notes,
  };
}

/** A script that gets its first child becomes the init file of a folder: Door.server.luau → Door/init.server.luau. */
async function home(host, result, item) {
  for (const parent of result.files.values()) {
    if (parent.init || parent.moved || parent.names.length >= item.names.length || !starts(item.names, parent.names)) continue;
    const match = SCRIPT_FILE.exec(path.posix.basename(parent.file));
    const folder = `${path.posix.dirname(parent.file)}/${match[1]}`;
    const next = `${folder}/init${match[2] ? `.${match[2]}` : ""}.${match[3]}`;
    await mkdir(path.join(host.project, folder), { recursive: true });
    await rename(path.join(host.project, parent.file), path.join(host.project, next));
    Object.assign(parent, { moved: true, init: true, file: next });
  }
}

/** Where a script that ran is in the project: errors name the copy of it that was running. */
export function locator(result) {
  const byPath = new Map(result.items.map((item) => [dotted(item.names), item]));
  return (running) => {
    const guesses = [
      running,
      running.replace(/^Players\.[^.]+\.PlayerScripts\./, "StarterPlayer.StarterPlayerScripts."),
      running.replace(/^Players\.[^.]+\.PlayerGui\./, "StarterGui."),
      running.replace(/^Players\.[^.]+\.(?:Backpack|StarterGear)\./, "StarterPack."),
      running.replace(/^Workspace\.[^.]+\./, "StarterPlayer.StarterCharacterScripts."),
    ];
    for (const guess of guesses) {
      const item = byPath.get(guess);
      if (item) return { path: guess, file: item.file?.file };
    }
    return undefined;
  };
}

// ── The difference, line by line ────────────────────────────────────────────────────────────────────────────────

/** A unified diff of two texts, or "" when they're the same. */
export function lineDiff(before, after, { context = 3, limit = 400 } = {}) {
  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  if (!x.length && !y.length) return "";
  const rows = [];
  if (x.length * y.length > 9_000_000) rows.push(...x.map((line) => ["-", line]), ...y.map((line) => ["+", line]));
  else {
    const width = y.length + 1;
    const common = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) common[i * width + j] = x[i] === y[j] ? common[(i + 1) * width + j + 1] + 1 : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) rows.push([" ", x[i++], j++]);
      else if (j >= y.length || (i < x.length && common[(i + 1) * width + j] >= common[i * width + j + 1])) rows.push(["-", x[i++]]);
      else rows.push(["+", y[j++]]);
    }
  }
  const all = [...a.slice(Math.max(0, start - context), start).map((line) => [" ", line]), ...rows, ...a.slice(a.length - end, a.length - end + context).map((line) => [" ", line])];
  // Long runs that are the same are left out.
  let atA = Math.max(0, start - context) + 1;
  let atB = atA;
  const keep = all.map(() => false);
  all.forEach(([mark], index) => {
    if (mark !== " ") for (let near = Math.max(0, index - context); near <= Math.min(all.length - 1, index + context); near++) keep[near] = true;
  });
  const out = [];
  let open = false;
  all.forEach(([mark, line], index) => {
    if (keep[index]) {
      if (!open) out.push(`@@ -${atA} +${atB} @@`);
      out.push(mark + line);
    }
    open = keep[index];
    if (mark !== "+") atA++;
    if (mark !== "-") atB++;
  });
  return out.length > limit ? `${out.slice(0, limit).join("\n")}\n… ${out.length - limit} more lines` : out.join("\n");
}

// The project's place: making one, and opening it in Studio.
import { lstat } from "node:fs/promises";
import path from "node:path";
import { INSTALL, Refusal, TURN_ON, memory, placeFiles, placeOf, remember, tool, wait, windows } from "./studio.mjs";

const value = (type, name, text) => `<${type} name="${name}">${text}</${type}>`;
const color = (name, r, g, b) => `<Color3 name="${name}"><R>${r}</R><G>${g}</G><B>${b}</B></Color3>`;
const vector = (name, x, y, z) => `<Vector3 name="${name}"><X>${x}</X><Y>${y}</Y><Z>${z}</Z></Vector3>`;
const frame = (x, y, z) => `<CoordinateFrame name="CFrame"><X>${x}</X><Y>${y}</Y><Z>${z}</Z><R00>1</R00><R01>0</R01><R02>0</R02><R10>0</R10><R11>1</R11><R12>0</R12><R20>0</R20><R21>0</R21><R22>1</R22></CoordinateFrame>`;
let referents = 0;
const item = (className, properties, children = "") => `<Item class="${className}" referent="OMG${++referents}"><Properties>${value("string", "Name", className)}${properties}</Properties>${children}</Item>`;
const named = (xml, name) => xml.replace(/<string name="Name">[^<]*/, `<string name="Name">${name}`);

/** A new place: a baseplate, a spawn and daylight, like Studio's own Baseplate, as an .rbxlx file. */
export function baseplate() {
  referents = 0;
  const flat = `${value("token", "TopSurface", 0)}${value("token", "BottomSurface", 0)}`;
  const plate = named(
    item("Part", `${value("bool", "Anchored", true)}${value("bool", "Locked", true)}${frame(0, -8, 0)}${vector("size", 2048, 16, 2048)}${value("Color3uint8", "Color3uint8", 0xff5b5b5b)}${flat}`, item("Texture", `${value("Content", "Texture", "<url>rbxassetid://6372755229</url>")}${color("Color3", 0, 0, 0)}${value("float", "Transparency", 0.8)}${value("float", "StudsPerTileU", 8)}${value("float", "StudsPerTileV", 8)}${value("token", "Face", 1)}`)),
    "Baseplate",
  );
  const spawn = item("SpawnLocation", `${value("bool", "Anchored", true)}${value("int", "Duration", 0)}${frame(0, 0.5, 0)}${vector("size", 12, 1, 12)}${value("Color3uint8", "Color3uint8", 0xffa3a2a5)}${flat}`, item("Decal", `${value("Content", "Texture", "<url>rbxasset://textures/SpawnLocation.png</url>")}${value("token", "Face", 1)}`));
  const light = item(
    "Lighting",
    `${color("Ambient", 0.275, 0.275, 0.275)}${color("OutdoorAmbient", 0.275, 0.275, 0.275)}${value("float", "Brightness", 2)}${value("float", "EnvironmentDiffuseScale", 1)}${value("float", "EnvironmentSpecularScale", 0.4)}${value("bool", "GlobalShadows", true)}${value("float", "ShadowSoftness", 0.2)}${value("string", "TimeOfDay", "14:30:00")}${value("float", "GeographicLatitude", 0)}${value("token", "Technology", 3)}`,
    `${item("Atmosphere", `${color("Color", 0.78, 0.78, 0.78)}${color("Decay", 0.416, 0.439, 0.49)}${value("float", "Density", 0.3)}${value("float", "Offset", 0.25)}`)}${item("Sky", "")}${item("BloomEffect", `${value("float", "Intensity", 1)}${value("float", "Size", 24)}${value("float", "Threshold", 2)}`)}${item("SunRaysEffect", `${value("float", "Intensity", 0.01)}${value("float", "Spread", 0.1)}`)}`,
  );
  return `<roblox version="4"><External>null</External><External>nil</External>${item("Workspace", value("bool", "FilteringEnabled", true), plate + spawn)}${light}</roblox>\n`;
}

/** The project folder's name, as a file name Studio shows as the place's name. */
const ownFile = (host) => `${path.basename(host.project).replace(/[<>:"/\\|?*]/g, "-") || "place"}.rbxlx`;

async function target(host, wanted) {
  if (wanted && /^\d{4,}$/.test(wanted)) return { placeId: wanted, name: `place ${wanted}` };
  if (wanted) {
    if (!/\.rbxlx?$/i.test(wanted)) throw new Refusal("Name a .rbxl or .rbxlx file of the project, or the id of a place on Roblox.");
    const file = path.resolve(host.project, wanted);
    if (!`${file}${path.sep}`.startsWith(`${host.project}${path.sep}`)) throw new Refusal("The place file has to be inside the project.");
    if (!(await lstat(file).catch(() => undefined))?.isFile()) throw new Refusal(`There's no ${wanted} in the project.`);
    return { path: file, file: path.basename(file), name: path.basename(file) };
  }
  const files = await placeFiles(host);
  const { place } = await memory(host);
  const file = place?.file && files.includes(place.file) ? place.file : place?.placeId ? undefined : files[0];
  if (file) return { path: path.join(host.project, file), file, name: file };
  if (place?.placeId) return place;
  return undefined;
}

const shows = (each, place) => each.open && (place.placeId ? each.placeId === place.placeId : path.basename(each.file ?? each.name) === place.file);

/** Opens the project's place, making a baseplate when it has none, and waits for Studio to be ready to work on it. */
export async function openPlace(host, wanted) {
  if (!(await host.which("studio"))) throw new Refusal(`Roblox Studio isn't on this computer. ${INSTALL}`, "missing");
  let place = await target(host, wanted);
  const created = !place;
  if (!place) {
    const file = ownFile(host);
    await host.write(file, baseplate());
    place = { path: path.join(host.project, file), file, name: file };
  }
  const link = (window) => remember(host, (known) => ({ ...known, place: window ? placeOf(window) : place.placeId ? { placeId: place.placeId, name: place.name } : { file: place.file, name: place.name } }));

  const server = await host.which("studio-mcp");
  // While the list fills up, this place may be open in a window that isn't back yet, and shouldn't be opened twice. A
  // file that was just made can't be: there, any free window will do.
  let list = server ? await windows(host, { enough: (all, fresh) => (all.length > 0 && !fresh) || all.some((each) => shows(each, place) || (created && !each.open)) }) : [];
  const already = list.find((each) => shows(each, place));
  if (already) {
    await link(already);
    return { window: already, place, created, already: true };
  }
  await link();
  const empty = list.find((each) => !each.open);
  if (empty) {
    host.progress(`Opening ${place.name}`);
    await tool(host, "open_place", { studio_id: empty.id, ...(place.placeId ? { place_id: Number(place.placeId) } : { file_path: place.path }) }, { timeoutMs: 180_000 });
  } else {
    host.progress("Starting Roblox Studio");
    await host.run("studio", place.path ? [place.path] : [], { background: true });
    if (!server) return { place, created };
  }
  let asked = Boolean(empty) || Boolean(place.path);
  const deadline = Date.now() + 100_000;
  while (Date.now() < deadline) {
    await wait(600, host.signal);
    list = await windows(host, { enough: () => true }).catch(() => []);
    const window = list.find((each) => shows(each, place));
    if (window) {
      await link(window);
      return { window, place, created };
    }
    const start = !asked && list.find((each) => !each.open);
    if (start) {
      asked = true;
      host.progress(`Opening ${place.name}`);
      await tool(host, "open_place", { studio_id: start.id, place_id: Number(place.placeId) }, { timeoutMs: 180_000 });
    }
  }
  return { place, created, hint: `Studio is starting, but it hasn't connected. ${TURN_ON}` };
}

/** Saves like Ctrl+S in Studio; never publishes. */
export async function savePlace(host, studio) {
  const { text, texts } = await tool(host, "save_place", { studio_id: studio.id }, { timeoutMs: 120_000 });
  let answer = {};
  for (const each of texts) {
    try {
      answer = JSON.parse(each);
    } catch {}
  }
  return { status: answer.status ?? "", message: answer.message ?? text, version: answer.version };
}

/** What Studio's start page lists: `recent`, `local`, `mine`, `shared` or `templates`. */
export async function startPage(host, window, source) {
  const { text } = await tool(host, "list_place", { studio_id: window.id, source, page_size: 24 }, { timeoutMs: 30_000 });
  const places = JSON.parse(text).results ?? [];
  return places.map((each) => ({ name: each.name ?? path.basename(each.file_path ?? ""), ...(each.place_id ? { placeId: String(each.place_id) } : {}), ...(each.file_path ? { file: each.file_path } : {}) }));
}


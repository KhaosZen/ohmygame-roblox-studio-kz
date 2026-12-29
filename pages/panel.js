// The Roblox Studio panel. Everything it shows comes from the plugin's entries: `roblox_panel` says which place is
// open, `roblox_view` is the viewport, `roblox_explore` and `_details` the Explorer, `_log` the output, `_diff` the
// scripts. Studio is only asked while the panel is on screen, and its own camera is only moved while someone drags.
import { bricks } from "./bricks.js";
import { glyph, icon } from "./glyphs.js";
import { escape, highlight } from "./highlight.js";
import { t } from "./text.js";

const $ = (id) => document.getElementById(id);
const app = $("app");
const stage = $("stage");
const scene = bricks($("bricks"));
const wide = matchMedia("(min-width: 860px) and (min-height: 520px)");
const TABS = ["explorer", "output", "scripts", "luau"];

const state = {
  /** What `roblox_panel` said last; undefined until it answers. */
  studio: undefined,
  problem: "",
  /** The window on show, when it isn't this project's own. */
  viewing: undefined,
  tab: "explorer",
  busy: "",
  notice: undefined,
  recent: undefined,
  /** Studio was started from here, but hasn't answered. */
  silent: false,
  startedAt: 0,
};

/** Runs an entry. That something can't be done right now (no place open, say) comes back as an answer; here it's an error. */
const ask = async (entry, input) => {
  const answer = await omg.call(`roblox_${entry}`, input);
  if (answer.data?.refused) throw new Error(answer.data.refused);
  return answer;
};
const call = async (entry, input) => (await ask(entry, input)).data;
const hidden = () => document.visibilityState === "hidden";

/** Draws `html` into an element, unless that's what it shows already (so nothing loses its focus or its place). */
const painted = new WeakMap();
function paint(element, html) {
  if (painted.get(element) === html) return false;
  painted.set(element, html);
  element.innerHTML = html;
  return true;
}

const current = () => {
  const { windows = [], linked } = state.studio ?? {};
  const open = windows.filter((each) => each.open);
  return open.find((each) => each.id === linked) ?? open.find((each) => each.id === state.viewing) ?? open[0];
};
const ready = () => state.studio?.state === "ready";
const live = () => Boolean(current());
const playing = () => current()?.mode === "play";
const shortName = (name) => String(name ?? "").replace(/\.rbxlx?$/i, "");

// ── Messages ────────────────────────────────────────────────────────────────────────────────────────────────────

let toastTimer;
function toast(text) {
  const element = $("toast");
  element.textContent = text;
  element.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove("on"), 2600);
}

async function send(item) {
  try {
    await omg.attach(item);
    toast(t("sent"));
  } catch (cause) {
    toast(t("noChat", { problem: cause.message }));
  }
}

/** Runs something a button asked for: one at a time, showing it's working and what went wrong. */
async function act(name, work) {
  if (state.busy) return;
  state.busy = name;
  draw();
  try {
    await work();
  } catch (cause) {
    state.notice = { text: cause.message, bad: true };
  }
  state.busy = "";
  draw();
}

// ── Which place ─────────────────────────────────────────────────────────────────────────────────────────────────

let checking = false;
let missed = 0;
let shownKey = "";
let pollTimer;

async function refresh() {
  if (checking) return;
  checking = true;
  try {
    const studio = await call("panel");
    // Windows find a server that just started one by one: until this project's had time to, nothing is said about it.
    if (studio.settling && !live()) {
      checking = false;
      return void setTimeout(refresh, 600);
    }
    // Windows can drop out of the list for a few seconds; the place on show stays until it's gone three times in a row.
    const window = current();
    missed = window && !studio.windows.some((each) => each.id === window.id && each.open) ? missed + 1 : 0;
    checking = false;
    if (missed && missed < 3) return void setTimeout(refresh, 900);
    missed = 0;
    state.studio = studio;
    state.problem = "";
  } catch (cause) {
    state.problem = cause.message;
  }
  checking = false;
  arrive();
}

function poll() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    if (!hidden() && !state.busy) await refresh();
    poll();
  }, 2500);
}

/** Starts over when another place, or another mode of the same one, is on show. */
function arrive() {
  const window = current();
  const key = window ? `${window.id} ${window.mode}` : "";
  if (window) state.silent = false;
  if (key !== shownKey) {
    const samePlace = shownKey.split(" ")[0] === window?.id;
    shownKey = key;
    view.camera = undefined;
    view.home = undefined;
    if (!samePlace) {
      view.image = undefined;
      Object.assign(tree, { open: undefined, selected: undefined, details: undefined, picked: [] });
      Object.assign(scripts, { rows: undefined, shown: undefined });
      Object.assign(log, { rows: [], ran: false, left: 0 });
    }
    if (window?.mode === "play") {
      state.startedAt ||= Date.now();
      Object.assign(log, { rows: [], ran: true, left: 0 });
      readLog();
    } else state.startedAt = 0;
    if (window) {
      look();
      explore();
      compareScripts();
    }
  }
  if (state.studio?.state === "start" && !state.recent) loadRecent();
  draw();
}

async function loadRecent() {
  state.recent = [];
  for (const source of ["recent", "mine"]) {
    const found = await call("places", { source }).catch(() => ({ places: [] }));
    const known = new Set(state.recent.map((each) => each.placeId));
    state.recent.push(...found.places.filter((each) => !known.has(each.placeId)));
    if (state.recent.length >= 6) break;
  }
  draw();
}

const openPlace = (place) =>
  act("open", async () => {
    state.notice = undefined;
    const opened = await call("open", place ? { place } : {});
    state.recent = undefined;
    state.silent = !opened.connected;
    await refresh();
  });

const link = (id) =>
  act("link", async () => {
    const window = state.studio.windows.find((each) => each.id === id);
    await call("link", { studio: id });
    await refresh();
    toast(t("linked", { name: shortName(window?.name) }));
    compareScripts();
  });

// ── The viewport ────────────────────────────────────────────────────────────────────────────────────────────────

/** `camera` is one someone turned to (undefined: as Studio shows it), `home` where Studio's own is. */
const view = { image: undefined, blank: false, camera: undefined, home: undefined, busy: false, again: undefined, timer: 0 };

const orbitOf = ({ from, pivot }) => {
  const [x, y, z] = from.map((value, axis) => value - pivot[axis]);
  const distance = Math.max(0.5, Math.hypot(x, y, z));
  return { pivot, distance, yaw: Math.atan2(x, z), pitch: Math.asin(Math.max(-1, Math.min(1, y / distance))) };
};
const pointsOf = ({ pivot, distance, yaw, pitch }) => ({
  from: [pivot[0] + distance * Math.cos(pitch) * Math.sin(yaw), pivot[1] + distance * Math.sin(pitch), pivot[2] + distance * Math.cos(pitch) * Math.cos(yaw)],
  at: pivot,
});

/** Takes a picture; while one is on its way, only the last thing asked for is taken next. */
async function look(options = {}) {
  const window = current();
  clearTimeout(view.timer);
  if (!window) return;
  if (view.busy) {
    view.again = options;
    return;
  }
  view.busy = true;
  const camera = view.camera;
  try {
    const answer = await call("view", { studio: window.id, mode: window.mode, ...(options.of ? { of: options.of } : camera ? pointsOf(camera) : { locate: !view.home }) });
    if (current()?.id === window.id && !(camera && !view.camera)) {
      view.blank = answer.blank;
      if (!answer.blank) await showFrame(answer.url);
      if (options.of && answer.camera) view.camera = orbitOf(answer.camera);
      else if (!camera && answer.camera) view.home = orbitOf(answer.camera);
    }
  } catch (cause) {
    if (options.of) toast(cause.message);
    // The place may be closed, or its playtest over.
    else setTimeout(refresh, 300);
  }
  view.busy = false;
  drawAxes();
  drawBars();
  if (view.again) {
    const next = view.again;
    view.again = undefined;
    look(next);
  } else keepLooking();
}

/** Studio's own view stays fresh. One that was turned here isn't: every picture of it moves Studio's camera a moment. */
function keepLooking() {
  clearTimeout(view.timer);
  if (hidden() || !live()) return;
  if (!view.camera) view.timer = setTimeout(look, playing() ? 400 : 2500);
  // In a playtest, a look around ends by itself.
  else if (playing() && !drag) view.timer = setTimeout(goHome, 5000);
}

function goHome() {
  view.camera = undefined;
  view.home = undefined;
  look();
}

async function showFrame(url) {
  const [frame, glow] = [$("frame"), $("glow")];
  const next = new Image();
  next.src = url;
  await next.decode().catch(() => {});
  frame.src = url;
  // The blur behind it needn't follow every frame.
  if (!view.image || !playing()) glow.src = url;
  view.image = url;
  app.classList.add("live");
  scene.stop();
}

let drag;
const turnable = () => view.camera ?? view.home;

function turn(change) {
  const from = turnable();
  if (!from) return;
  const next = { ...from, ...change(from) };
  next.pitch = Math.max(-1.45, Math.min(1.5, next.pitch));
  next.distance = Math.max(1.5, Math.min(6000, next.distance));
  view.camera = next;
  hintSeen();
  drawAxes();
  drawBars();
  look();
}

function slide(from, dx, dy) {
  // Along the screen, as far as the pointer went at the pivot's distance.
  const reach = (from.distance * 1.4) / Math.max(stage.clientHeight, 1);
  const right = [Math.cos(from.yaw), 0, -Math.sin(from.yaw)];
  const up = [-Math.sin(from.pitch) * Math.sin(from.yaw), Math.cos(from.pitch), -Math.sin(from.pitch) * Math.cos(from.yaw)];
  return { pivot: from.pivot.map((value, axis) => value - right[axis] * dx * reach + up[axis] * dy * reach) };
}

stage.addEventListener("pointerdown", (event) => {
  if (event.target.closest("button") || (event.button !== 0 && event.button !== 1 && event.button !== 2)) return;
  drag = { x: event.clientX, y: event.clientY, slide: event.shiftKey || event.button !== 0 };
  stage.setPointerCapture(event.pointerId);
});
stage.addEventListener("pointermove", (event) => {
  if (!drag) return;
  const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
  if (!dx && !dy) return;
  Object.assign(drag, { x: event.clientX, y: event.clientY });
  if (!view.image) scene.drag(dx, dy);
  else if (drag.slide) turn((from) => slide(from, dx, dy));
  else turn((from) => ({ yaw: from.yaw - dx * 0.0085, pitch: from.pitch + dy * 0.0065 }));
});
for (const type of ["pointerup", "pointercancel"])
  stage.addEventListener(type, () => {
    if (!drag) return;
    drag = undefined;
    scene.release();
    if (live() && !view.busy) keepLooking();
  });
stage.addEventListener("contextmenu", (event) => {
  if (view.image) event.preventDefault();
});
stage.addEventListener("dblclick", (event) => {
  if (!event.target.closest("button") && view.camera) goHome();
});
stage.addEventListener(
  "wheel",
  (event) => {
    // In a narrow dock the wheel scrolls the panel, until the viewport is the thing in use.
    if (!view.image || !(wide.matches || view.camera || document.activeElement === stage)) return;
    event.preventDefault();
    turn((from) => ({ distance: from.distance * Math.exp(Math.max(-120, Math.min(120, event.deltaY)) * 0.0022) }));
  },
  { passive: false },
);
stage.addEventListener("keydown", (event) => {
  if (event.target !== stage || !view.image) return;
  const moves = { ArrowLeft: { yaw: -0.16 }, ArrowRight: { yaw: 0.16 }, ArrowUp: { pitch: 0.12 }, ArrowDown: { pitch: -0.12 }, "+": { zoom: 0.85 }, "=": { zoom: 0.85 }, "-": { zoom: 1.18 } };
  const move = moves[event.key];
  if (event.key === "Escape" && view.camera) goHome();
  else if (move) {
    event.preventDefault();
    turn((from) => ({ yaw: from.yaw + (move.yaw ?? 0), pitch: from.pitch + (move.pitch ?? 0), distance: from.distance * (move.zoom ?? 1) }));
  }
});

let hinted = false;
function hintSeen() {
  if (hinted) return;
  hinted = true;
  $("hint").style.opacity = 0;
  void omg.store.set("hinted", true).catch(() => {});
}

/** Which way is which: X red, Y green, Z blue, as in Studio. */
function drawAxes() {
  const canvas = $("axes");
  const context = canvas.getContext("2d");
  const ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = canvas.height = 40 * ratio;
  context.scale(ratio, ratio);
  const camera = turnable();
  if (!camera) return;
  const { yaw, pitch } = camera;
  const axes = [
    ["#ff6b6b", [1, 0, 0]],
    ["#5dd879", [0, 1, 0]],
    ["#5aa9ff", [0, 0, 1]],
  ].map(([color, [x, y, z]]) => {
    const toward = z * Math.cos(yaw) + x * Math.sin(yaw);
    return { color, x: x * Math.cos(yaw) - z * Math.sin(yaw), y: y * Math.cos(pitch) - toward * Math.sin(pitch), near: toward * Math.cos(pitch) + y * Math.sin(pitch) };
  });
  context.lineCap = "round";
  for (const axis of axes.sort((a, b) => a.near - b.near)) {
    const [x, y] = [20 + axis.x * 13, 20 - axis.y * 13];
    context.globalAlpha = 0.72 + axis.near * 0.28;
    context.strokeStyle = context.fillStyle = axis.color;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(20, 20);
    context.lineTo(x, y);
    context.stroke();
    context.beginPath();
    context.arc(x, y, 3.2, 0, Math.PI * 2);
    context.fill();
  }
}

const picture = () => (view.image ? { name: `${shortName(current()?.name) || "Roblox"} ${playing() ? "playtest" : "viewport"}`, imageUrl: view.image } : null);

// ── Playing ─────────────────────────────────────────────────────────────────────────────────────────────────────

const startPlay = () =>
  act("start", async () => {
    const window = current();
    state.notice = undefined;
    state.startedAt = 0;
    const { pushed } = await call("start", { studio: window.id });
    const names = (list) => list.map((each) => each.file).slice(0, 3).join(", ");
    if (pushed?.problem) state.notice = { text: pushed.problem, bad: true };
    else if (pushed?.syntax.length) state.notice = { text: `${t("syntax", { n: pushed.syntax.length })}: ${pushed.syntax.slice(0, 2).map((each) => `${each.file}:${each.line} ${each.message}`).join("; ")}`, bad: true };
    else if (pushed?.conflicts.length) state.notice = { text: `${t("conflicts", { n: pushed.conflicts.length })}: ${names(pushed.conflicts)}`, tab: "scripts" };
    await refresh();
  });

const stopPlay = () =>
  act("stop", async () => {
    await readLog();
    await call("start", { studio: current().id, on: false });
    await refresh();
  });

const savePlace = () =>
  act("save", async () => {
    const { status, message } = await call("save");
    if (status === "Saved" || status === "NotNeeded") toast(t(status === "Saved" ? "saved" : "unsaved"));
    else state.notice = { text: message };
  });

// ── The Explorer ────────────────────────────────────────────────────────────────────────────────────────────────

const tree = { open: undefined, expanded: new Set(["Workspace"]), selected: undefined, details: undefined, picked: [], find: "", found: undefined, busy: false, again: false };
const side = () => (playing() ? "server" : "edit");

async function explore() {
  const window = current();
  if (!window) return;
  if (tree.busy) {
    tree.again = true;
    return;
  }
  tree.busy = true;
  try {
    const answer = await call("explore", { studio: window.id, side: side(), open: ["", ...tree.expanded].slice(0, 80), ...(tree.find ? { find: tree.find } : {}) });
    if (current()?.id === window.id) {
      tree.open = answer.open;
      tree.picked = answer.selected ?? [];
      tree.found = tree.find ? answer.found : undefined;
      for (const at of tree.expanded) if (!answer.open[at]) tree.expanded.delete(at);
    }
  } catch {}
  tree.busy = false;
  if (tree.again) {
    tree.again = false;
    explore();
  }
  drawExplorer();
}

async function select(at, { quiet = false } = {}) {
  const window = current();
  if (!quiet && tree.selected === at) {
    Object.assign(tree, { selected: undefined, details: undefined });
    return drawExplorer();
  }
  if (!quiet) Object.assign(tree, { selected: at, details: undefined });
  drawExplorer();
  try {
    const details = await call("details", { studio: window.id, path: at, side: side(), select: !quiet && !playing() });
    if (tree.selected === at) tree.details = details;
  } catch (cause) {
    if (tree.selected === at) tree.details = { problem: cause.message };
  }
  drawExplorer();
}

/** An instance as text for the chat. */
async function instanceItem(at) {
  const window = current();
  const each = tree.details?.path === at ? tree.details : await call("details", { studio: window.id, path: at, side: side() });
  return {
    name: each.name,
    text: [
      `Roblox instance ${each.path} (${each.class}) in “${window.name}”`,
      each.box ? `Box ${each.box[0]} studs around ${each.box[1]}` : "",
      `${each.children} children, ${each.descendants} descendants`,
      ...list(each.properties).map(([name, text]) => `${name} = ${text}`),
      ...list(each.attributes).map(([name, text]) => `attribute ${name} = ${text}`),
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000),
  };
}

/** Luau's empty table comes back as `{}` or `[]`. */
const list = (value) => (Array.isArray(value) ? value : Object.values(value ?? {}));
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const HOLDS = /^(Folder|Model|Actor|Configuration|WorldModel|ProceduralModel)$/;

function rowHtml([at, name, className, kids, kind], depth, label) {
  const open = tree.expanded.has(at) && kids > 0 && !label;
  const guides = Array.from({ length: depth }, (_, index) => `<i class="guide" style="--at:${index}"></i>`).join("");
  return `<div class="row${open ? " open" : ""}" role="treeitem" tabindex="${tree.selected === at ? 0 : -1}" aria-level="${depth + 1}"${kids ? ` aria-expanded="${open}"` : ""} aria-selected="${tree.selected === at}" data-at="${escape(at)}" style="--depth:${depth}">${guides}<span class="twist">${kids && !label ? icon("right") : ""}</span>${glyph(className, kind)}<span class="name">${escape(name)}${label ? `<small>${escape(label)}</small>` : ""}</span><span class="kids">${kids || ""}</span></div>`;
}

function branch(at, depth) {
  const node = tree.open[at || "game"];
  if (!node) return "";
  const rows = list(node.rows);
  if (at) rows.sort((a, b) => HOLDS.test(b[2]) - HOLDS.test(a[2]) || order.compare(a[1], b[1]));
  return (
    rows
      .map((row) => rowHtml(row, depth) + (tree.selected === row[0] ? cardHtml(depth) : "") + (tree.expanded.has(row[0]) && row[3] > 0 ? branch(row[0], depth + 1) : ""))
      .join("") + (node.more ? `<div class="row" style="--depth:${depth + 1}"><span class="name"><small>${t("more", { n: node.more })}</small></span></div>` : "")
  );
}

function valueHtml([name, text, kind]) {
  const color = kind === "Color3" && /^#[0-9A-F]{6}$/.test(text) ? `<span class="swatch" style="background:${text}"></span>` : "";
  return `<dt>${escape(name)}</dt><dd>${color}${escape(text)}</dd>`;
}

function cardHtml(depth) {
  const each = tree.details;
  if (!each) return `<div class="card" style="--depth:${depth}"><omg-progress label="${escape(t("explorer"))}"></omg-progress></div>`;
  if (each.problem) return `<div class="card" style="--depth:${depth}">${escape(t("noDetails"))}</div>`;
  const facts = [each.kind && each.lineCount !== undefined ? t("lines", { n: each.lineCount }) : "", each.children ? t("inside", { n: each.children }) : ""].filter(Boolean);
  const values = [...(each.box ? [[t("box"), each.box[0]]] : []), ...list(each.properties), ...list(each.attributes)];
  if (list(each.tags).length) values.push([t("tags"), list(each.tags).join(", ")]);
  return `<div class="card" style="--depth:${depth}">
    <header><b>${escape(each.class)}</b>${facts.map((fact) => `<span>${escape(fact)}</span>`).join("")}</header>
    ${values.length ? `<dl class="props">${values.map(valueHtml).join("")}</dl>` : ""}
    ${each.source ? `<pre class="code">${highlight(each.source)}</pre>` : ""}
    <footer>${each.kind ? "" : `<button class="mini" data-do="frame">${icon("look")}${t("frame")}</button>`}<button class="mini" data-do="send">${icon("chat")}${t("send")}</button></footer>
  </div>`;
}

function drawExplorer() {
  const pane = $("explorer");
  if (!pane.firstElementChild) {
    pane.innerHTML = `<div class="tool"><omg-input id="find" size="sm" type="search" placeholder="${escape(t("find"))}" aria-label="${escape(t("find"))}"></omg-input><button class="mini" data-do="refresh" aria-label="${escape(t("refresh"))}" title="${escape(t("refresh"))}">${icon("refresh")}</button></div><div id="picked"></div><div id="tree" role="tree" aria-label="${escape(t("explorer"))}"></div>`;
    let timer;
    $("find").addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        tree.find = $("find").value.trim();
        explore();
      }, 220);
    });
  }
  const outside = tree.picked.find(([at]) => at !== tree.selected);
  paint(
    $("picked"),
    outside
      ? `<div class="picked">${glyph(outside[1], outside[3])}<div title="${escape(outside[0])}"><small>${t("selected")}</small><b>${escape(outside[2])}</b></div><button class="mini" data-do="frame" data-at="${escape(outside[0])}" title="${escape(t("frame"))}" aria-label="${escape(t("frame"))}">${icon("look")}</button><button class="mini solid" data-do="send" data-at="${escape(outside[0])}">${icon("chat")}${t("send")}</button></div>`
      : "",
  );
  if (!tree.open) return void paint($("tree"), "");
  let html;
  if (tree.find && tree.found) {
    const rows = list(tree.found.rows);
    html = rows.length
      ? rows.map((row) => rowHtml(row, 0, row[0].includes(".") ? row[0].slice(0, row[0].lastIndexOf(".")) : "") + (tree.selected === row[0] ? cardHtml(0) : "")).join("") + (tree.found.more ? `<div class="row"><span class="name"><small>${t("more", { n: tree.found.more })}</small></span></div>` : "")
      : `<div class="empty"><p>${escape(t("nothingFound", { name: tree.find }))}</p></div>`;
  } else html = branch("", 0);
  const focused = document.activeElement?.dataset?.at;
  if (paint($("tree"), html)) {
    if (focused) $("tree").querySelector(`[data-at="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    if (!$("tree").querySelector('[tabindex="0"]')) $("tree").querySelector(".row")?.setAttribute("tabindex", "0");
  }
}

function toggle(at) {
  if (tree.expanded.has(at)) {
    tree.expanded.delete(at);
    drawExplorer();
  } else {
    tree.expanded.add(at);
    explore();
  }
}

const explorerPane = $("explorer");
explorerPane.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-do]");
  if (button) {
    const at = button.dataset.at ?? tree.selected;
    if (button.dataset.do === "refresh") explore();
    else if (button.dataset.do === "frame") look({ of: at });
    else send(await instanceItem(at).catch(() => ({ name: at, text: at })));
    return;
  }
  const row = event.target.closest(".row[data-at]");
  if (!row) return;
  if (event.target.closest(".twist") && row.hasAttribute("aria-expanded")) toggle(row.dataset.at);
  // The second click of a double one doesn't unpick what the first picked.
  else if (event.detail < 2) select(row.dataset.at);
});
explorerPane.addEventListener("dblclick", (event) => {
  const row = event.target.closest(".row[data-at]");
  if (!row || event.target.closest(".twist")) return;
  if (tree.selected !== row.dataset.at) select(row.dataset.at);
  look({ of: row.dataset.at });
});
explorerPane.addEventListener("keydown", (event) => {
  const row = event.target.closest?.(".row[data-at]");
  if (!row || event.target !== row) return;
  const rows = [...$("tree").querySelectorAll(".row[data-at]")];
  const index = rows.indexOf(row);
  const go = (to) => {
    if (!rows[to]) return;
    row.tabIndex = -1;
    rows[to].tabIndex = 0;
    rows[to].focus();
  };
  const open = row.getAttribute("aria-expanded");
  if (event.key === "ArrowDown") go(index + 1);
  else if (event.key === "ArrowUp") go(index - 1);
  else if (event.key === "ArrowRight" && open === "false") toggle(row.dataset.at);
  else if (event.key === "ArrowRight") go(index + 1);
  else if (event.key === "ArrowLeft" && open === "true") toggle(row.dataset.at);
  else if (event.key === "ArrowLeft") go(rows.findLastIndex((each, at) => at < index && Number(each.ariaLevel) < Number(row.ariaLevel)));
  else if (event.key === "Enter" || event.key === " ") select(row.dataset.at);
  else return;
  event.preventDefault();
});

// ── Output ──────────────────────────────────────────────────────────────────────────────────────────────────────

const log = { rows: [], left: 0, ran: false, since: 0, busy: false };
let logTimer;

async function readLog() {
  clearTimeout(logTimer);
  const window = current();
  if (!window || log.busy) return;
  log.busy = true;
  try {
    const answer = await call("log", { studio: window.id, mode: window.mode, linked: ready(), since: log.since });
    if (current()?.id === window.id && current().mode === window.mode) Object.assign(log, { rows: answer.rows, left: answer.left });
  } catch {}
  log.busy = false;
  drawOutput();
  drawTabs();
  if (playing() && !hidden()) logTimer = setTimeout(readLog, 1500);
}

/** Errors first: a warning is seldom what broke the game. */
const problems = () => ["error", "warning"].flatMap((level) => log.rows.filter((row) => row.level === level));
const spot = (at) => (at ? `${at.file ?? at.script}:${at.line}` : "");

function spotHtml(at) {
  const text = at.file ?? at.script;
  const cut = at.file ? text.lastIndexOf("/") + 1 : text.lastIndexOf(".") + 1;
  // It breaks after a slash or a dot rather than inside a name.
  return `<code><em>${escape(text.slice(0, cut)).replace(/([/.])/g, "$1<wbr>")}</em>${escape(text.slice(cut))}:${at.line}</code>`;
}

const problemText = (row) => [`${row.level === "error" ? "Error" : "Warning"} on the ${row.side} in a Roblox playtest of “${current()?.name ?? ""}”${row.count > 1 ? `, ${row.count} times` : ""}:`, `${row.at ? `${spot(row.at)}: ` : ""}${row.text}`, ...row.stack.map((at) => `  from ${spot(at)}${at.in ? ` in ${at.in}` : ""}`)].join("\n");

function drawOutput() {
  const pane = $("output");
  const rows = log.rows;
  const wrong = problems();
  if (!rows.length) return void paint(pane, log.ran ? `<div class="empty"><b>${t("quiet")}</b><p>${t("clean")}</p></div>` : `<div class="empty"><b>${t("quiet")}</b><p>${t("quietBody")}</p></div>`);
  const first = rows[0].time;
  const when = (time) => {
    const seconds = Math.max(0, time - first);
    return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
  };
  const cards = wrong
    .slice(0, 30)
    .map((row) => {
      const rest = row.stack.filter((at, index) => !(index === 0 && row.at && at.line === row.at.line));
      return `<div class="problem ${row.level}"><div class="where"><span class="at">${t(row.side)}</span>${row.at ? spotHtml(row.at) : "<code></code>"}<button class="mini" data-problem="${rows.indexOf(row)}" title="${escape(t("fix"))}" aria-label="${escape(t("fix"))}">${icon("chat")}</button></div><p>${escape(row.text)}${row.count > 1 ? ` <span class="count bad">×${row.count}</span>` : ""}</p>${rest.length ? `<div class="mono">${rest.map((at) => `↳ ${escape(spot(at))}${at.in ? ` ${escape(at.in)}` : ""}`).join("<br>")}</div>` : ""}</div>`;
    })
    .join("");
  const lines = rows.map((row) => `<div class="${row.level} ${row.side}"><time>${when(row.time)}</time><u></u><span>${escape(`${row.at ? `${spot(row.at)}: ` : ""}${row.text}`)}</span><s>${row.count > 1 ? `×${row.count}` : ""}</s></div>`).join("");
  const box = pane.querySelector(".console");
  const follow = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 24;
  const changed = paint(
    pane,
    `${wrong.length ? `<div class="legend" style="margin-top:0"><b>${t("problems")}</b>${wrong.length ? `<button class="mini" data-problem="all">${icon("chat")}${t("fixAll")}</button>` : ""}</div>${cards}` : log.ran ? `<p class="legend" style="margin-top:0">${t("clean")}</p>` : ""}<div class="legend"${wrong.length || log.ran ? "" : ' style="margin-top:0"'}><b>${t("everything")}</b>${rows.some((row) => row.side !== "edit") ? `<span><i></i>${t("server")}</span><span class="c"><i></i>${t("client")}</span>` : ""}<button class="mini" data-problem="clear">${t("clear")}</button></div><div class="console">${log.left ? `<div class="info"><time></time><i></i><span>${t("earlier", { n: log.left })}</span></div>` : ""}${lines}</div>`,
  );
  if (changed && follow) pane.querySelector(".console").scrollTop = 1e9;
}

$("output").addEventListener("click", (event) => {
  const which = event.target.closest("[data-problem]")?.dataset.problem;
  if (!which) return;
  if (which === "clear") {
    log.since = log.rows.at(-1)?.time ?? 0;
    Object.assign(log, { rows: [], left: 0 });
    drawOutput();
    drawTabs();
  } else if (which === "all") send({ name: t("problems"), text: problems().map(problemText).join("\n\n").slice(0, 2000) });
  else if (log.rows[which]) send({ name: spot(log.rows[which].at) || t("problems"), text: problemText(log.rows[which]).slice(0, 2000) });
});

// ── Scripts ─────────────────────────────────────────────────────────────────────────────────────────────────────

const scripts = { rows: undefined, notes: [], shown: undefined, diff: undefined, busy: false, at: 0 };
const WAYS = { push: "toStudio", pull: "toFile", conflict: "both", remove: "remove" };

async function compareScripts() {
  const window = current();
  if (!window || !ready() || scripts.busy) return;
  scripts.busy = true;
  try {
    const answer = await call("diff", { studio: window.id });
    if (current()?.id === window.id) Object.assign(scripts, { rows: answer.scripts, notes: answer.notes, problem: undefined, at: Date.now() });
  } catch (cause) {
    scripts.problem = cause.message;
  }
  scripts.busy = false;
  if (scripts.shown && !scripts.rows?.some((row) => row.file === scripts.shown && row.state !== "same")) scripts.shown = undefined;
  drawScripts();
  drawTabs();
}

const differing = (...states) => (scripts.rows ?? []).filter((row) => states.includes(row.state));

const move = (way, input, words) =>
  act(way, async () => {
    const answer = await call(way, input);
    const done = answer.pushed ?? answer.pulled;
    if (answer.failed?.length) state.notice = { text: answer.failed.map((each) => `${each.file}: ${each.problem}`).join("; "), bad: true };
    else if (answer.syntax?.length) state.notice = { text: `${t("syntax", { n: answer.syntax.length })}: ${answer.syntax.slice(0, 2).map((each) => `${each.file}:${each.line} ${each.message}`).join("; ")}`, bad: true };
    else {
      state.notice = undefined;
      toast(t(words, { n: done.length + (answer.removed?.length ?? 0) }));
    }
    scripts.shown = undefined;
    await compareScripts();
    explore();
  });

function diffHtml(text) {
  if (!text) return `<div class="diff"><span class="hunk">${t("noDiff")}</span></div>`;
  return `<pre class="diff">${text
    .split("\n")
    .map((line) => (line.startsWith("@@") ? `<span class="hunk">${escape(line)}</span>` : `<span class="${line[0] === "+" ? "add" : line[0] === "-" ? "del" : ""}">${escape(line[0] ?? " ")}${highlight(line.slice(1))}</span>`))
    .join("")}</pre>`;
}

function drawScripts() {
  const pane = $("scripts");
  if (!ready()) return void paint(pane, `<div class="empty"><b>${t("linkFirst")}</b><p>${t("linkFirstBody")}</p></div>`);
  if (!scripts.rows) return void paint(pane, scripts.problem ? `<div class="empty"><b>${escape(scripts.problem)}</b></div>` : `<div class="empty"><p>${t("comparing")}</p></div>`);
  const [out, back] = [differing("push", "remove"), differing("pull")];
  const button = (way, count, primary) => (count ? `<omg-button data-way="${way}" size="sm"${primary ? ' variant="primary"' : ""}${state.busy === way ? " busy" : ""}${state.busy && state.busy !== way ? " disabled" : ""}>${t(way, { n: count })}</omg-button>` : "");
  const row = (each) => {
    const cut = each.file.lastIndexOf("/") + 1;
    const open = scripts.shown === each.file;
    return `<div class="script ${each.state}"><button data-file="${escape(each.file)}" aria-expanded="${open}"><span class="way">${icon(WAYS[each.state])}</span><span class="file"><em>${escape(each.file.slice(0, cut))}</em>${escape(each.file.slice(cut))}</span></button>${open ? `${scripts.diff === undefined ? '<div class="diff"><omg-progress></omg-progress></div>' : diffHtml(scripts.diff)}${each.state === "conflict" ? `<div class="keep"><omg-button size="sm" data-keep="push">${t("keepFile")}</omg-button><omg-button size="sm" data-keep="pull">${t("keepStudio")}</omg-button></div>` : ""}` : ""}</div>`;
  };
  const groups = ["conflict", "push", "remove", "pull"].map((kind) => {
    const rows = differing(kind);
    return rows.length ? `<h2 class="group">${t(`state_${kind}`)}</h2>${rows.map(row).join("")}` : "";
  });
  const same = differing("same").length;
  const changed = scripts.rows.length - same;
  paint(
    pane,
    scripts.rows.length
      ? `${changed ? `<div class="tool">${button("push", out.length, true)}${button("pull", back.length, !out.length)}</div>` : ""}${groups.join("")}${same ? `<p class="group">${t("same", { n: same })}</p>` : ""}${!changed ? `<div>${scripts.rows.slice(0, 200).map((each) => `<div class="row">${glyph("", each.kind)}<span class="name">${escape(each.file)}</span></div>`).join("")}</div>` : ""}${scripts.notes.map((note) => `<p class="group" style="font-weight:400">${escape(note)}</p>`).join("")}`
      : `<div class="empty"><b>${t("noScripts")}</b><p>${t("noScriptsBody")}</p></div>`,
  );
}

$("scripts").addEventListener("click", async (event) => {
  const way = event.target.closest("[data-way]");
  if (way && !way.hasAttribute("disabled")) return void move(way.dataset.way, {}, way.dataset.way === "push" ? "pushed" : "pulled");
  const keep = event.target.closest("[data-keep]")?.dataset.keep;
  if (keep) return void move(keep, { only: [scripts.shown], force: true }, keep === "push" ? "pushed" : "pulled");
  const file = event.target.closest("[data-file]")?.dataset.file;
  if (!file) return;
  Object.assign(scripts, { shown: scripts.shown === file ? undefined : file, diff: undefined });
  drawScripts();
  if (!scripts.shown) return;
  const answer = await call("diff", { studio: current().id, file }).catch((cause) => ({ diff: cause.message }));
  if (scripts.shown === file) scripts.diff = answer.diff;
  drawScripts();
});

// ── Luau ────────────────────────────────────────────────────────────────────────────────────────────────────────

const SAMPLES = {
  sampleParts: 'local parts = {}\nfor _, each in workspace:GetDescendants() do\n\tif each:IsA("BasePart") then\n\t\tparts[each.Material.Name] = (parts[each.Material.Name] or 0) + 1\n\tend\nend\nreturn parts',
  sampleLoose: 'local loose = {}\nfor _, each in workspace:GetDescendants() do\n\tif each:IsA("BasePart") and not each.Anchored and not each:IsA("Terrain") then\n\t\ttable.insert(loose, each)\n\tend\nend\nreturn #loose, loose',
  sampleScripts: 'local found = {}\nfor _, each in game:GetDescendants() do\n\tif each:IsA("LuaSourceContainer") then\n\t\ttable.insert(found, { lines = #string.split(each.Source, "\\n"), at = each })\n\tend\nend\ntable.sort(found, function(a, b)\n\treturn a.lines > b.lines\nend)\nreturn table.move(found, 1, 10, 1, {})',
};
const luau = { code: SAMPLES.sampleParts, side: "edit", result: undefined };

function drawLuau() {
  const pane = $("luau");
  if (!pane.firstElementChild) {
    pane.innerHTML = `<div class="samples">${Object.keys(SAMPLES).map((key) => `<button class="mini solid" data-sample="${key}">${t(key)}</button>`).join("")}</div><div class="editor"><pre class="ink" aria-hidden="true"></pre><textarea id="code" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="${escape(t("luau"))}"></textarea></div><div class="foot"><p>${t("runHint")}</p><omg-segmented id="where" size="sm" aria-label="${escape(t("luau"))}" hidden></omg-segmented><omg-button id="run" variant="primary" size="sm">${t("run")}</omg-button></div><div class="result" id="result"></div>`;
    const code = $("code");
    const ink = pane.querySelector(".ink");
    const show = () => {
      // The coloured copy under the text is what gives the editor its height.
      ink.innerHTML = `${highlight(code.value)}\n`;
      luau.code = code.value;
    };
    code.value = luau.code;
    show();
    let timer;
    code.addEventListener("input", () => {
      show();
      clearTimeout(timer);
      timer = setTimeout(() => void omg.store.set("code", code.value.slice(0, 50_000)).catch(() => {}), 400);
    });
    code.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        runCode();
      } else if (event.key === "Tab" && !event.shiftKey && !event.altKey && !event.ctrlKey) {
        event.preventDefault();
        code.setRangeText("\t", code.selectionStart, code.selectionEnd, "end");
        code.dispatchEvent(new Event("input"));
      }
    });
    pane.addEventListener("click", (event) => {
      const sample = event.target.closest("[data-sample]")?.dataset.sample;
      if (sample) {
        code.value = SAMPLES[sample];
        code.dispatchEvent(new Event("input"));
      } else if (event.target.closest("#run")) runCode();
    });
    $("where").innerHTML = ["edit", "server", "client"].map((each) => `<option value="${each}">${t(each)}</option>`).join("");
    $("where").addEventListener("change", () => (luau.side = $("where").value));
  }
  $("where").hidden = !playing();
  if (!playing()) luau.side = "edit";
  $("run").toggleAttribute("busy", state.busy === "run");
  $("run").toggleAttribute("disabled", !ready() || Boolean(state.busy && state.busy !== "run"));
  const { result } = luau;
  $("result").className = `result${result?.bad ? " bad" : ""}`;
  paint($("result"), !ready() ? `<p class="group">${t("linkFirst")}.</p>` : result ? `<p class="label" style="margin-bottom:6px">${t("result")}</p><pre class="code" style="margin:0;max-height:none">${result.html}</pre>` : "");
}

const runCode = () => {
  if (!ready() || !luau.code.trim()) return;
  return act("run", async () => {
    try {
      const { text, data } = await ask("run", { code: luau.code, side: luau.side });
      const printed = data.printed.length ? `<span class="printed">${escape(data.printed.join("\n"))}</span>\n` : "";
      luau.result = data.ok ? { html: printed + (data.returned.length ? highlight(data.returned.join("\n")) : t("done")) } : { bad: true, html: escape(text) };
    } catch (cause) {
      luau.result = { bad: true, html: escape(cause.message) };
    }
    explore();
    compareScripts();
    look();
  });
};

// ── Drawing ─────────────────────────────────────────────────────────────────────────────────────────────────────

function drawSetup() {
  const { studio, problem, busy } = state;
  const button = (name, label, primary) => `<omg-button data-act="${name}"${primary ? ' variant="primary"' : ""}${busy === "open" ? " busy" : ""}>${escape(label)}</omg-button>`;
  const page = (title, body, actions = "", rest = "") => `<h1>${escape(title)}</h1><p class="lead">${escape(body)}</p>${actions ? `<div class="actions">${actions}</div>` : ""}${rest}`;
  if (!studio) return paint($("setup"), problem ? page(t("failed"), problem, button("retry", t("retry"))) : page(t("looking"), t("lookingBody")));
  const file = studio.files[0] ?? studio.place?.file;
  const known = studio.files[0] ?? (studio.place?.placeId ? studio.place.name : undefined);
  const opening = busy === "open" ? `<p class="lead" role="status">${t("opening")}</p>` : state.notice ? `<omg-banner tone="bad" role="alert">${escape(state.notice.text)}</omg-banner>` : state.silent ? `<omg-banner tone="warning" role="status">${t("silent")}</omg-banner>` : "";
  const help = `<omg-disclosure heading="${escape(t("unseen"))}"${state.silent ? " open" : ""}><ol class="steps">${t("unseenSteps").map((step) => `<li><span>${escape(step)}</span></li>`).join("")}</ol></omg-disclosure>`;
  if (studio.state === "missing") return paint($("setup"), page(t("missing"), t("missingBody"), button("copy", t("copyLink"), true)));
  if (studio.state === "old") return paint($("setup"), page(t("old"), t("oldBody"), button("open", t("openStudio"), true) + opening));
  const start = known ? page(t("openFile", { name: shortName(known) }), t("openFileBody"), button("open", t("openPlace"), true)) : page(t("make", { name: studio.project }), t("makeBody", { file: file ?? `${studio.project}.rbxlx` }), button("open", t("makePlace"), true));
  const recent = studio.state === "start" && state.recent?.length ? `<p class="label" style="margin-top:8px">${t("recent")}</p><div class="places">${state.recent.slice(0, 8).map((each) => `<button data-place="${escape(each.placeId)}"${busy ? " disabled" : ""}>${glyph("SpawnLocation")}<span>${escape(each.name)}</span></button>`).join("")}</div>` : "";
  paint($("setup"), start + opening + recent + (studio.state === "offline" ? help : ""));
}

$("setup").addEventListener("click", (event) => {
  const place = event.target.closest("[data-place]")?.dataset.place;
  if (place) return void openPlace(place);
  const name = event.target.closest("[data-act]")?.dataset.act;
  if (name === "retry") refresh();
  else if (name === "open") openPlace();
  else if (name === "copy") omg.copy("https://create.roblox.com").then(() => toast(t("copied")), (cause) => toast(cause.message));
});

function drawNotice() {
  const element = $("notice");
  const { studio, notice } = state;
  let html = "";
  let bad = false;
  if (notice) {
    bad = Boolean(notice.bad);
    html = `<p>${escape(notice.text)}</p>${notice.tab ? `<button class="mini solid" data-notice="${notice.tab}">${t("seeScripts")}</button>` : ""}<button class="mini" data-notice="close" aria-label="${escape(t("clear"))}">${icon("clear")}</button>`;
  } else if (live() && !ready()) {
    const window = current();
    const own = studio.place ? studio.place.name : studio.files[0];
    html = `<p>${escape(studio.place ? t("otherElsewhere", { place: shortName(own), name: shortName(window.name) }) : t("otherPlace", { name: shortName(window.name) }))}</p><span style="display:flex;flex-wrap:wrap;gap:6px"><button class="mini solid" data-notice="link">${t("link")}</button>${own ? `<button class="mini" data-notice="own">${escape(t("openOwn", { place: shortName(own) }))}</button>` : ""}</span>`;
  }
  element.hidden = !html || !live();
  element.classList.toggle("bad", bad);
  paint(element, html);
}

$("notice").addEventListener("click", (event) => {
  const name = event.target.closest("[data-notice]")?.dataset.notice;
  if (name === "link") link(current().id);
  else if (name === "own") openPlace();
  else if (name) {
    state.notice = undefined;
    if (name !== "close") state.tab = name;
    draw();
  }
});

function drawTabs() {
  const bad = problems().filter((row) => row.level === "error").reduce((sum, row) => sum + row.count, 0);
  const changed = (scripts.rows ?? []).filter((row) => row.state !== "same").length;
  const count = { output: bad, scripts: changed };
  const shown = activeTab();
  const tabs = $("tabs");
  const focused = tabs.contains(document.activeElement) ? document.activeElement.dataset.tab : undefined;
  if (
    paint(
      tabs,
      TABS.map((name) => `<button role="tab" data-tab="${name}" aria-selected="${name === shown}" aria-controls="${name}" tabindex="${name === shown ? 0 : -1}">${t(name)}${count[name] ? `<span class="count${name === "output" ? " bad" : ""}">${count[name] > 99 ? "99+" : count[name]}</span>` : ""}</button>`).join(""),
    ) &&
    focused
  )
    tabs.querySelector(`[data-tab="${focused}"]`)?.focus();
}

/** Beside a wide viewport the output has its own place, so its tab shows the Explorer. */
const activeTab = () => (wide.matches && state.tab === "output" ? "explorer" : state.tab);

function openTab(name) {
  state.tab = name;
  void omg.store.set("tab", name).catch(() => {});
  if (name === "explorer") explore();
  else if (name === "scripts") compareScripts();
  else if (name === "output" && !playing() && !log.rows.length) readLog();
  draw();
}
$("tabs").addEventListener("click", (event) => {
  const name = event.target.closest("[data-tab]")?.dataset.tab;
  if (name) openTab(name);
});
$("tabs").addEventListener("keydown", (event) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  const names = TABS.filter((name) => !(wide.matches && name === "output"));
  openTab(names[(names.indexOf(activeTab()) + step + names.length) % names.length]);
  $("tabs").querySelector('[aria-selected="true"]').focus();
});

const clock = () => {
  const seconds = Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

function drawBars() {
  const window = current();
  $("top").hidden = $("bottom").hidden = !window;
  $("blank").hidden = !window || !view.blank;
  if (!window) return;
  paint($("place"), `<i class="dot"></i><b>${escape(shortName(window.name))}</b><span>${t(playing() ? "playing" : "editing")}</span>${icon("down")}`);
  $("home").hidden = !view.camera;
  $("snap").toggleAttribute("disabled", !view.image);
  $("save").hidden = !ready() || playing();
  const { busy } = state;
  const label = busy === "start" ? t("starting") : busy === "stop" ? t("stopping") : playing() ? `${t("stop")} ${clock()}` : t("play");
  paint($("play"), `${icon(playing() ? "stop" : "play")}<span>${label}</span>`);
  $("play").setAttribute("aria-busy", busy === "start" || busy === "stop");
}

function draw() {
  const on = live();
  app.classList.toggle("ready", on);
  app.classList.toggle("playing", on && playing());
  app.classList.toggle("editing", on && !playing());
  app.classList.toggle("working", Boolean(state.busy) && state.busy !== "run");
  if (!on) {
    app.classList.remove("live");
    scene.start();
  }
  $("setup").hidden = on;
  $("tabs").hidden = !on;
  for (const name of TABS) $(name).hidden = !on || !(name === activeTab() || (name === "output" && wide.matches));
  if (on) {
    drawBars();
    drawTabs();
    drawExplorer();
    drawOutput();
    drawScripts();
    drawLuau();
  } else drawSetup();
  drawNotice();
  tell();
}

/** What a chat's agent reads about this panel with `omg panels`. */
function tell() {
  const window = current();
  const errors = problems().filter((row) => row.level === "error");
  const changed = (scripts.rows ?? []).filter((row) => row.state !== "same");
  const summary = !window ? `Roblox Studio: ${state.studio?.state ?? "not checked yet"}` : `Roblox Studio shows “${window.name}”${ready() ? "" : " (not linked to this project)"}, ${playing() ? "playing" : "editing"}${tree.selected ? `; ${tree.selected} is picked` : ""}${errors.length ? `; ${errors.length} errors in the output` : ""}${changed.length ? `; ${changed.length} scripts differ` : ""}`;
  omg.state(summary.slice(0, 500), {
    place: window?.name,
    linked: ready(),
    mode: window?.mode,
    selected: tree.selected,
    selectedInStudio: tree.picked.map(([at]) => at).slice(0, 10),
    errors: errors.slice(0, 10).map((row) => `${row.at ? `${spot(row.at)}: ` : ""}${row.text}`.slice(0, 300)),
    scripts: changed.slice(0, 30).map((row) => ({ file: row.file, state: row.state })),
  });
}

// ── Buttons on the stage ────────────────────────────────────────────────────────────────────────────────────────

const label = (id, name, text) => {
  const element = $(id);
  element.title = t(text);
  element.setAttribute("aria-label", t(text));
  element.innerHTML = icon(name);
};
label("home", "home", "home");
label("fit", "fit", "fit");
label("save", "save", "save");
$("snap").innerHTML = `${icon("chat")}<span>${t("send")}</span>`;
$("hint").textContent = t("hint");
$("blank").textContent = t("blank");
stage.setAttribute("aria-label", t("viewport"));

$("play").addEventListener("click", () => (playing() ? stopPlay() : startPlay()));
$("home").addEventListener("click", goHome);
$("fit").addEventListener("click", () => look({ of: "Workspace" }));
$("save").addEventListener("click", savePlace);
$("snap").addEventListener("click", () => {
  const item = picture();
  if (item) send(item);
});
$("place").addEventListener("click", () => {
  const { windows, linked, files, place } = state.studio;
  const box = $("place").getBoundingClientRect();
  const items = windows
    .filter((each) => each.open)
    .map((each) => ({
      label: `${each.id === current().id ? "✓ " : ""}${shortName(each.name)}`,
      onSelect: () => {
        if (each.id === linked) return;
        state.viewing = each.id;
        if (linked) link(each.id);
        else arrive();
      },
    }));
  if (!ready()) items.push({ label: t("link"), onSelect: () => link(current().id) });
  if (!linked && (files.length || place)) items.push({ label: t("openOwn", { place: shortName(place?.name ?? files[0]) }), onSelect: () => openPlace() });
  if (ready() && !playing()) items.push({ label: t("save"), onSelect: savePlace });
  omg.menu(box.left, box.bottom + 6, items);
});

omg.drag($("snap"), picture);
let pressed;
explorerPane.addEventListener("pointerdown", (event) => (pressed = event.target.closest(".row[data-at]")?.dataset.at), true);
omg.drag(explorerPane, () => (pressed ? { name: pressed, text: `Roblox instance ${pressed} in “${current()?.name ?? ""}”` } : null));

// ── Keeping up ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Someone came back, or a chat may have changed things: look again, but not more than once in a while. */
let caughtUp = 0;
async function catchUp(every = 4000) {
  if (hidden() || Date.now() - caughtUp < every) return;
  caughtUp = Date.now();
  await refresh();
  if (!live()) return;
  if (!view.camera || !playing()) look();
  explore();
  compareScripts();
}
document.addEventListener("visibilitychange", () => {
  if (hidden()) clearTimeout(view.timer);
  else {
    catchUp(1500);
    if (playing()) readLog();
  }
});
document.documentElement.addEventListener("pointerenter", () => catchUp(8000));
omg.subscribe(["chat.finished", "job.finished"], ({ type, data }) => {
  if (type === "chat.finished" || String(data?.entry ?? "").startsWith("roblox_")) setTimeout(() => catchUp(800), 150);
});
wide.addEventListener("change", draw);
setInterval(() => {
  if (playing() && !state.busy) drawBars();
}, 1000);

const kept = await Promise.all(["tab", "code", "hinted"].map((key) => omg.store.get(key).catch(() => null)));
if (TABS.includes(kept[0])) state.tab = kept[0];
if (typeof kept[1] === "string" && kept[1].trim()) luau.code = kept[1];
if (kept[2]) {
  hinted = true;
  $("hint").style.opacity = 0;
}
draw();
await refresh();
poll();

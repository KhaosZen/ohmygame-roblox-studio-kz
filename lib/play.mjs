// Playtests, what the game logged, and pictures of the viewport.
import { flatShare } from "./jpeg.mjs";
import { Refusal, StudioProblem, linkedWindow, luau, tool, wait } from "./studio.mjs";
import { compare, locator, push } from "./sync.mjs";

const LEVEL = { MessageOutput: "output", MessageInfo: "info", MessageWarning: "warning", MessageError: "error" };
const WHERE = /^([^\s:][^:\n]*):(\d+): ([\s\S]+)$/;
const STACK_LINE = /^(?:Script )?'?(.+?)'?, Line (\d+)(?: - (?:function )?(.+))?$/;
/** The player's own name says nothing about the game, and stays out of what's shown and sent to chat. */
const anonymous = (text) => text.replace(/\bPlayers\.[^.\s:]+\.(PlayerScripts|PlayerGui|Backpack|StarterGear)\b/g, "Players.LocalPlayer.$1");

/** Log rows as Studio has them (`[time, type, text]`) → one row per message, with its stack, repeats counted. */
export function fold(rows, side) {
  const out = [];
  let inStack = false;
  for (const [time, type, raw] of rows) {
    const text = raw.trimEnd();
    if (text === "Stack Begin") inStack = true;
    else if (text === "Stack End") inStack = false;
    else if (inStack) {
      const match = STACK_LINE.exec(text);
      const last = out.at(-1);
      if (match && last && last.stack.length < 20) last.stack.push({ script: match[1], line: Number(match[2]), ...(match[3] ? { in: match[3] } : {}) });
    } else {
      const level = LEVEL[type] ?? "output";
      const where = level === "error" ? WHERE.exec(text) : null;
      out.push({ time, side, level, text: where ? where[3] : text, ...(where ? { at: { script: where[1], line: Number(where[2]) } } : {}), stack: [], count: 1 });
    }
  }
  const same = (a, b) => a.level === b.level && a.text === b.text && a.at?.script === b.at?.script && a.at?.line === b.at?.line;
  const folded = [];
  for (const row of out) {
    const last = folded.at(-1);
    if (last && same(last, row)) Object.assign(last, { count: last.count + 1, time: row.time });
    else folded.push(row);
  }
  return folded;
}

/** What the running game's server and client (or, when nothing runs, the editor) logged after `since`. */
export async function logs(host, studio, { since = 0, limit = 300 } = {}) {
  const sides = studio.mode === "play" ? ["server", "client"] : ["edit"];
  const answers = await Promise.allSettled(sides.map((side) => luau(host, studio, "logs", { since, limit }, { target: side, timeoutMs: 20_000 })));
  if (answers.every((answer) => answer.status === "rejected")) throw answers[0].reason;
  const rows = answers.flatMap((answer, index) => (answer.status === "fulfilled" ? fold(answer.value.logs, sides[index]) : []));
  return { rows: rows.sort((a, b) => a.time - b.time), left: answers.reduce((sum, answer) => sum + (answer.value?.left ?? 0), 0) };
}

/** Says which project file and line each error is at, when the place is this project's (`linked`). */
export async function locate(host, studio, rows, linked) {
  const errors = rows.filter((row) => row.at || row.stack.length);
  if (errors.length && host.project && (linked ?? (await linkedWindow(host, [studio])))) {
    const find = await compare(host, studio).then(locator, () => undefined);
    if (find)
      for (const row of errors)
        for (const spot of [row.at, ...row.stack].filter(Boolean)) {
          const found = find(spot.script);
          if (found) Object.assign(spot, { script: found.path, ...(found.file ? { file: found.file } : {}) });
        }
  }
  for (const row of rows) {
    row.text = anonymous(row.text);
    for (const spot of [row.at, ...row.stack].filter(Boolean)) spot.script = anonymous(spot.script);
  }
  return rows;
}

const spotText = (spot) => `${spot.file ?? spot.script}:${spot.line}`;

export function rowText(row, { stack = true } = {}) {
  const head = `[${row.side}] ${row.level === "output" || row.level === "info" ? "" : `${row.level}: `}${row.at ? `${spotText(row.at)}: ` : ""}${row.text}${row.count > 1 ? ` (×${row.count})` : ""}`;
  const rest = stack ? row.stack.filter((spot, index) => !(index === 0 && row.at && spot.line === row.at.line)) : [];
  return [head, ...rest.map((spot) => `    from ${spotText(spot)}${spot.in ? ` in ${spot.in}` : ""}`)].join("\n");
}

/** Starts (or joins) a playtest, lets it run, and reports its errors; stops only what it started. */
export async function play(host, studio, { seconds = 5, keep = false, picture = true, sync = true } = {}) {
  const joined = studio.mode === "play";
  let pushed;
  if (sync && !joined && host.project) {
    // Like the web preview, a playtest runs what's in the project's files now.
    pushed = await push(host, studio).catch((cause) => ({ problem: cause.message }));
  }
  const running = { ...studio, mode: "play" };
  let started = joined;
  try {
    if (!joined) {
      host.progress("Starting the playtest", 0.1);
      await tool(host, "start_stop_play", { studio_id: studio.id, is_start: true }, { timeoutMs: 120_000 });
      started = true;
    }
    host.progress(`Playing for ${seconds} seconds`, 0.3);
    await wait(seconds * 1000, host.signal);
    host.progress("Reading what it logged", 0.8);
    const [found, image] = await Promise.all([logs(host, running), picture ? capture(host, running).catch((cause) => ({ problem: cause.message })) : undefined]);
    await locate(host, studio, found.rows);
    return { ...found, image, joined, kept: keep || joined, pushed };
  } finally {
    if (started && !joined && !keep) await stop(host, studio).catch(() => {});
  }
}

export const stop = (host, studio) => tool(host, "start_stop_play", { studio_id: studio.id, is_start: false }, { timeoutMs: 60_000 });

const number = (value) => Number(Number(value).toFixed(3));

export const MINIMIZED = "The picture is empty: Studio draws nothing while its window is minimized. It has to be restored (it may stay behind other windows); then take the picture again.";

/**
 * A picture of the viewport: as Studio shows it, from `camera` (`{ from, at }`), or framing the instance at `of`.
 * `blank` when there's nothing on it because Studio is minimized.
 */
export async function capture(host, studio, { camera, of } = {}) {
  const target = studio.mode === "play" ? "client" : "edit";
  let view = camera;
  if (of) {
    const framed = await luau(host, studio, "camera", { path: of }, { target });
    if (framed.problem) throw new Refusal(framed.problem);
    view = { from: framed.from, at: framed.pivot };
  }
  const { image } = await tool(host, "screen_capture", {
    studio_id: studio.id,
    datamodel_type: target === "client" ? "Client" : "Edit",
    capture_id: "ScreenCapture_1",
    ...(view ? { camera_position: view.from.map(number), look_at_position: view.at.map(number) } : {}),
  });
  if (!image) throw new StudioProblem("Studio gave no picture of the viewport.");
  const share = image.mimeType === "image/jpeg" ? flatShare(Buffer.from(image.data, "base64")) : undefined;
  return { ...image, camera: view, blank: share > 0.65 };
}

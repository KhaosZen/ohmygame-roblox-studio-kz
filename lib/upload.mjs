// Puts a file of the project on Roblox, on the account signed in to Studio, and hands back its asset id. Pictures go
// through Studio's own upload_image; models and sounds through Open Cloud, as Roblox's rbx-import-asset guide says.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import path from "node:path";
import { Refusal, StudioProblem, luau, memory, remember, tool, wait } from "./studio.mjs";

const TYPES = {
  ".png": "Image", ".jpg": "Image", ".jpeg": "Image", ".bmp": "Image", ".tga": "Image",
  ".glb": "Model", ".gltf": "Model", ".fbx": "Model", ".rbxm": "Model", ".rbxmx": "Model",
  ".mp3": "Audio", ".ogg": "Audio", ".wav": "Audio", ".flac": "Audio",
};
const MAX_BYTES = 20 * 1_048_576;
const FOLDER = "Studio only takes files from folders you allowed: Start Page › Background agents › Permissions › upload directories. Add this project's folder there, then try again.";

/** Serves one file on this computer for as long as Studio needs to fetch it. */
async function serving(bytes, name, use) {
  const token = createHash("sha256").update(`${Date.now()}${Math.random()}`).digest("hex").slice(0, 24);
  const server = createServer((request, response) => {
    if (!request.url?.startsWith(`/${token}/`)) return void response.writeHead(404).end();
    response.writeHead(200, { "content-type": /\.jpe?g$/i.test(name) ? "image/jpeg" : `image/${path.extname(name).slice(1).toLowerCase()}`, "content-length": bytes.length });
    response.end(request.method === "HEAD" ? undefined : bytes);
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  try {
    return await use(`http://127.0.0.1:${server.address().port}/${token}/${encodeURIComponent(name)}`);
  } finally {
    server.close();
    server.closeAllConnections?.();
  }
}

async function uploadImage(host, studio, bytes, file) {
  const { text } = await serving(bytes, path.basename(file), (url) => tool(host, "upload_image", { studio_id: studio.id, imagePaths: [url] }, { timeoutMs: 180_000 }));
  const id = /rbxassetid:\/\/(\d+)/.exec(text)?.[1] ?? /"(\d{6,})"/.exec(text)?.[1];
  if (!id) throw new StudioProblem(`Roblox didn't take the picture: ${text.slice(0, 400)}`);
  return id;
}

async function cloud(host, studio, args) {
  try {
    return (await tool(host, "open_cloud_invoke", { studio_id: studio.id, ...args }, { timeoutMs: 180_000 })).text;
  } catch (cause) {
    if (/approved|upload director|not been shared|local file access/i.test(cause.message)) throw new Refusal(`${FOLDER}\n${cause.message}`, "permission");
    if (/scope|not been granted|\b403\b/i.test(cause.message)) throw new Refusal(`Studio doesn't let agents upload yet: allow asset:read and asset:write under Start Page › Background agents › Permissions.\n${cause.message}`, "permission");
    throw cause;
  }
}

async function uploadAsset(host, studio, file, type, name) {
  const owner = await luau(host, studio, "owner");
  const request = { assetType: type, displayName: name, description: "Uploaded from OhMyGame", creationContext: { creator: owner.group ? { groupId: owner.group } : { userId: owner.user } } };
  const made = await cloud(host, studio, { method: "POST", endpoint: "/assets/v1/assets", body: JSON.stringify({ request }), files: [{ name: "fileContent", path: path.join(host.project, file) }], scopes: ["asset:read", "asset:write"] });
  const operation = /"operationId"\s*:\s*"([^"]+)"/.exec(made)?.[1] ?? /operations\/([\w-]+)/.exec(made)?.[1];
  if (!operation) throw new StudioProblem(`Roblox didn't take ${file}: ${made.slice(0, 400)}`);
  for (let tries = 0; tries < 40; tries++) {
    await wait(tries < 5 ? 1500 : 4000, host.signal);
    host.progress("Roblox is processing it", Math.min(0.9, 0.3 + tries / 40));
    const answer = await cloud(host, studio, { method: "GET", endpoint: `/assets/v1/operations/${operation}`, scopes: ["asset:read"] });
    if (!/"done"\s*:\s*true/.test(answer)) continue;
    const id = /"assetId"\s*:\s*"?(\d+)/.exec(answer)?.[1];
    if (!id) throw new StudioProblem(`Roblox couldn't process ${file}: ${answer.slice(0, 400)}`);
    return { id, review: /"moderationState"\s*:\s*"([^"]+)"/.exec(answer)?.[1]?.replace(/^MODERATION_STATE_/, "").toLowerCase() };
  }
  throw new Refusal(`Roblox is still processing ${file}. It will show up among your assets on create.roblox.com; don't upload it again.`, "wait");
}

/** Uploads `file` once: the same bytes sent again answer the id they got the first time. */
export async function upload(host, studio, { file, name, into }) {
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) throw new Refusal(`Roblox takes ${[...new Set(Object.keys(TYPES))].join(", ")} files, not ${path.extname(file) || "this one"}.`);
  const bytes = Buffer.from(
    await host.read(file).catch((cause) => {
      throw new Refusal(`${file} can't be read: ${cause.message}`);
    }),
  );
  if (bytes.length > MAX_BYTES) throw new Refusal(`${file} is over the 20 MB Roblox takes.`);
  const sum = createHash("sha256").update(bytes).digest("hex");
  const known = (await memory(host)).assets?.[sum];
  const title = (name || path.basename(file, path.extname(file))).slice(0, 50);
  let asset = known;
  if (!asset) {
    host.progress(`Uploading ${path.basename(file)}`, 0.2);
    asset = { type, ...(type === "Image" ? { id: await uploadImage(host, studio, bytes, file) } : await uploadAsset(host, studio, file, type, title)) };
    await remember(host, (value) => ({ ...value, assets: { ...value.assets, [sum]: asset } }));
  }
  if (into) await tool(host, "insert_asset", { studio_id: studio.id, datamodel_type: "Edit", assetId: asset.id, assetType: asset.type, assetName: title, parentPath: into.startsWith("game.") ? into : `game.${into}` }, { timeoutMs: 120_000 });
  return { ...asset, known: Boolean(known), into };
}

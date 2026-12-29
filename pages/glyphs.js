// Small drawings: what each kind of instance is, on a 16 grid, and the buttons' icons.
const line = (d) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`;
const solid = (d, opacity = 1) => `<path d="${d}" fill="currentColor"${opacity < 1 ? ` fill-opacity="${opacity}"` : ""}/>`;
const PAGE = "M4 1.750h5.200L12.500 5v9.250H4Z";

const SHAPES = {
  part: ["--hue-doc", solid("M8 1.800 13.700 5v6L8 14.200 2.300 11V5Z", 0.24) + line("M8 1.800 13.700 5v6L8 14.200 2.300 11V5ZM2.300 5 8 8.200 13.700 5M8 8.200v6")],
  model: ["--hue-model", solid("M2 8.500h5.200v5H2ZM8.800 8.500H14v5H8.800ZM5.400 2h5.200v5H5.400Z", 0.24) + line("M2 8.500h5.200v5H2ZM8.800 8.500H14v5H8.800ZM5.400 2h5.200v5H5.400Z")],
  folder: ["--hue-data", solid("M1.800 4h4.400l1.500 1.700h6.500v7.300H1.800Z", 0.26) + line("M1.800 4h4.400l1.500 1.700h6.500v7.300H1.800Z")],
  server: ["--brand", solid(PAGE, 0.2) + line(`${PAGE}M6.300 7.500h3.900M6.300 10.500h2.600`)],
  client: ["--hue-audio", solid(PAGE, 0.24) + line(`${PAGE}M6.300 7.500h3.900M6.300 10.500h2.600`)],
  module: ["--hue-model", solid(PAGE, 0.24) + line(`${PAGE}M6.300 7.500h3.900M6.300 10.500h2.600`)],
  world: ["--hue-audio", line("M14.200 8A6.200 6.200 0 1 1 1.800 8a6.200 6.200 0 0 1 12.400 0ZM1.800 8h12.400M8 1.800c4 4 4 8.400 0 12.400-4-4-4-8.400 0-12.400Z")],
  people: ["--hue-image", line("M8.500 5A2.300 2.300 0 1 1 3.900 5a2.300 2.300 0 0 1 4.600 0ZM2 13.500c0-5 8.400-5 8.400 0M10.800 3.100a2.200 2.200 0 0 1 0 3.900M12.300 9.600c1.200.7 1.900 2 1.900 3.900")],
  light: ["--hue-data", line("M10.500 8a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0ZM8 1.500v1.200M8 13.300v1.200M1.500 8h1.200M13.300 8h1.200M3.400 3.400l.900.900M11.700 11.700l.900.900M3.400 12.600l.900-.900M11.700 4.300l.900-.900")],
  store: ["--hue-code", solid("M2 2.500h12v4H2ZM2 9.500h12v4H2Z", 0.2) + line("M2 2.500h12v4H2ZM2 9.500h12v4H2ZM4.700 4.500h.010M4.700 11.500h.010")],
  gui: ["--hue-video", solid("M1.800 3h12.400v10H1.800Z", 0.2) + line("M1.800 3h12.400v10H1.800ZM1.800 6h12.400")],
  bag: ["--hue-image", line("M3 6.500c0-1.400 1-2.500 2.400-2.500h5.200C12 4 13 5.100 13 6.500v7.200H3ZM5.800 4c0-3 4.400-3 4.400 0M5.500 9.500h5")],
  person: ["--hue-image", line("M10.600 4.700a2.600 2.600 0 1 1-5.200 0 2.600 2.600 0 0 1 5.200 0ZM2.800 14c0-5.800 10.400-5.800 10.400 0")],
  sound: ["--hue-audio", line("M2 6v4h2.500L8 13V3L4.500 6ZM10.500 6c1.200 1.200 1.200 2.800 0 4M12.500 4c2.300 2.300 2.300 5.700 0 8")],
  chat: ["--hue-code", line("M2 3h12v8H7.500L4.500 13.500V11H2Z")],
  flag: ["--hue-danger", line("M3.500 14.500v-12.500h9l-2 3.200 2 3.300h-9")],
  swatch: ["--hue-video", solid("M2.200 2.200h5v5h-5ZM8.800 8.800h5v5h-5Z", 0.3) + line("M2.200 2.200h5v5h-5ZM8.800 2.200h5v5h-5ZM2.200 8.800h5v5h-5ZM8.800 8.800h5v5h-5Z")],
  bolt: ["--hue-warning", solid("M9 1.500 3.500 9H7.500L7 14.500 12.500 7H8.500Z", 0.24) + line("M9 1.500 3.500 9H7.500L7 14.500 12.500 7H8.500Z")],
  camera: ["--color-text-tertiary", line("M1.800 4.500h8.400v7H1.800ZM10.200 7l4-2v6l-4-2")],
  terrain: ["--hue-audio", solid("M1.500 13 6 5l3 5 1.700-2.500L14.500 13Z", 0.24) + line("M1.500 13 6 5l3 5 1.700-2.500L14.500 13Z")],
  spawn: ["--brand", line("M14 10.500c0 1.700-2.700 3-6 3s-6-1.300-6-3 2.700-3 6-3 6 1.300 6 3ZM8 10.500V2M5.500 4.500 8 2l2.500 2.500")],
  value: ["--hue-doc", line("M2 5.500 8.500 2 14 5l-6.500 3.500ZM2 5.500v5l5.500 3.500V8.500M14 5v5l-6.500 4")],
  spark: ["--hue-warning", line("M8 1.800c.5 4 2.200 5.700 6.200 6.200-4 .5-5.700 2.200-6.200 6.200-.5-4-2.200-5.700-6.200-6.200 4-.5 5.700-2.200 6.200-6.200Z")],
  image: ["--hue-image", line("M2 3h12v10H2ZM2 11l3.500-3.500 3 3L10.500 8.500 14 12M10.700 5.700h.010")],
  joint: ["--color-text-tertiary", line("M6.500 9.500l3-3M7 4.500 8.500 3a3 3 0 0 1 4.500 4.500L11.500 9M9 11.500 7.500 13A3 3 0 0 1 3 8.500L4.500 7")],
  other: ["--color-text-tertiary", line("M10.500 8a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0Z")],
};

const CLASS = {
  Workspace: "world", WorldModel: "world", Players: "people", Teams: "flag", Team: "flag", Lighting: "light", MaterialService: "swatch", MaterialVariant: "swatch", ReplicatedFirst: "store", ReplicatedStorage: "store",
  ServerScriptService: "store", ServerStorage: "store", StarterGui: "gui", StarterPack: "bag", Backpack: "bag", Tool: "bag", StarterPlayer: "person", StarterPlayerScripts: "folder", StarterCharacterScripts: "folder", SoundService: "sound",
  TextChatService: "chat", Folder: "folder", Configuration: "folder", Model: "model", Actor: "model", ProceduralModel: "model", Camera: "camera", Terrain: "terrain", SpawnLocation: "spawn", Humanoid: "person", Player: "person", HumanoidDescription: "person",
  Sound: "sound", SoundGroup: "sound", AudioPlayer: "sound", Sky: "image", Atmosphere: "spark", Decal: "image", Texture: "image", SurfaceAppearance: "swatch", RemoteEvent: "bolt", RemoteFunction: "bolt", UnreliableRemoteEvent: "bolt", BindableEvent: "bolt", BindableFunction: "bolt",
  ProximityPrompt: "spark", ClickDetector: "spark", Fire: "spark", Smoke: "spark", Sparkles: "spark", Beam: "spark", Trail: "spark", Attachment: "joint", Bone: "joint", Animation: "person", Animator: "person", Highlight: "spark",
};

export function shapeOf(className, kind) {
  if (kind) return kind === "plugin" ? "module" : kind;
  if (CLASS[className]) return CLASS[className];
  if (/Part$|^UnionOperation$|^NegateOperation$|Operation$|Seat$/.test(className)) return "part";
  if (/Value$/.test(className)) return "value";
  if (/Light$/.test(className)) return "light";
  if (/Gui$|Frame$|Label$|Button$|TextBox$|^UI/.test(className)) return "gui";
  if (/Constraint$|^Weld|Weld$|^Motor|Joint|Align|Velocity$|Force$/.test(className)) return "joint";
  if (/Effect$|Emitter$/.test(className)) return "spark";
  if (/^Audio/.test(className)) return "sound";
  return "other";
}

export const glyph = (className, kind) => {
  const [color, shape] = SHAPES[shapeOf(className, kind)];
  return `<svg class="glyph" viewBox="0 0 16 16" style="color:var(${color})" aria-hidden="true">${shape}</svg>`;
};

const ICONS = {
  play: solid("M4.500 2.300c0-.8.900-1.200 1.500-.8l7.700 5.600c.6.400.6 1.300 0 1.700L6 14.500c-.6.400-1.500 0-1.500-.800Z"),
  stop: solid("M4.800 3.300h6.400c.8 0 1.500.7 1.500 1.500v6.400c0 .8-.7 1.500-1.500 1.500H4.800c-.8 0-1.500-.7-1.500-1.500V4.800c0-.8.700-1.500 1.500-1.500Z"),
  down: line("M4.500 6.300 8 9.800l3.500-3.500"),
  right: line("M6.300 4.500 9.800 8l-3.500 3.500"),
  fit: line("M2 5.500V2h3.500M10.500 2H14v3.500M14 10.500V14h-3.500M5.500 14H2v-3.500M5.500 8 8 6.500 10.500 8 8 9.500Z"),
  home: line("M3 5.500A6 6 0 1 1 2 8.500M2.500 2v3.700h3.700"),
  chat: line("M2 3h12v8.200H8L4.700 14v-2.800H2ZM8 5v4M6 7h4"),
  save: line("M2.500 2.500h8.500l2.500 2.500v8.500h-11ZM5 2.500v3.500h5V2.500M5 13.500V9.500h6v4"),
  look: line("M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8ZM10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z"),
  refresh: line("M13.500 7A5.700 5.700 0 0 0 3 5.200M2.500 9A5.700 5.700 0 0 0 13 10.800M3 2v3.300h3.300M13 14v-3.300H9.700"),
  toStudio: line("M2.500 8h10.500M9 4l4 4-4 4"),
  toFile: line("M13.500 8H3M7 4 3 8l4 4"),
  both: line("M8 2.500 14.500 13.500h-13ZM8 6.500V10M8 11.800h.010"),
  remove: line("M3 8h10"),
  same: line("M3 8.500 6.500 12 13 4.500"),
  clear: line("M4 4l8 8M12 4l-8 8"),
};
export const icon = (name) => `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">${ICONS[name]}</svg>`;

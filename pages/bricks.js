// The scene on the stage until there's a viewport to show: a little builder climbing an endless tower of bricks.
// Drawn on a 2D canvas, back to front, with an orthographic camera that can be dragged around.
const PALETTE = {
  dark: { pads: ["#2f9bff", "#1f7fe0", "#58b1ff"], core: "#33506f", goal: "#ffcf3f", skin: "#ffcf3f", shirt: "#f2f7ff", legs: "#7cc0ff", shade: 0.3, glow: "rgba(47,155,255,0.20)", shadow: "rgba(0,0,0,0.38)" },
  light: { pads: ["#2b8df2", "#0b6fe0", "#5aabf7"], core: "#b9cfe6", goal: "#ffc021", skin: "#ffc42e", shirt: "#ffffff", legs: "#0a5cba", shade: 0.2, glow: "rgba(11,111,224,0.12)", shadow: "rgba(10,40,80,0.26)" },
};
const STEP = (Math.PI * 2) / 7;
const RISE = 1.55;
const RADIUS = 4.6;
const HOP = 0.62;

const shadeOf = (hex, amount) => {
  const value = Number.parseInt(hex.slice(1), 16);
  const part = (shift) => {
    const channel = (value >> shift) & 255;
    return Math.round(amount < 0 ? channel * (1 + amount) : channel + (255 - channel) * amount);
  };
  return `rgb(${part(16)},${part(8)},${part(0)})`;
};
const ease = (x) => x * x * (3 - 2 * x);

export function bricks(canvas) {
  const context = canvas.getContext("2d");
  const colors = PALETTE[document.documentElement.dataset.appearance === "light" ? "light" : "dark"];
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let width = 0;
  let height = 0;
  let turn = 0;
  let tilt = 0;
  let running = false;
  let frame = 0;
  let clock = 2.4;
  let last = 0;

  function draw() {
    const scale = Math.min(width / 15, height / 13.5);
    const hop = Math.floor(clock / HOP);
    const part = ease(Math.min(1, Math.max(0, (clock / HOP - hop) * 1.25 - 0.12)));
    const along = hop + part;
    const yaw = -along * STEP + 0.62 + turn;
    const pitch = Math.min(1.1, Math.max(0.12, 0.5 + tilt));
    const [sinYaw, cosYaw, sinPitch, cosPitch] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
    const eye = along * RISE + 0.9;
    // World → screen: x right, y down, and how near it is.
    const project = (x, y, z) => {
      const across = x * cosYaw + z * sinYaw;
      const toward = z * cosYaw - x * sinYaw;
      const up = y - eye;
      return [width / 2 + across * scale, height * 0.53 - (up * cosPitch - toward * sinPitch) * scale, toward * cosPitch + up * sinPitch];
    };
    const polygon = (points, fill) => {
      context.beginPath();
      points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
      context.closePath();
      context.fillStyle = fill;
      context.strokeStyle = fill;
      context.lineWidth = 0.8;
      context.fill();
      context.stroke();
    };
    /** A box around (x, y, z), turned by `angle`; `studs` across its top. */
    const box = (x, y, z, w, h, d, angle, color, studs = 0) => {
      const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
      const at = (a, b, c) => project(x + a * w * cos + c * d * sin, y + b * h, z - a * w * sin + c * d * cos);
      const sides = [
        { points: [[-1, 1], [1, 1]], normal: [sin, cos] },
        { points: [[1, 1], [1, -1]], normal: [cos, -sin] },
        { points: [[1, -1], [-1, -1]], normal: [-sin, -cos] },
        { points: [[-1, -1], [-1, 1]], normal: [-cos, sin] },
      ];
      for (const { points, normal } of sides) {
        const facing = normal[1] * cosYaw - normal[0] * sinYaw;
        if (facing <= 0.001) continue;
        const light = normal[0] * cosYaw + normal[1] * sinYaw;
        const [a, b] = points;
        polygon([at(a[0] / 2, -0.5, a[1] / 2), at(b[0] / 2, -0.5, b[1] / 2), at(b[0] / 2, 0.5, b[1] / 2), at(a[0] / 2, 0.5, a[1] / 2)], shadeOf(color, -colors.shade - 0.16 * light));
      }
      polygon([at(-0.5, 0.5, -0.5), at(0.5, 0.5, -0.5), at(0.5, 0.5, 0.5), at(-0.5, 0.5, 0.5)], shadeOf(color, 0.1));
      if (!studs) return;
      const radius = (Math.min(w, d) / studs) * 0.3 * scale;
      const list = [];
      for (let i = 0; i < studs; i++) for (let j = 0; j < studs; j++) list.push(at((i + 0.5) / studs - 0.5, 0.5, (j + 0.5) / studs - 0.5));
      list.sort((a, b) => a[1] - b[1]);
      const lift = 0.17 * cosPitch * scale;
      for (const [cx, cy] of list) {
        context.fillStyle = shadeOf(color, -colors.shade * 0.72);
        context.beginPath();
        context.ellipse(cx, cy, radius, radius * sinPitch, 0, 0, Math.PI);
        context.ellipse(cx, cy - lift, radius, radius * sinPitch, 0, Math.PI, 0);
        context.fill();
        context.fillStyle = shadeOf(color, 0.24);
        context.beginPath();
        context.ellipse(cx, cy - lift, radius, radius * sinPitch, 0, 0, Math.PI * 2);
        context.fill();
      }
    };

    context.clearRect(0, 0, width, height);
    const things = [];
    const pad = (index) => ({ x: Math.sin(index * STEP) * RADIUS, z: Math.cos(index * STEP) * RADIUS, y: index * RISE });
    for (let index = hop - 8; index <= hop + 9; index++) {
      const { x, y, z } = pad(index);
      // Pads above snap into place as the builder climbs, and those below drop away.
      const age = along - index;
      const come = ease(Math.min(1, Math.max(0, (age + 5.6) / 1.1)));
      const go = Math.max(0, age - 3.6);
      const size = come * Math.max(0, 1 - go / 2.4);
      if (size < 0.02) continue;
      const press = index === hop ? Math.sin(Math.min(1, (clock / HOP - hop) * 3) * Math.PI) * 0.12 : 0;
      const top = y + (1 - come) * 1.6 - go * go * 0.3 - press;
      const kind = ((index % 6) + 6) % 6;
      things.push({ near: project(x, top, z)[2], draw: () => box(x, top - 0.36 * size, z, 2.7 * size, 0.72 * size, 2.7 * size, index * STEP, kind === 0 ? colors.goal : colors.pads[kind % 3], 3) });
    }
    const floor = Math.floor((eye - 13) / 1.5);
    for (let level = floor; level < floor + 19; level++) {
      const y = level * 1.5;
      things.push({ near: project(0, y, 0)[2], draw: () => box(0, y + 0.75, 0, 2.3, 1.46, 2.3, level * 0.42, shadeHex(colors.core, level % 2 ? 0.07 : 0), 2) });
    }

    const from = pad(hop);
    const to = pad(hop + 1);
    const flight = Math.sin(part * Math.PI);
    const x = from.x + (to.x - from.x) * part;
    const z = from.z + (to.z - from.z) * part;
    const y = from.y + (to.y - from.y) * part + flight * 1.5;
    const heading = Math.atan2(to.x - from.x, to.z - from.z);
    const [side, ahead] = [[Math.cos(heading), -Math.sin(heading)], [Math.sin(heading), Math.cos(heading)]];
    const big = 1.42;
    const limb = (across, forward, up, w, h, d, color) => box(x + (side[0] * across + ahead[0] * forward) * big, y + up * big, z + (side[1] * across + ahead[1] * forward) * big, w * big, h * big, d * big, heading, color);
    things.push({
      near: project(x, y + 0.6, z)[2] + 1.4,
      draw: () => {
        const ground = part < 0.5 ? from : to;
        const [sx, sy] = project(x, ground.y + 0.02, z);
        context.fillStyle = colors.shadow;
        // Only where there's a pad to fall on.
        context.globalAlpha = Math.max(0, 0.9 - flight * 0.4 - Math.hypot(x - ground.x, z - ground.z) * 0.55);
        context.beginPath();
        context.ellipse(sx, sy, scale * 0.8, scale * 0.8 * sinPitch, 0, 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 1;
        const swing = flight * 0.24;
        const parts = [
          { near: -swing, draw: () => limb(-0.24, -swing, 0.38, 0.42, 0.76, 0.42, colors.legs) },
          { near: swing, draw: () => limb(0.24, swing, 0.38 + swing * 0.5, 0.42, 0.76, 0.42, colors.legs) },
          { near: 0, draw: () => limb(0, 0, 1.18, 0.96, 0.84, 0.5, colors.shirt) },
          { near: 0.01, draw: () => limb(-0.68, swing * 0.7, 1.2 + flight * 0.36, 0.34, 0.78, 0.4, colors.skin) },
          { near: 0.02, draw: () => limb(0.68, -swing * 0.4, 1.2 + flight * 0.36, 0.34, 0.78, 0.4, colors.skin) },
          { near: 9, draw: () => limb(0, 0, 1.94, 0.62, 0.62, 0.6, colors.skin) },
        ];
        const depth = ahead[1] * cosYaw - ahead[0] * sinYaw;
        parts.sort((a, b) => a.near * Math.sign(depth || 1) - b.near * Math.sign(depth || 1));
        for (const each of parts.filter((one) => one.near !== 9)) each.draw();
        parts.find((one) => one.near === 9).draw();
      },
    });
    things.sort((a, b) => a.near - b.near);
    for (const each of things) each.draw();

    // The tower fades out above and below; a glow goes behind it all.
    context.globalCompositeOperation = "destination-out";
    const fade = context.createLinearGradient(0, 0, 0, height);
    for (const [at, alpha] of [[0, 1], [0.2, 0], [0.84, 0], [1, 1]]) fade.addColorStop(at, `rgba(0,0,0,${alpha})`);
    context.fillStyle = fade;
    context.fillRect(0, 0, width, height);
    context.globalCompositeOperation = "destination-over";
    const glow = context.createRadialGradient(width / 2, height * 0.5, 0, width / 2, height * 0.5, Math.max(width, height) * 0.62);
    glow.addColorStop(0, colors.glow);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);
    context.globalCompositeOperation = "source-over";
  }

  function tick(now) {
    if (!running) return;
    clock += Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!dragging) {
      turn *= 0.97;
      tilt *= 0.97;
    }
    draw();
    frame = requestAnimationFrame(tick);
  }

  let dragging = false;
  new ResizeObserver(() => {
    const ratio = Math.min(2, devicePixelRatio || 1);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (width && height) draw();
  }).observe(canvas);

  return {
    start() {
      if (running) return;
      if (still) return void draw();
      running = true;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    },
    stop() {
      running = false;
      cancelAnimationFrame(frame);
    },
    drag(dx, dy) {
      dragging = true;
      turn += dx * 0.01;
      tilt += dy * 0.006;
      if (still) draw();
    },
    release() {
      dragging = false;
    },
  };
}

/** `shadeOf`, answered as hex so it can be shaded again. */
function shadeHex(hex, amount) {
  const [r, g, b] = shadeOf(hex, amount).match(/\d+/g).map(Number);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

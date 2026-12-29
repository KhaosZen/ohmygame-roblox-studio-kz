// Studio draws nothing while its window is minimized, yet still answers with a picture: the interface over one flat
// colour. That's told from the average colour of the JPEG's 8×8 blocks, which can be read without decoding the rest.

function tables(bytes) {
  const huffman = {};
  const quant = {};
  let frame;
  for (let at = 2; at < bytes.length; ) {
    const marker = bytes[at + 1];
    const length = bytes.readUInt16BE(at + 2);
    const body = bytes.subarray(at + 4, at + 2 + length);
    if (marker === 0xdb) for (let i = 0; i < body.length; ) (quant[body[i] & 15] = body[i] >> 4 ? body.readUInt16BE(i + 1) : body[i + 1]), (i += body[i] >> 4 ? 129 : 65);
    else if (marker === 0xc0 || marker === 0xc1) frame = { height: body.readUInt16BE(1), width: body.readUInt16BE(3), parts: Array.from({ length: body[5] }, (_, i) => ({ id: body[6 + i * 3], across: body[7 + i * 3] >> 4, down: body[7 + i * 3] & 15, quant: body[8 + i * 3] })) };
    else if (marker === 0xc4)
      for (let i = 0; i < body.length; ) {
        // Codes by "length and bits", as one number with a leading 1.
        const codes = new Map();
        let code = 0;
        let symbol = i + 17;
        for (let bits = 1; bits <= 16; bits++, code <<= 1) for (let n = 0; n < body[i + bits]; n++) codes.set((1 << bits) | code++, body[symbol++]);
        huffman[body[i]] = codes;
        i = symbol;
      }
    else if (marker === 0xda) {
      for (let i = 0; i < body[0]; i++) Object.assign(frame.parts.find((part) => part.id === body[1 + i * 2]), { dc: huffman[body[2 + i * 2] >> 4], ac: huffman[16 | (body[2 + i * 2] & 15)] });
      return { ...frame, quant, scan: at + 2 + length };
    }
    at += 2 + length;
  }
  return undefined;
}

/** How much of a baseline JPEG is its most common colour, 0 to 1; undefined for anything it can't read. */
export function flatShare(bytes) {
  const head = bytes[0] === 0xff && bytes[1] === 0xd8 ? tables(bytes) : undefined;
  if (!head) return undefined;
  let at = head.scan;
  let hold = 0;
  let held = 0;
  const bit = () => {
    if (!held) {
      hold = bytes[at++];
      if (hold === undefined) throw new Error("cut off");
      // 0xFF is followed by a 0 that isn't data.
      if (hold === 0xff) at++;
      held = 8;
    }
    return (hold >> --held) & 1;
  };
  const symbol = (codes) => {
    for (let code = 1, bits = 0; bits < 16; bits++) {
      code = (code << 1) | bit();
      const found = codes.get(code);
      if (found !== undefined) return found;
    }
    throw new Error("not a code");
  };
  const amount = (bits) => {
    let value = 0;
    for (let i = 0; i < bits; i++) value = (value << 1) | bit();
    return bits && value < 1 << (bits - 1) ? value - (1 << bits) + 1 : value;
  };
  const widest = Math.max(...head.parts.map((part) => part.across));
  const tallest = Math.max(...head.parts.map((part) => part.down));
  const units = Math.ceil(head.width / (8 * widest)) * Math.ceil(head.height / (8 * tallest));
  const seen = new Map();
  let total = 0;
  try {
    for (const part of head.parts) part.last = 0;
    for (let unit = 0; unit < units; unit++) {
      const averages = [];
      for (const part of head.parts)
        for (let block = 0; block < part.across * part.down; block++) {
          part.last += amount(symbol(part.dc));
          let detail = 0;
          for (let i = 1; i < 64; i++) {
            const next = symbol(part.ac);
            if (next === 0) break;
            if (next === 0xf0) i += 15;
            else {
              i += next >> 4;
              amount(next & 15);
              detail++;
            }
          }
          averages.push(detail ? `~${unit}` : Math.round((part.last * head.quant[part.quant]) / 16));
        }
      // Only a unit without any detail counts as plain colour.
      const colour = averages.join();
      total++;
      if (!colour.includes("~")) seen.set(colour, (seen.get(colour) ?? 0) + 1);
    }
  } catch {
    if (total < units * 0.9) return undefined;
  }
  return Math.max(0, ...seen.values()) / total;
}

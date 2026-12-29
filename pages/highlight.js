// Luau as coloured HTML, for the editor, the script preview and diffs.
export const escape = (text) => String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const TOKEN =
  /(--\[(=*)\[[\s\S]*?(?:\]\2\]|$)|--[^\n]*)|(\[(=*)\[[\s\S]*?(?:\]\4\]|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|`(?:\\.|[^`\\\n])*`?)|(\b0[xb][\da-f_]+\b|\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?\b)|\b(and|break|continue|do|else|elseif|end|export|false|for|function|if|in|local|nil|not|or|repeat|return|self|then|true|type|until|while)\b|\b(game|workspace|script|task|math|table|string|print|warn|error|require|Instance|Vector2|Vector3|CFrame|Color3|UDim2?|Enum|TweenInfo|pcall|typeof|ipairs|pairs)\b/gi;
const KIND = ["comment", "", "string", "", "number", "keyword", "global"];

export function highlight(source) {
  let html = "";
  let at = 0;
  for (const match of source.matchAll(TOKEN)) {
    const index = match.slice(1).findIndex((group, each) => group !== undefined && KIND[each]);
    // Words are matched whatever their case, but Luau's aren't.
    if (index < 0 || (index >= 5 && !/^[a-z]+$|^(?:Instance|Vector2|Vector3|CFrame|Color3|UDim2?|Enum|TweenInfo)$/.test(match[0]))) continue;
    html += `${escape(source.slice(at, match.index))}<i class="${KIND[index]}">${escape(match[0])}</i>`;
    at = match.index + match[0].length;
  }
  return html + escape(source.slice(at));
}

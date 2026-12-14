/**
 * Passo a passo "de verdade" para o dev: lê o script que o robô executou e lista o que ele fez, na ordem
 * (acessar tela, clicar no botão “X”, preencher o campo “Y” com “Z”). Só descreve o que está no script — não inventa passo.
 */
const STR = `"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\`(?:[^\`\\\\])*\``;
const unq = (s: string) => s.slice(1, -1).replace(/\\(["'`\\])/g, "$1");
const SECRET = /senha|password|passwd|pwd|token|cvv|cvc/i;
const KIND: Record<string, string> = { button: "botão", link: "link", textbox: "campo", checkbox: "caixa de seleção", combobox: "lista de seleção", tab: "aba", menuitem: "item de menu", option: "opção", radio: "opção" };

/** Nome legível do alvo de um clique/preenchimento a partir do trecho do script. */
export function targetName(chain: string): { kind: string; name: string } | null {
  const c = chain.replace(/\\"/g, '"').replace(/\\'/g, "'");
  const role = c.match(/getByRole\(\s*['"](\w+)['"][^)]*?name:\s*(?:\/\^?\(?([^/|)]+)|['"]([^'"]+)['"])/i) || c.match(/role=(\w+)\[name=["']?([^"'\]]+)/i);
  if (role) return { kind: KIND[role[1].toLowerCase()] || "elemento", name: (role[3] || role[2] || "").trim() };
  const has = c.match(/(button|a):has-text\(['"]([^'"]+)['"]\)/i);
  if (has) return { kind: has[1].toLowerCase() === "a" ? "link" : "botão", name: has[2].trim() };
  const label = c.match(/getByLabel\(\s*['"]([^'"]+)['"]/i) || c.match(/getByPlaceholder\(\s*['"]([^'"]+)['"]/i) || c.match(/\[placeholder[*^]?=["']?([^"'\]]+)/i);
  if (label) return { kind: "campo", name: label[1].replace(/[*:]+\s*$/, "").trim() };
  const text = c.match(/getByText\(\s*['"]([^'"]+)['"]/i) || c.match(/text=["']?([^"'\])]+)["']?/i) || c.match(/:has-text\(['"]([^'"]+)['"]\)/i);
  if (text) return { kind: "texto", name: text[1].trim() };
  const nm = c.match(/\[name=["']?([^"'\]]+)["']?\]/i) || c.match(/\[id=["']?([^"'\]]+)["']?\]/i) || c.match(/#([\w-]+)/);
  if (nm) return { kind: "campo", name: nm[1] };
  return null;
}

const clickText = (t: { kind: string; name: string } | null, raw: string) =>
  t ? (t.kind === "texto" ? `Clicar em “${t.name}”` : `Clicar no ${t.kind} “${t.name}”`.replace("no campo", "no campo").replace("no aba", "na aba").replace("no lista", "na lista").replace("no opção", "na opção").replace("no caixa", "na caixa").replace("no link", "no link")) : `Clicar em ${raw.slice(0, 50)}`;

/** Ações do script, na ordem, sem repetir seguidas. */
export function scriptActions(script?: string | null, max = 25): string[] {
  const out: string[] = [];
  const push = (a: string) => { if (a && out[out.length - 1] !== a) out.push(a); };
  for (const lineRaw of String(script || "").split("\n")) {
    const line = lineRaw.trim();
    if (!line || line.startsWith("//") || line.startsWith("*")) continue;
    const go = line.match(new RegExp(`page\\.goto\\(\\s*(?:BASE_URL\\s*\\+\\s*)?(${STR})`));
    if (go) { const p = unq(go[1]); push(`Acessar ${/^https?:/i.test(p) ? p : p || "/"}`); continue; }
    const fill = line.match(new RegExp(`(?:page\\.fill\\(\\s*(${STR})\\s*,|await\\s+(.+?)\\.fill\\()\\s*(${STR})\\s*\\)`));
    if (fill) {
      const sel = fill[1] ? unq(fill[1]) : fill[2];
      const t = targetName(sel);
      const val = unq(fill[3]);
      if (!/^__/.test(val) && val !== "") push(`Preencher o campo “${t?.name || sel.slice(0, 40)}” com “${SECRET.test(t?.name || sel) ? "••••••" : val}”`);
      continue;
    }
    const sel = line.match(new RegExp(`(?:page\\.selectOption\\(\\s*(${STR})\\s*,|await\\s+(.+?)\\.selectOption\\()\\s*(${STR})\\s*\\)`));
    if (sel) { const t = targetName(sel[1] ? unq(sel[1]) : sel[2]); push(`Selecionar “${unq(sel[3])}” em “${t?.name || "lista"}”`); continue; }
    const chk = line.match(new RegExp(`(?:page\\.check\\(\\s*(${STR})\\s*\\)|await\\s+(.+?)\\.check\\()`));
    if (chk) { const t = targetName(chk[1] ? unq(chk[1]) : chk[2]); push(`Marcar “${t?.name || "caixa"}”`); continue; }
    const pc = line.match(new RegExp(`page\\.click\\(\\s*(${STR})`));
    if (pc) { const raw = unq(pc[1]); push(clickText(targetName(raw), raw)); continue; }
    const ch = line.match(/await\s+(.+?)\.click\(/);
    if (ch && !/^page$/.test(ch[1])) { push(clickText(targetName(ch[1]), ch[1].replace(/^page\./, ""))); continue; }
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}

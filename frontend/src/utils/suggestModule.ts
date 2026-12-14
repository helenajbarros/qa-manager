/**
 * Sugere o módulo de um caso pelo texto (título, passos, descrição), entre os módulos que já existem.
 * Compara por raiz da palavra, então "Editais" combina com "Edital" e "Inscrições" com "inscrição".
 * Vence o módulo de nome mais longo citado; sem pista devolve null (a pessoa escolhe).
 */
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function stem(word: string): string {
  let w = plain(word).replace(/[^a-z0-9]/g, "");
  if (w.length > 4 && w.endsWith("oes")) w = w.slice(0, -3) + "ao";
  else if (w.length > 4 && w.endsWith("ais")) w = w.slice(0, -3) + "al";
  else if (w.length > 4 && w.endsWith("eis")) w = w.slice(0, -3) + "el";
  else if (w.length > 4 && w.endsWith("es")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s")) w = w.slice(0, -1);
  return w;
}

const tokens = (text: string) => plain(text).split(/[^a-z0-9]+/).filter(Boolean).map(stem);

export function suggestModule(
  text: string,
  modules: { id: number; name: string }[]
): number | null {
  const hay = tokens(text);
  const joined = " " + hay.join(" ") + " ";
  let best: { id: number; len: number } | null = null;
  for (const m of modules) {
    const name = tokens(m.name.replace(/\(.*?\)/g, " ")).filter((t) => t.length >= 3);
    if (!name.length) continue;
    const phrase = " " + name.join(" ") + " ";
    if (joined.includes(phrase)) {
      const len = phrase.length;
      if (!best || len > best.len) best = { id: m.id, len };
    }
  }
  return best ? best.id : null;
}

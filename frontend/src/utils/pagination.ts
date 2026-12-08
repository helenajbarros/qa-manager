/** Números de página compactos: 1 … 4 5 [6] 7 8 … 36 (evita uma fileira de dezenas de botões que estoura a tela). */
export function pageWindow(page: number, total: number, around = 2): (number | "…")[] {
  if (total <= around * 2 + 5) return Array.from({ length: total }, (_, i) => i + 1);
  const keep = new Set<number>([1, total]);
  for (let p = page - around; p <= page + around; p++) if (p >= 1 && p <= total) keep.add(p);
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1] > 1) out.push("…");
    out.push(p);
  });
  return out;
}

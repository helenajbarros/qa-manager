/** Ordem para mexer nos dados do robô: dependentes primeiro (inscrição antes de edital, edital antes de usuário), para não apagar o "pai" antes do "filho". */
const DEPENDENT_FIRST = ["inscri", "candidat", "avalia", "mentoria", "integrante", "startup", "projeto", "edital", "editai", "notice", "usuario", "user", "perfil"];

function rank(url: string): number {
  const u = url.toLowerCase();
  const i = DEPENDENT_FIRST.findIndex((k) => u.includes(k));
  return i < 0 ? DEPENDENT_FIRST.length : i;
}

export function orderForCrud(urls: string[]): string[] {
  return urls.map((u, i) => ({ u, i, r: rank(u) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.u);
}

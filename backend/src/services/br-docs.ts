/**
 * Geradores de documentos brasileiros com dígito verificador válido (como os de 4devs.com.br),
 * para testar campos que validam o número de verdade. Dados fictícios, sem relação com pessoas reais.
 * O mesmo conjunto vai nos projetos exportados (ver DOC_NAMES e os helpers em export/).
 */

/** Nomes dos geradores novos (token {{nome_valido}} e data.nome() nos projetos exportados). */
export const DOC_NAMES = ["rg", "cnh", "titulo", "pis", "cartao", "placa", "renavam"] as const;
export type DocName = (typeof DOC_NAMES)[number];

/** {{token}} usado nos scripts da plataforma para cada gerador. */
export const DOC_TOKENS: Record<DocName, string> = {
  rg: "rg_valido",
  cnh: "cnh_valida",
  titulo: "titulo_valido",
  pis: "pis_valido",
  cartao: "cartao_valido",
  placa: "placa_valida",
  renavam: "renavam_valido",
};

const d = (n: number, max = 10): number[] => Array.from({ length: n }, () => Math.floor(Math.random() * max));
const pad = (n: number) => String(n).padStart(2, "0");

/** Evita sequências como 00000000000 (muitos validadores recusam). */
function notAllEqual(f: () => number[]): number[] {
  for (let i = 0; i < 20; i++) {
    const x = f();
    if (new Set(x).size > 1) return x;
  }
  return f();
}

/** RG (padrão SP): 8 dígitos + dígito verificador (0-9 ou X), formato 12.345.678-9. */
export function generateRG(): string {
  const b = notAllEqual(() => d(8));
  const sum = b.reduce((a, x, i) => a + x * (i + 2), 0);
  let dv: string | number = 11 - (sum % 11);
  if (dv === 10) dv = "X";
  if (dv === 11) dv = 0;
  const s = b.join("");
  return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}-${dv}`;
}

/** CNH: 11 dígitos (9 + 2 verificadores). */
export function generateCNH(): string {
  const b = notAllEqual(() => d(9));
  let v = 0;
  for (let i = 0; i < 9; i++) v += b[i] * (9 - i);
  let dv1 = v % 11;
  let dsc = 0;
  if (dv1 >= 10) {
    dv1 = 0;
    dsc = 2;
  }
  v = 0;
  for (let i = 0; i < 9; i++) v += b[i] * (1 + i);
  const x = v % 11;
  let dv2 = x - dsc < 0 ? x - dsc + 11 : x - dsc;
  if (dv2 >= 10) dv2 = 0;
  return `${b.join("")}${dv1}${dv2}`;
}

/** Título de eleitor: 8 dígitos + UF (03–28) + 2 verificadores. */
export function generateTituloEleitor(): string {
  const seq = notAllEqual(() => d(8));
  const uf = 3 + Math.floor(Math.random() * 26); // 03..28 (evita as exceções de SP e MG)
  const ufd = [Math.floor(uf / 10), uf % 10];
  let dv1 = seq.reduce((a, x, i) => a + x * (i + 2), 0) % 11;
  if (dv1 === 10) dv1 = 0;
  let dv2 = (ufd[0] * 7 + ufd[1] * 8 + dv1 * 9) % 11;
  if (dv2 === 10) dv2 = 0;
  return `${seq.join("")}${pad(uf)}${dv1}${dv2}`;
}

/** PIS/PASEP/NIT: 10 dígitos + verificador, formato 123.45678.90-1. */
export function generatePIS(): string {
  const b = notAllEqual(() => d(10));
  const w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let dv = 11 - (b.reduce((a, x, i) => a + x * w[i], 0) % 11);
  if (dv >= 10) dv = 0;
  const s = `${b.join("")}${dv}`;
  return `${s.slice(0, 3)}.${s.slice(3, 8)}.${s.slice(8, 10)}-${s.slice(10)}`;
}

/** Cartão de crédito de teste (Visa, 16 dígitos, passa no algoritmo de Luhn). Não é um cartão real. */
export function generateCartao(): string {
  const b = [4, ...d(14)];
  let sum = 0;
  b.forEach((x, i) => {
    // da direita para a esquerda, o dígito verificador ainda não existe: o último de b fica na posição 2
    const fromRight = b.length - i + 1;
    let v = x;
    if (fromRight % 2 === 0) {
      v *= 2;
      if (v > 9) v -= 9;
    }
    sum += v;
  });
  return `${b.join("")}${(10 - (sum % 10)) % 10}`;
}

/** Placa no padrão Mercosul: ABC1D23. */
export function generatePlaca(): string {
  const L = () => String.fromCharCode(65 + Math.floor(Math.random() * 26));
  return `${L()}${L()}${L()}${Math.floor(Math.random() * 10)}${L()}${Math.floor(Math.random() * 10)}${Math.floor(Math.random() * 10)}`;
}

/** RENAVAM: 10 dígitos + verificador (11 no total). */
export function generateRenavam(): string {
  const b = notAllEqual(() => d(10));
  const w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const dv = ((b.reduce((a, x, i) => a + x * w[i], 0) * 10) % 11) % 10;
  return `${b.join("")}${dv}`;
}

export const DOC_GENERATORS: Record<DocName, () => string> = {
  rg: generateRG,
  cnh: generateCNH,
  titulo: generateTituloEleitor,
  pis: generatePIS,
  cartao: generateCartao,
  placa: generatePlaca,
  renavam: generateRenavam,
};

// ---- validadores (usados nos testes e para conferir valores digitados na Massa de dados) ----

const only = (s: string) => s.replace(/[^0-9Xx]/g, "").toUpperCase();

export function isValidRG(v: string): boolean {
  const s = only(v);
  if (s.length !== 9) return false;
  const sum = s.slice(0, 8).split("").reduce((a, x, i) => a + Number(x) * (i + 2), 0);
  let dv: string | number = 11 - (sum % 11);
  if (dv === 10) dv = "X";
  if (dv === 11) dv = 0;
  return String(dv) === s[8];
}

export function isValidCNH(v: string): boolean {
  const s = only(v);
  if (!/^\d{11}$/.test(s) || new Set(s).size === 1) return false;
  const b = s.slice(0, 9).split("").map(Number);
  let v1 = 0;
  for (let i = 0; i < 9; i++) v1 += b[i] * (9 - i);
  let dv1 = v1 % 11;
  let dsc = 0;
  if (dv1 >= 10) {
    dv1 = 0;
    dsc = 2;
  }
  let v2 = 0;
  for (let i = 0; i < 9; i++) v2 += b[i] * (1 + i);
  const x = v2 % 11;
  let dv2 = x - dsc < 0 ? x - dsc + 11 : x - dsc;
  if (dv2 >= 10) dv2 = 0;
  return `${dv1}${dv2}` === s.slice(9);
}

export function isValidTitulo(v: string): boolean {
  const s = only(v);
  if (!/^\d{12}$/.test(s)) return false;
  const uf = Number(s.slice(8, 10));
  if (uf < 1 || uf > 28) return false;
  let dv1 = s.slice(0, 8).split("").reduce((a, x, i) => a + Number(x) * (i + 2), 0) % 11;
  if (dv1 === 10) dv1 = 0;
  let dv2 = (Number(s[8]) * 7 + Number(s[9]) * 8 + dv1 * 9) % 11;
  if (dv2 === 10) dv2 = 0;
  return `${dv1}${dv2}` === s.slice(10);
}

export function isValidPIS(v: string): boolean {
  const s = only(v);
  if (!/^\d{11}$/.test(s)) return false;
  const w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let dv = 11 - (s.slice(0, 10).split("").reduce((a, x, i) => a + Number(x) * w[i], 0) % 11);
  if (dv >= 10) dv = 0;
  return String(dv) === s[10];
}

export function isValidLuhn(v: string): boolean {
  const s = v.replace(/\D/g, "");
  if (s.length < 12) return false;
  let sum = 0;
  s.split("").reverse().forEach((x, i) => {
    let n = Number(x);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  });
  return sum % 10 === 0;
}

export function isValidRenavam(v: string): boolean {
  const s = v.replace(/\D/g, "");
  if (s.length !== 11) return false;
  const w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const dv = ((s.slice(0, 10).split("").reduce((a, x, i) => a + Number(x) * w[i], 0) * 10) % 11) % 10;
  return String(dv) === s[10];
}

export function isValidPlaca(v: string): boolean {
  return /^[A-Z]{3}\d[A-Z]\d{2}$/.test(v.toUpperCase()) || /^[A-Z]{3}-?\d{4}$/.test(v.toUpperCase());
}

// ---------------------------------------------------------------------------------------------
// Dados de pessoa e endereço: CEP, telefone, nome, nascimento, senha forte (como o gerador de pessoas do 4devs)
// ---------------------------------------------------------------------------------------------

export const DATA_NAMES = ["cep", "cep_aleatorio", "endereco", "bairro", "cidade", "uf", "celular", "telefone", "nome", "sobrenome", "nome_completo", "nascimento", "senha_forte", "email_descartavel", "senha_padrao"] as const;
export type DataName = (typeof DATA_NAMES)[number];
export type GenName = DocName | DataName;
export const ALL_GEN_NAMES: readonly GenName[] = [...DOC_NAMES, ...DATA_NAMES];

export const DATA_TOKENS: Record<DataName, string> = {
  cep: "cep_valido",
  cep_aleatorio: "cep_aleatorio",
  endereco: "endereco",
  bairro: "bairro",
  cidade: "cidade",
  uf: "uf",
  celular: "celular",
  telefone: "telefone_fixo",
  nome: "nome",
  sobrenome: "sobrenome",
  nome_completo: "nome_completo",
  nascimento: "nascimento",
  senha_forte: "senha_forte",
  email_descartavel: "email_descartavel",
  senha_padrao: "senha_padrao",
};
export const GEN_TOKENS: Record<GenName, string> = { ...DOC_TOKENS, ...DATA_TOKENS };

/** nome_completo → nomeCompleto (nome da função nos projetos TypeScript exportados) */
export const camelName = (n: string): string => n.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const int = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

interface Addr {
  cep: string;
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
}

/** Endereços REAIS (existem no ViaCEP): quando o sistema consulta o CEP e preenche o resto sozinho, funciona. */
const REAL_ADDRESSES: Addr[] = [
  { cep: "01310-100", logradouro: "Avenida Paulista", bairro: "Bela Vista", cidade: "São Paulo", uf: "SP" },
  { cep: "01001-000", logradouro: "Praça da Sé", bairro: "Sé", cidade: "São Paulo", uf: "SP" },
];

/** Faixas oficiais de CEP por estado (início, fim) e a capital — para CEPs com formato válido em qualquer UF. */
const UF_RANGES: [string, string, number, number][] = [
  ["SP", "São Paulo", 1000, 19999], ["RJ", "Rio de Janeiro", 20000, 28999], ["ES", "Vitória", 29000, 29999], ["MG", "Belo Horizonte", 30000, 39999],
  ["BA", "Salvador", 40000, 48999], ["SE", "Aracaju", 49000, 49999], ["PE", "Recife", 50000, 56999], ["AL", "Maceió", 57000, 57999],
  ["PB", "João Pessoa", 58000, 58999], ["RN", "Natal", 59000, 59999], ["CE", "Fortaleza", 60000, 63999], ["PI", "Teresina", 64000, 64999],
  ["MA", "São Luís", 65000, 65999], ["PA", "Belém", 66000, 68899], ["AM", "Manaus", 69000, 69299], ["DF", "Brasília", 70000, 72799],
  ["GO", "Goiânia", 72800, 76799], ["MT", "Cuiabá", 78000, 78899], ["MS", "Campo Grande", 79000, 79999], ["PR", "Curitiba", 80000, 87999],
  ["SC", "Florianópolis", 88000, 89999], ["RS", "Porto Alegre", 90000, 99999],
];

/** Endereço "da vez": CEP, rua, bairro, cidade e UF combinam entre si dentro de um mesmo script. */
let current: Addr | null = null;
let currentEmail: string | null = null;
export function resetPerson(): void {
  current = null;
  currentEmail = null;
}

/** Domínio das caixas públicas usadas para cadastro (yopmail.com, tuamaeaquelaursa.com…). */
export const DISPOSABLE_DOMAIN = (): string => process.env.DISPOSABLE_EMAIL_DOMAIN || "yopmail.com";
/** Senha padrão das contas criadas nos testes de cadastro. */
export const DEFAULT_SIGNUP_PASSWORD = (): string => process.env.DEFAULT_SIGNUP_PASSWORD || "@Senha123";

/** E-mail da vez: o mesmo dentro de um script (cadastro e leitura do código usam a mesma caixa). */
export const generateEmailDescartavel = (): string =>
  (currentEmail ??= `${emailTag()}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@${DISPOSABLE_DOMAIN()}`);
/** a tag do robô (ex.: QA-AUTO) no começo do e-mail: o usuário criado também se acha buscando pela tag */
function emailTag(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const t = String((require("./own-data") as { getAutoTag: () => string }).getAutoTag() || "QA-AUTO");
    return t.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20) || "qa-auto";
  } catch {
    return "qa-auto";
  }
}
export const generateSenhaPadrao = (): string => DEFAULT_SIGNUP_PASSWORD();
const addr = (): Addr => (current ??= pick(REAL_ADDRESSES));

export const generateCEP = (): string => (current = pick(REAL_ADDRESSES)).cep;
export function generateCEPAleatorio(): string {
  const [uf, cidade, lo, hi] = pick(UF_RANGES);
  const n = String(int(lo, hi)).padStart(5, "0") + String(int(0, 999)).padStart(3, "0");
  current = { cep: `${n.slice(0, 5)}-${n.slice(5)}`, logradouro: "Rua das Acácias", bairro: "Centro", cidade, uf };
  return current.cep;
}
export const generateEndereco = (): string => `${addr().logradouro}, ${int(1, 999)}`;
export const generateBairro = (): string => addr().bairro;
export const generateCidade = (): string => addr().cidade;
export const generateUF = (): string => addr().uf;

const DDDS = [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49, 51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96, 97, 98, 99];
export const generateCelular = (): string => `(${pick(DDDS)}) 9${int(6, 9)}${int(0, 9)}${int(0, 9)}${int(0, 9)}-${String(int(0, 9999)).padStart(4, "0")}`;
export const generateTelefoneFixo = (): string => `(${pick(DDDS)}) ${int(2, 5)}${String(int(0, 999)).padStart(3, "0")}-${String(int(0, 9999)).padStart(4, "0")}`;

const NOMES = ["Ana", "Beatriz", "Camila", "Daniela", "Eduarda", "Fernanda", "Gabriela", "Helena", "Isabela", "Juliana", "Larissa", "Mariana", "Natália", "Patrícia", "Rafaela", "Sofia", "Aline", "Bruno", "Carlos", "Daniel", "Eduardo", "Felipe", "Gustavo", "Henrique", "Igor", "João", "Lucas", "Marcos", "Pedro", "Rafael", "Thiago", "Vinícius"];
const SOBRENOMES = ["Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Alves", "Pereira", "Lima", "Gomes", "Costa", "Ribeiro", "Martins", "Carvalho", "Almeida", "Lopes", "Soares", "Fernandes", "Vieira", "Barbosa", "Rocha", "Dias", "Nascimento", "Andrade", "Moreira", "Nunes", "Marques", "Machado", "Mendes", "Freitas"];
export const generateNome = (): string => pick(NOMES);
export const generateSobrenome = (): string => pick(SOBRENOMES);
export const generateNomeCompleto = (): string => `${pick(NOMES)} ${pick(SOBRENOMES)} ${pick(SOBRENOMES)}`;

/** Data de nascimento de adulto (18 a 70 anos), dd/mm/aaaa. */
export function generateNascimento(): string {
  const year = new Date().getFullYear() - int(18, 70);
  return `${pad(int(1, 28))}/${pad(int(1, 12))}/${year}`;
}

/** Senha forte (12 caracteres: maiúscula, minúscula, número e símbolo). */
export function generateSenhaForte(): string {
  const U = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const L = "abcdefghijkmnopqrstuvwxyz";
  const N = "23456789";
  const S = "@#$%&*!?";
  const chars = [pick([...U]), pick([...L]), pick([...N]), pick([...S]), ...Array.from({ length: 8 }, () => pick([...(U + L + N + S)]))];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = int(0, i);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export const GEN_FUNCTIONS: Record<GenName, () => string> = {
  ...DOC_GENERATORS,
  cep: generateCEP,
  cep_aleatorio: generateCEPAleatorio,
  endereco: generateEndereco,
  bairro: generateBairro,
  cidade: generateCidade,
  uf: generateUF,
  celular: generateCelular,
  telefone: generateTelefoneFixo,
  nome: generateNome,
  sobrenome: generateSobrenome,
  nome_completo: generateNomeCompleto,
  nascimento: generateNascimento,
  senha_forte: generateSenhaForte,
  email_descartavel: generateEmailDescartavel,
  senha_padrao: generateSenhaPadrao,
};

export const isValidCelular = (v: string): boolean => /^\((\d{2})\) 9[6-9]\d{3}-\d{4}$/.test(v) && DDDS.includes(Number(v.slice(1, 3)));
export const isValidTelefoneFixo = (v: string): boolean => /^\((\d{2})\) [2-5]\d{3}-\d{4}$/.test(v) && DDDS.includes(Number(v.slice(1, 3)));
export function isValidCEPFormat(v: string): boolean {
  if (!/^\d{5}-\d{3}$/.test(v)) return false;
  const n = Number(v.slice(0, 5));
  return UF_RANGES.some(([, , lo, hi]) => n >= lo && n <= hi);
}
export function isValidNascimento(v: string): boolean {
  const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return false;
  const age = new Date().getFullYear() - Number(m[3]);
  return Number(m[1]) >= 1 && Number(m[1]) <= 28 && Number(m[2]) >= 1 && Number(m[2]) <= 12 && age >= 17 && age <= 71;
}
export const isStrongPassword = (v: string): boolean => v.length >= 12 && /[A-Z]/.test(v) && /[a-z]/.test(v) && /\d/.test(v) && /[^A-Za-z0-9]/.test(v);
export const UF_CAPITALS: Record<string, string> = Object.fromEntries(UF_RANGES.map(([uf, cidade]) => [uf, cidade]));

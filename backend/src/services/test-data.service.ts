import { prisma } from "../config/db";
import { generateCPF, generateCNPJ } from "./exploratory.service";
import { DOC_GENERATORS, ALL_GEN_NAMES, GEN_TOKENS, GEN_FUNCTIONS, resetPerson } from "./br-docs";
import { encryptSecret, revealSecret } from "../utils/secret";
import { getAutoTag } from "./own-data";

/**
 * Massa de dados por projeto.
 *  - Perfis de acesso (login/senha por perfil, senha criptografada).
 *  - Regras de campos (dicionário): tipo, valores válidos/inválidos, restrições.
 *  - Geração automática quando não há valor cadastrado.
 *  - Aprendizado: o agente sugere regras (não confirmadas) a partir do que vê e do que você grava.
 *  - Variáveis {{perfil.usuario}}, {{cpf_valido}}… trocadas só na hora de executar,
 *    então os scripts salvos nunca contêm senha nem valores que "envelhecem".
 */

export type FieldType =
  | "cpf" | "cnpj" | "email" | "phone" | "cep" | "date" | "password" | "number"
  | "url" | "name" | "fullname" | "username" | "address" | "city" | "state" | "text"
  | "rg" | "cnh" | "titulo" | "pis" | "cartao" | "placa" | "renavam";

export interface FieldRule {
  key: string;
  type: FieldType;
  valid: string[];
  invalid: string[];
  examples: string[];
  constraints: { required?: boolean; minLength?: number; maxLength?: number; pattern?: string };
  messages: string[];
}

export function slug(input: string): string {
  return String(input || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

/** Chave estável do campo: name > id > aria-label > label > placeholder. */
export function fieldKey(meta: { name?: string; id?: string; ariaLabel?: string; label?: string; placeholder?: string }): string {
  for (const v of [meta.name, meta.id, meta.ariaLabel, meta.label, meta.placeholder]) {
    const k = slug(v || "");
    if (k) return k;
  }
  return "";
}

export function inferFieldType(hint: string, inputType = ""): FieldType {
  const h = slug(hint).replace(/_/g, " ");
  const t = inputType.toLowerCase();
  if (t === "password") return "password";
  if (t === "email" || /\be ?mail\b/.test(h)) return "email";
  if (/\bcnpj\b/.test(h)) return "cnpj";
  if (/\bcpf\b/.test(h)) return "cpf";
  if (/\brg\b|identidade|registro geral/.test(h)) return "rg";
  if (/\bcnh\b|habilitacao|carteira de motorista/.test(h)) return "cnh";
  if (/titulo (de )?eleitor|titulo eleitoral|\btitulo\b.*eleito/.test(h)) return "titulo";
  if (/\bpis\b|pasep|\bnit\b|\bnis\b/.test(h)) return "pis";
  if (/cartao|card ?number|numero do cartao|credit ?card/.test(h) && !/cvv|cvc|codigo de seguranca|validade|titular|nome/.test(h)) return "cartao";
  if (/\bplaca\b|license ?plate/.test(h)) return "placa";
  if (/renavam/.test(h)) return "renavam";
  if (/\bcep\b|codigo postal|zip/.test(h)) return "cep";
  if (t === "tel" || /celular|whatsapp|telefone|\bfone\b|\btel\b|phone/.test(h)) return "phone";
  if (t === "date" || /nascimento|\bdata\b|\bdate\b|\bdob\b/.test(h)) return "date";
  if (t === "number" || /quantidade|\bqtd\b|\bidade\b|valor|preco|price|\bage\b/.test(h)) return "number";
  if (t === "url" || /\burl\b|\bsite\b|website/.test(h)) return "url";
  if (/senha|password|passwd/.test(h)) return "password";
  if (/nome completo|full ?name|razao social/.test(h)) return "fullname";
  if (/sobrenome|last ?name/.test(h)) return "name";
  if (/usuario|username|\blogin\b|\buser\b/.test(h)) return "username";
  if (/\bnome\b|first ?name|\bname\b/.test(h)) return "name";
  if (/endereco|address|logradouro|\brua\b/.test(h)) return "address";
  if (/cidade|city|municipio/.test(h)) return "city";
  if (/\buf\b|estado|state/.test(h)) return "state";
  return "text";
}

// ---- geradores ---------------------------------------------------------------

const rnd = (n = 6) => Math.random().toString(36).slice(2, 2 + n);

/** Tipos cujo valor deve mudar a cada execução (evita "já cadastrado"). */
export const DYNAMIC_TOKENS: Partial<Record<FieldType, string>> = {
  cpf: "{{cpf_valido}}",
  cnpj: "{{cnpj_valido}}",
  email: "{{email_descartavel}}",
  username: "{{usuario_unico}}",
  password: "{{senha_padrao}}",
  rg: "{{rg_valido}}",
  cnh: "{{cnh_valida}}",
  titulo: "{{titulo_valido}}",
  pis: "{{pis_valido}}",
  cartao: "{{cartao_valido}}",
  placa: "{{placa_valida}}",
  renavam: "{{renavam_valido}}",
  cep: "{{cep_valido}}",
  phone: "{{celular}}",
  address: "{{endereco}}",
  city: "{{cidade}}",
  state: "{{uf}}",
};

export function generateValid(type: FieldType, inputType = ""): string {
  switch (type) {
    case "cpf": return generateCPF();
    case "cnpj": return generateCNPJ();
    case "email": return `qa.${rnd()}@exemplo.com`;
    case "phone": return "(11) 98888-7777";
    case "cep": return "01310-100";
    case "date": return inputType === "date" ? "1990-05-15" : "15/05/1990";
    case "password": return "Teste@12345";
    case "number": return "10";
    case "url": return "https://exemplo.com";
    case "name": return "Maria";
    case "fullname": return "Maria Teste da Silva";
    case "username": return `qa_${rnd()}`;
    case "address": return "Rua Teste, 123";
    case "city": return "São Paulo";
    case "state": return "SP";
    case "rg": case "cnh": case "titulo": case "pis": case "cartao": case "placa": case "renavam":
      return DOC_GENERATORS[type]();
    default: return "Teste QA";
  }
}

export function generateInvalid(type: FieldType): string[] {
  switch (type) {
    case "cpf": return ["111.111.111-11", "123"];
    case "cnpj": return ["11.111.111/1111-11", "123"];
    case "email": return ["abc", "abc@", "@exemplo.com"];
    case "phone": return ["123"];
    case "cep": return ["00000"];
    case "date": return ["31/02/2020"];
    case "password": return ["123"];
    case "number": return ["abc"];
    case "url": return ["isto nao e url"];
    case "cep": return ["00000", "abcde-fgh", "1234-567"];
    case "rg": return ["12.345.678-0", "123"];
    case "cnh": return ["11111111111", "123"];
    case "titulo": return ["000000000000", "123"];
    case "pis": return ["111.11111.11-1", "123"];
    case "cartao": return ["4111111111111112", "123"];
    case "placa": return ["ABC", "1234567"];
    case "renavam": return ["12345678901", "123"];
    default: return ["", "x".repeat(300)];
  }
}

// ---- regras (dicionário de campos) ---------------------------------------------

function toRule(row: any): FieldRule {
  const d = row.data || {};
  return {
    key: row.name,
    type: (d.type as FieldType) || "text",
    valid: Array.isArray(d.valid) ? d.valid : [],
    invalid: Array.isArray(d.invalid) ? d.invalid : [],
    examples: Array.isArray(d.examples) ? d.examples : [],
    constraints: d.constraints || {},
    messages: Array.isArray(d.messages) ? d.messages : [],
  };
}

/** Regras CONFIRMADAS do projeto (as sugeridas pelo agente só valem depois de aprovadas). */
export async function loadRules(projectId: string): Promise<Map<string, FieldRule>> {
  const rows = await prisma.testData.findMany({ where: { projectId, kind: "field", confirmed: true } });
  return new Map(rows.map((r: any) => [r.name, toRule(r)]));
}

/** Valor a usar num campo: regra do projeto → senão token dinâmico → senão gerado. */
export function valueForField(
  rules: Map<string, FieldRule>,
  key: string,
  type: FieldType,
  inputType = ""
): string {
  const rule = rules.get(key);
  if (rule?.valid?.length) return rule.valid[0];
  const effectiveType = rule?.type && rule.type !== "text" ? rule.type : type;
  if (DYNAMIC_TOKENS[effectiveType]) return DYNAMIC_TOKENS[effectiveType] as string;
  return generateValid(effectiveType, inputType);
}

export function invalidValuesForField(rules: Map<string, FieldRule>, key: string, type: FieldType): string[] {
  const rule = rules.get(key);
  if (rule?.invalid?.length) return rule.invalid;
  return generateInvalid(rule?.type && rule.type !== "text" ? rule.type : type);
}

// ---- perfis de acesso -----------------------------------------------------------

export interface ProfileCredential {
  profile: string;
  username: string;
  password: string;
  environment?: string;
}

export async function loadCredentials(project: { id: string; authUsername?: string | null; authPassword?: string | null }): Promise<ProfileCredential[]> {
  const rows = await prisma.testData.findMany({
    where: { projectId: project.id, kind: "credential" },
    orderBy: { createdAt: "asc" },
  });
  const list: ProfileCredential[] = rows.map((r: any) => ({
    profile: r.name,
    username: r.data?.username || "",
    password: revealSecret(r.data?.passwordEnc),
    environment: r.data?.environment || undefined,
  }));
  // login único configurado em Projetos → Editar continua valendo, como perfil "padrao"
  if (project.authUsername && project.authPassword && !list.some((c) => c.profile === "padrao")) {
    list.push({ profile: "padrao", username: project.authUsername, password: revealSecret(project.authPassword) });
  }
  return list.filter((c) => c.username && c.password);
}

/** Login usado pelo agente/executor: o 1º perfil (admin/padrão primeiro). */
export async function getProjectAuth(project: {
  id: string;
  baseUrl?: string | null;
  authLoginUrl?: string | null;
  authUsername?: string | null;
  authPassword?: string | null;
  authPreClickText?: string | null;
}): Promise<{ loginUrl: string; username: string; password: string; preClickText?: string; profile?: string } | undefined> {
  const creds = await loadCredentials(project);
  if (creds.length === 0) return undefined;
  const pick = creds.find((c) => ["admin", "padrao"].includes(c.profile)) || creds[0];
  return {
    loginUrl: project.authLoginUrl || project.baseUrl || "",
    username: pick.username,
    password: pick.password,
    preClickText: project.authPreClickText || undefined,
    profile: pick.profile,
  };
}

// ---- variáveis nos scripts ---------------------------------------------------------

function jsEscape(value: string): string {
  return JSON.stringify(value).slice(1, -1);
}

/** Campo que dá NOME ao item criado (startup, edital, usuário…): ganha a tag do robô para o item ser achado e apagado depois. */
export function isNameLikeField(text: string): boolean {
  const t = String(text || "");
  // palavras que dão nome/descrição ao item: sempre levam a tag, mesmo ao lado de "usuário"
  if (/\b(nome|name|t[ií]tulo|title|descri[cç][aã]o|description|assunto|subject|obs\w*|coment\w*|mensagem|bio|sobre|empresa|startup|edital|projeto|raz[aã]o social|fantasia)\b/i.test(t)) return true;
  // campos com formato rígido: não dá para prefixar sem invalidar
  if (/e-?mail|usu[aá]rio|user|login|senha|password|confirm|cpf|cnpj|rg\b|telefone|celular|phone|cep|data|date|valor|pre[cç]o|n[uú]mero|number|idade|ano|quantidade|qtd|vagas|prazo|url|site|link|c[oó]digo|code|token|hora|time/i.test(t)) return false;
  return true;
}

/** Valor de um campo de nome com o prefixo {{qa_tag}} (vira a tag da rodada, ex.: QA-AUTO, na hora de executar). */
export function withQaTag(fieldText: string, value: string): string {
  if (!value || /@|^[\d\s.,:/+\-]+$/.test(value) || /^\{\{/.test(value) || /\{\{\s*qa_tag\s*\}\}/.test(value) || !isNameLikeField(fieldText)) return value;
  return `{{qa_tag}} ${value}`;
}

/** Troca {{perfil.usuario}}, {{perfil.senha}}, {{cpf_valido}}… por valores reais (seguros para string JS). */
export function substituteVariables(
  script: string,
  creds: ProfileCredential[],
  datasets: { name: string; columns: string[]; rows: string[][] }[] = []
): string {
  resetPerson(); // CEP, rua, cidade e UF do mesmo script combinam entre si
  const vars = new Map<string, string>();
  for (const d of datasets) {
    const first = d.rows[0] || [];
    d.columns.forEach((col, i) => vars.set(`dados.${slug(d.name)}.${slug(col)}`, first[i] ?? ""));
  }
  for (const c of creds) {
    const p = slug(c.profile);
    vars.set(`${p}.usuario`, c.username);
    vars.set(`${p}.senha`, c.password);
  }
  const dynamic: Record<string, () => string> = {
    cpf_valido: generateCPF,
    cnpj_valido: generateCNPJ,
    email_unico: () => `qa.${rnd(8)}@exemplo.com`,
    usuario_unico: () => `qa_${rnd(8)}`,
    timestamp: () => String(Date.now()),
    qa_tag: () => getAutoTag(),
    ...Object.fromEntries(ALL_GEN_NAMES.map((n) => [GEN_TOKENS[n], GEN_FUNCTIONS[n]])),
  };
  return script.replace(/\{\{\s*([A-Za-z0-9_.\-]+)\s*\}\}/g, (whole, name: string) => {
    const k = name.toLowerCase();
    if (vars.has(k)) return jsEscape(vars.get(k) as string);
    if (dynamic[k]) return jsEscape(dynamic[k]());
    return whole;
  });
}

export async function applyTestData(
  project: { id: string; authUsername?: string | null; authPassword?: string | null },
  script: string
): Promise<string> {
  if (!script.includes("{{")) return script;
  const rows = script.includes("{{dados.")
    ? await prisma.testData.findMany({ where: { projectId: project.id, kind: "dataset" } })
    : [];
  const datasets = rows.map((r: any) => ({ name: r.name, columns: r.data?.columns || [], rows: r.data?.rows || [] }));
  return substituteVariables(script, await loadCredentials(project), datasets);
}

// ---- CRUD ----------------------------------------------------------------------------

export async function saveCredential(
  projectId: string,
  input: { profile: string; username: string; password?: string; environment?: string },
  source = "manual"
) {
  const name = slug(input.profile) || "padrao";
  const existing = await prisma.testData.findUnique({
    where: { projectId_kind_name: { projectId, kind: "credential", name } },
  });
  const oldEnc = (existing?.data as any)?.passwordEnc || "";
  const passwordEnc = input.password ? encryptSecret(input.password) : oldEnc; // vazio = mantém a atual
  const data = { username: input.username.trim(), passwordEnc, environment: input.environment || "" };
  return prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: "credential", name } },
    create: { projectId, kind: "credential", name, data, source },
    update: { data, source },
  });
}

export async function saveFieldRule(
  projectId: string,
  input: { key: string; type?: string; valid?: string[]; invalid?: string[] },
  source = "manual"
) {
  const name = slug(input.key);
  if (!name) throw new Error("Informe o nome do campo.");
  const existing = await prisma.testData.findUnique({
    where: { projectId_kind_name: { projectId, kind: "field", name } },
  });
  const old = (existing?.data as any) || {};
  const data = {
    type: input.type || old.type || inferFieldType(name),
    valid: ((input.valid ?? old.valid ?? []) as any[]).map((v: any) => String(v)).filter((v: string) => v !== ""),
    invalid: ((input.invalid ?? old.invalid ?? []) as any[]).map((v: any) => String(v)),
    examples: old.examples || [],
    constraints: old.constraints || {},
    messages: old.messages || [],
  };
  return prisma.testData.upsert({
    where: { projectId_kind_name: { projectId, kind: "field", name } },
    create: { projectId, kind: "field", name, data, source, confirmed: true, confidence: 100 },
    update: { data, source, confirmed: true, confidence: 100 },
  });
}

// ---- aprendizado ---------------------------------------------------------------------------

export interface LearnedObservation {
  key: string;
  type?: FieldType;
  inputType?: string;
  example?: string;
  constraints?: FieldRule["constraints"];
  message?: string;
}

const cap = <T,>(arr: T[], n: number) => arr.slice(-n);

/** Extrai restrições de textos tipo "mínimo de 8 caracteres" / "no máximo 20". */
export function constraintsFromMessage(message: string): FieldRule["constraints"] {
  const m = message.toLowerCase();
  const out: FieldRule["constraints"] = {};
  const min = m.match(/m[ií]nimo (?:de )?(\d{1,3})|at least (\d{1,3})|(\d{1,3}) or more/);
  const max = m.match(/m[aá]ximo (?:de )?(\d{1,3})|at most (\d{1,3})|no more than (\d{1,3})/);
  if (min) out.minLength = Number(min[1] || min[2] || min[3]);
  if (max) out.maxLength = Number(max[1] || max[2] || max[3]);
  if (/obrigat[oó]rio|required|preencha este campo|fill out this field/.test(m)) out.required = true;
  return out;
}

/** Registra o que o agente viu. Cria sugestões (não confirmadas) ou enriquece regras existentes. */
export async function learn(projectId: string, observations: LearnedObservation[]): Promise<number> {
  let touched = 0;
  for (const ob of observations) {
    const name = slug(ob.key);
    if (!name || name.length < 2) continue;
    const type = ob.type || inferFieldType(name, ob.inputType);
    if (type === "password") continue; // nunca aprende/guarda senhas
    const existing = await prisma.testData.findUnique({
      where: { projectId_kind_name: { projectId, kind: "field", name } },
    });
    const old = ((existing?.data as any) || {}) as Partial<FieldRule>;
    const constraints = { ...(old.constraints || {}), ...(ob.constraints || {}), ...(ob.message ? constraintsFromMessage(ob.message) : {}) };
    const examples = ob.example ? cap(Array.from(new Set([...(old.examples || []), ob.example])), 10) : old.examples || [];
    const messages = ob.message ? cap(Array.from(new Set([...(old.messages || []), ob.message])), 5) : old.messages || [];
    const data = { type: old.type || type, valid: old.valid || [], invalid: old.invalid || [], examples, constraints, messages };
    if (existing) {
      // regra manual/confirmada: só enriquece, nunca despromove
      await prisma.testData.update({
        where: { id: existing.id },
        data: { data, confidence: Math.min(95, (existing.confidence || 50) + (existing.source === "learned" ? 5 : 0)) },
      });
    } else {
      await prisma.testData.create({
        data: { projectId, kind: "field", name, data, source: "learned", confirmed: false, confidence: 50 },
      });
    }
    touched++;
  }
  return touched;
}

/** Chave do campo a partir do seletor: [name="cpf"], [id="x"], #x, [placeholder="..."]… */
export function keyFromSelector(selector: string): string {
  const m = selector.match(/\[(?:name|id|placeholder|aria-label|data-testid|data-test|data-cy|data-qa)=["']?([^"'\]]+)["']?\]/) || selector.match(/^#([\w-]+)$/);
  return m ? slug(m[1]) : "";
}

/** Aprende valores digitados numa gravação: [name="cpf"], [id="email"], [placeholder="..."]… */
export async function learnFromRecording(
  projectId: string,
  actions: { type: string; selector?: string; value?: string; secret?: boolean }[]
): Promise<number> {
  const obs: LearnedObservation[] = [];
  for (const a of actions) {
    if (a.type !== "fill" || a.secret || !a.selector || !a.value) continue;
    const key = keyFromSelector(a.selector);
    if (!key) continue;
    obs.push({ key, example: a.value.slice(0, 120) });
  }
  return obs.length ? learn(projectId, obs) : 0;
}

/**
 * Projetos antigos guardavam um único usuário/senha em Projetos → Editar. Na subida, esse login vira o
 * perfil "padrao" da Massa de dados (editável lá, senha criptografada). O campo antigo continua no banco.
 */
export async function migrateLegacyLogins(): Promise<number> {
  const projects = await prisma.project.findMany({ where: { authUsername: { not: null }, authPassword: { not: null } } });
  let migrated = 0;
  for (const p of projects) {
    if (!p.authUsername || !p.authPassword) continue;
    const exists = await prisma.testData.findUnique({
      where: { projectId_kind_name: { projectId: p.id, kind: "credential", name: "padrao" } },
    });
    if (exists) continue;
    await prisma.testData.create({
      data: {
        projectId: p.id,
        kind: "credential",
        name: "padrao",
        source: "manual",
        data: { username: p.authUsername, passwordEnc: encryptSecret(p.authPassword), environment: "" },
      },
    });
    migrated++;
  }
  return migrated;
}


const plain = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** "Usuário logado como Gestor" → "Gestor" (perfil que o caso pede; null se não pede nenhum). */
export function profileFromText(text: unknown): string | null {
  const m = String(text ?? "").match(/\blogad[oa]\s+(?:como|com\s+o\s+perfil|com\s+perfil|com\s+o\s+papel)\s+(?:um\s+|o\s+|a\s+)?["“']?([A-Za-zÀ-ú][\wÀ-ú-]*(?:\s+[A-ZÀ-Ú][\wÀ-ú-]*)?)/i);
  if (!m) return null;
  const name = m[1].trim();
  return /^(administrador|usu[aá]rio|visitante|an[oô]nimo)$/i.test(name) && !/^administrador$/i.test(name) ? null : name;
}

/**
 * Login para um caso: se a pré-condição pede um perfil ("logado como Gestor"), entra com o login desse perfil
 * (Massa de dados). Se o perfil pedido não existe, NÃO usa outro login (um teste de "não pode" rodaria como admin e enganaria).
 */
/** Login de um perfil pelo nome (sem diferenciar maiúsculas/acentos); undefined se não existe ou está sem senha. */
export async function authForProfile(
  project: Parameters<typeof getProjectAuth>[0],
  name: string
): Promise<Awaited<ReturnType<typeof getProjectAuth>> | undefined> {
  const creds = await loadCredentials(project);
  const w = plain(name).replace(/^administrador$/, "admin");
  const pick = creds.find((c) => plain(c.profile) === w) || creds.find((c) => plain(c.profile).startsWith(w) || w.startsWith(plain(c.profile)));
  if (!pick || !pick.username || !pick.password) return undefined;
  return { loginUrl: project.authLoginUrl || project.baseUrl || "", username: pick.username, password: pick.password, preClickText: project.authPreClickText || undefined, profile: pick.profile };
}

export async function resolveCaseAuth(
  project: Parameters<typeof getProjectAuth>[0],
  preconditions: unknown,
  runProfile?: string
): Promise<{ auth?: Awaited<ReturnType<typeof getProjectAuth>>; missingProfile?: string }> {
  // o perfil citado no caso vale mais que o perfil escolhido para a rodada; sem nenhum dos dois, o login padrão
  const wanted = profileFromText(preconditions) || (runProfile ? runProfile : null);
  if (!wanted) return { auth: await getProjectAuth(project) };
  const creds = await loadCredentials(project);
  const w = plain(wanted).replace(/^administrador$/, "admin");
  const pick = creds.find((c) => plain(c.profile) === w) || creds.find((c) => plain(c.profile).startsWith(w) || w.startsWith(plain(c.profile)));
  if (!pick || !pick.username || !pick.password) return { missingProfile: wanted };
  return {
    auth: { loginUrl: project.authLoginUrl || project.baseUrl || "", username: pick.username, password: pick.password, preClickText: project.authPreClickText || undefined, profile: pick.profile },
  };
}

/**
 * Guarda na Massa de dados os valores que a IA sugeriu e o sistema aceitou.
 * Só cria regra NOVA (nunca mexe numa regra existente, manual ou aprendida); fica editável/apagável na tela Massa de dados.
 */
export async function saveAcceptedValues(projectId: string, items: { key: string; type: string; value: string }[]): Promise<number> {
  let created = 0;
  for (const it of items) {
    const name = slug(it.key);
    if (!name || name.length < 2) continue;
    const existing = await prisma.testData.findUnique({ where: { projectId_kind_name: { projectId, kind: "field", name } } });
    if (existing) continue;
    const data = { type: it.type, valid: [it.value], invalid: [], examples: [it.value], constraints: {}, messages: [] };
    await prisma.testData.create({ data: { projectId, kind: "field", name, data, source: "ia", confirmed: true, confidence: 60 } });
    created++;
  }
  return created;
}

jest.mock("../src/config/db", () => ({ prisma: {} }));
import { writeWorkbook } from "../src/services/xlsx-io";
import { encryptSecret, revealSecret, isEncrypted } from "../src/utils/secret";
import { slug, fieldKey, inferFieldType, constraintsFromMessage, substituteVariables, generateValid, generateInvalid, valueForField } from "../src/services/test-data.service";
import { parseTestDataWorkbook } from "../src/services/test-data-excel.service";
import { observationsFromForms } from "../src/services/autopilot.service";

describe("secret", () => {
  it("criptografa e decifra; legado em texto puro continua funcionando", () => {
    process.env.JWT_SECRET = "abc";
    const enc = encryptSecret("Senha@123");
    expect(isEncrypted(enc)).toBe(true);
    expect(enc).not.toContain("Senha");
    expect(revealSecret(enc)).toBe("Senha@123");
    expect(revealSecret("texto-puro")).toBe("texto-puro");
    expect(encryptSecret(enc)).toBe(enc);
    process.env.JWT_SECRET = "outra";
    expect(revealSecret(enc)).toBe(""); // chave trocada → vazio, sem quebrar
  });
});

describe("tipos e chaves de campo", () => {
  it("slug e chave", () => {
    expect(slug("Data de Nascimento!")).toBe("data_de_nascimento");
    expect(fieldKey({ name: "", id: "", label: "E-mail" })).toBe("e_mail");
  });
  it("infere tipos", () => {
    expect(inferFieldType("cpf")).toBe("cpf");
    expect(inferFieldType("x", "email")).toBe("email");
    expect(inferFieldType("Telefone celular")).toBe("phone");
    expect(inferFieldType("Data de nascimento")).toBe("date");
    expect(inferFieldType("senha")).toBe("password");
    expect(inferFieldType("zzz")).toBe("text");
  });
  it("lê restrições de mensagens de validação", () => {
    expect(constraintsFromMessage("A senha deve ter no mínimo 8 caracteres")).toEqual({ minLength: 8 });
    expect(constraintsFromMessage("Mínimo de 8 caracteres")).toEqual({ minLength: 8 });
    expect(constraintsFromMessage("Campo obrigatório. Máximo de 20")).toEqual({ maxLength: 20, required: true });
  });
});

describe("geradores", () => {
  it("válidos e inválidos por tipo", () => {
    expect(generateValid("cpf")).toMatch(/\d/);
    expect(generateValid("email")).toContain("@");
    expect(generateInvalid("email")).toContain("abc@");
    expect(generateValid("date", "date")).toBe("1990-05-15");
  });
  it("regra confirmada vence; tipos dinâmicos viram token", () => {
    const rules = new Map([["nome", { key: "nome", type: "name", valid: ["Joana"], invalid: [], examples: [], constraints: {}, messages: [] }]]) as any;
    expect(valueForField(rules, "nome", "name")).toBe("Joana");
    expect(valueForField(rules, "cpf", "cpf")).toBe("{{cpf_valido}}");
    expect(valueForField(rules, "cidade", "city")).toBe("{{cidade}}");
    expect(valueForField(rules, "cep", "cep")).toBe("{{cep_valido}}");
  });
});

describe("variáveis", () => {
  const creds = [{ profile: "Admin", username: "a@b.c", password: 'se"nha\\' }];
  it("troca credenciais com escape de string JS", () => {
    const out = substituteVariables(`await page.fill("#u", "{{admin.usuario}}"); await page.fill("#p", "{{admin.senha}}");`, creds);
    expect(out).toContain('"a@b.c"');
    expect(out).toContain('se\\"nha\\\\');
  });
  it("tokens dinâmicos mudam a cada chamada e desconhecidos ficam intactos", () => {
    const a = substituteVariables('"{{email_unico}}"', []);
    const b = substituteVariables('"{{email_unico}}"', []);
    expect(a).not.toBe(b);
    expect(substituteVariables('"{{nao_existe}}"', [])).toBe('"{{nao_existe}}"');
  });
  it("conjuntos de dados", () => {
    expect(substituteVariables('"{{dados.cadastro_valido.Nome}}"', [], [{ name: "cadastro_valido", columns: ["Nome"], rows: [["Maria"]] }])).toBe('"Maria"');
  });
});

describe("excel", () => {
  it("lê credenciais, campos e conjuntos", async () => {
    const buf = await writeWorkbook([
      { name: "Credenciais", rows: [["Perfil", "Usuário", "Senha", "Ambiente"], ["admin", "a@b.c", "x", "hml"], ["", "", "", ""], ["so_perfil", "", "", ""]] },
      { name: "Campos", rows: [["Campo", "Tipo", "Valores válidos (separe por ;)", "Valores inválidos (separe por ;)"], ["cpf", "cpf", "", "111; 222"]] },
      { name: "Conjuntos", rows: [["Conjunto", "nome"], ["c1", "Ana"], ["c1", "Bia"]] },
    ]);
    const parsed = await parseTestDataWorkbook(buf);
    expect(parsed.credentials).toHaveLength(1);
    expect(parsed.credentials[0]).toMatchObject({ profile: "admin", username: "a@b.c", password: "x" });
    expect(parsed.fields[0]).toMatchObject({ key: "cpf", invalid: ["111", "222"], valid: [] });
    expect(parsed.datasets[0]).toMatchObject({ name: "c1", columns: ["nome"], rows: [["Ana"], ["Bia"]] });
    expect(parsed.warnings.some((w) => w.includes("linha 4"))).toBe(true);
  });
  it("arquivo inválido vira aviso, não erro", async () => {
    expect((await parseTestDataWorkbook(Buffer.from("lixo"))).credentials).toEqual([]);
  });
});

describe("aprendizado a partir de formulários", () => {
  it("ignora senha/checkbox/select e extrai restrições", () => {
    const f = (o: any) => ({ tag: "input", type: "text", name: "", id: "", label: "", placeholder: "", ariaLabel: "", required: false, visible: true, selector: "x", ...o });
    const obs = observationsFromForms([{ index: 0, hasPassword: true, fields: [f({ name: "cpf", required: true, maxLength: 14 }), f({ name: "senha", type: "password" }), f({ name: "ok", type: "checkbox" })] }] as any);
    expect(obs).toHaveLength(1);
    expect(obs[0]).toMatchObject({ key: "cpf", type: "cpf", constraints: { required: true, maxLength: 14 } });
  });
});

describe("migração do login antigo para perfil", () => {
  it("cria o perfil padrao uma vez, com senha criptografada", async () => {
    const { prisma } = require("../src/config/db");
    const { migrateLegacyLogins } = require("../src/services/test-data.service");
    const created: any[] = [];
    prisma.project = { findMany: jest.fn().mockResolvedValue([{ id: "p1", authUsername: "a@b.c", authPassword: "texto-puro" }, { id: "p2", authUsername: "x", authPassword: "y" }]) };
    prisma.testData = {
      findUnique: jest.fn().mockImplementation(({ where }: any) => (where.projectId_kind_name.projectId === "p2" ? { id: "j" } : null)),
      create: jest.fn().mockImplementation(({ data }: any) => created.push(data)),
    };
    expect(await migrateLegacyLogins()).toBe(1);
    expect(created[0]).toMatchObject({ projectId: "p1", kind: "credential", name: "padrao" });
    expect(created[0].data.passwordEnc.startsWith("enc:v1:")).toBe(true);
    expect(created[0].data.passwordEnc).not.toContain("texto-puro");
  });
});

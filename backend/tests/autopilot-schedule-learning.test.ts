jest.mock("../src/config/db", () => ({ prisma: {} }));
jest.mock("../src/config/queue", () => ({ executionQueue: { add: jest.fn() } }));
import { isDue } from "../src/services/autopilot-scheduler.service";
import { extractFills, variationsForCase } from "../src/services/case-learning.service";
import { validateAutomationScript } from "../src/services/script-safety.service";

const at = (iso: string) => new Date(iso);

describe("agendador (isDue)", () => {
  const base = { enabled: true, frequency: "daily", hour: 8, weekday: 1 };
  it("desligado nunca dispara", () => {
    expect(isDue({ ...base, enabled: false }, at("2026-10-08T12:00:00"))).toBe(false);
  });
  it("diário: dispara depois do horário, uma vez por dia", () => {
    expect(isDue({ ...base, lastRunAt: null }, at("2026-10-08T07:59:00"))).toBe(false);
    expect(isDue({ ...base, lastRunAt: null }, at("2026-10-08T08:00:00"))).toBe(true);
    expect(isDue({ ...base, lastRunAt: at("2026-10-08T08:00:30") }, at("2026-10-08T15:00:00"))).toBe(false);
    expect(isDue({ ...base, lastRunAt: at("2026-10-07T08:00:30") }, at("2026-10-08T08:01:00"))).toBe(true);
  });
  it("de hora em hora", () => {
    const s = { ...base, frequency: "hourly" };
    expect(isDue({ ...s, lastRunAt: at("2026-10-08T10:00:00") }, at("2026-10-08T10:59:00"))).toBe(false);
    expect(isDue({ ...s, lastRunAt: at("2026-10-08T10:00:00") }, at("2026-10-08T11:00:00"))).toBe(true);
  });
  it("semanal só no dia escolhido (2026-10-08 é quinta = 4)", () => {
    const s = { ...base, frequency: "weekly", weekday: 4, lastRunAt: at("2026-10-01T08:00:30") };
    expect(isDue(s, at("2026-10-08T09:00:00"))).toBe(true);
    expect(isDue({ ...s, weekday: 2 }, at("2026-10-08T09:00:00"))).toBe(false);
  });
});

describe("aprender com casos", () => {
  const script = [
    'await page.goto(BASE_URL + "/cadastro");',
    'await stepShot("a");',
    'await page.fill("[name=\\"nome\\"]", "Maria");',
    'await page.fill("[name=\\"email\\"]", "maria@exemplo.com");',
    'await page.fill(\'#cpf\', "529.982.247-25");',
    'await page.fill("[name=\\"senha\\"]", "x");',
    'await stepShot("b");',
    'await page.click("[id=\\"salvar\\"]");',
    'await page.waitForURL(/\\/obrigado/);',
  ].join("\n");

  it("extrai os preenchimentos", () => {
    const fills = extractFills(script);
    expect(fills.map((f) => f.value)).toEqual(["Maria", "maria@exemplo.com", "529.982.247-25", "x"]);
    expect(fills[2].selector).toBe("#cpf");
  });

  it("gera variações negativas só para e-mail/CPF/CNPJ, cortando no envio", () => {
    const tests = variationsForCase({ id: "t1", title: "Cadastro feliz", module: "Cadastro", automationScript: script, tags: ["gravado"] }, new Map());
    expect(tests.map((t) => t.key)).toEqual(["ap:var:t1:email", "ap:var:t1:cpf"]);
    const email = tests[0];
    expect(email.script).toContain('"abc"'); // valor inválido no lugar do e-mail
    expect(email.script).not.toContain("maria@exemplo.com");
    expect(email.script).not.toContain("/obrigado/"); // cortado antes de esperar o sucesso
    expect(email.script).toContain("expect(page.url()).toBe(__antes);");
    expect(email.tags).toEqual(expect.arrayContaining(["autopilot", "variacao", "gravado"]));
    for (const t of tests) expect(validateAutomationScript(t.script).ok).toBe(true);
  });

  it("sem botão de envio depois do campo, não gera variação", () => {
    expect(variationsForCase({ id: "t2", title: "x", automationScript: 'await page.fill("[name=\\"email\\"]", "a@b.c");', tags: [] }, new Map())).toEqual([]);
  });
});

/**
 * Versões SEM IA (heurísticas/determinísticas) dos agentes — usadas
 * automaticamente quando ANTHROPIC_API_KEY não está configurada. São
 * mais simples que a versão com IA (não interpretam linguagem natural
 * livre), mas mantêm o sistema 100% funcional sem custo de API,
 * marcando claramente o que precisa de revisão manual.
 */

import { generateCPF, generateCNPJ } from "./exploratory.service";

interface GeneratedTestCase {
  title: string;
  type: string;
  priority: string;
  preconditions: string;
  steps: { action: string; expected: string }[];
  gherkin: string;
  tags: string[];
}

// --- Agente QA (fallback): gera um esqueleto padrão de casos de teste ---
// Não interpreta o texto do requisito de verdade (isso exige IA), mas
// aplica o padrão universal de QA: happy path, negativo, edge case, smoke.
export function generateTestCasesHeuristic(requirementText: string): GeneratedTestCase[] {
  const lines = requirementText
    .trim()
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  // A primeira linha vira o "assunto" resumido do título — não o texto
  // inteiro, senão o título fica gigante e repete tudo que já está nos passos.
  const firstLine = lines[0] || "funcionalidade descrita";
  const subject = firstLine.length > 100 ? `${firstLine.slice(0, 100)}...` : firstLine;

  // Se o requisito já veio com passos numerados ou com marcador (1. / - / *),
  // aproveita eles de verdade em vez de gerar um passo genérico vazio.
  const stepPattern = /^(?:\d+[.)]|[-*])\s*(.+)/;
  const parsedSteps = lines
    .slice(1)
    .map((l) => l.match(stepPattern)?.[1]?.trim())
    .filter((s): s is string => !!s);

  const mainFlowSteps: { action: string; expected: string }[] =
    parsedSteps.length > 0
      ? parsedSteps.map((action) => ({ action, expected: "Sistema responde conforme esperado" }))
      : [{ action: `Executar a ação principal descrita: "${subject}"`, expected: "Sistema responde conforme esperado" }];

  const build = (
    title: string,
    type: string,
    priority: string,
    tags: string[],
    steps: { action: string; expected: string }[]
  ): GeneratedTestCase => ({
    title,
    type,
    priority,
    preconditions: "Ambiente de teste configurado e acessível.",
    steps: [
      ...steps,
      {
        action: "[Revisar manualmente] Confirme se os passos acima refletem o comportamento real do sistema",
        expected: "Passos batem com o sistema de verdade, não um template genérico",
      },
    ],
    gherkin: `Feature: ${subject}\nScenario: ${title}\n  Given o sistema está disponível\n  When o usuário executa a ação principal relacionada a "${subject}"\n  Then o resultado esperado deve ocorrer`,
    tags: [...tags, "gerado-sem-ia"],
  });

  return [
    build(`[Revisar] Fluxo principal — ${subject}`, "FUNCTIONAL", "HIGH", ["smoke"], mainFlowSteps),
    build(
      `[Revisar] Cenário negativo — ${subject}`,
      "FUNCTIONAL",
      "MEDIUM",
      ["negative"],
      [{ action: "Executar a ação principal com dados inválidos ou incompletos", expected: "Sistema exibe erro ou bloqueia a ação adequadamente" }]
    ),
    build(
      `[Revisar] Caso extremo — ${subject}`,
      "FUNCTIONAL",
      "MEDIUM",
      ["edge-case"],
      [{ action: "Executar a ação principal em condição limite (campo vazio, valor máximo etc.)", expected: "Sistema trata o limite corretamente" }]
    ),
  ];
}

// --- Agente Executor (fallback): reconhece padrões comuns de frase em
// português ("Acesse...", "Clique em...", "Preencha...", "Verifique...")
// e já gera o comando Playwright real correspondente — não é IA de
// verdade (não entende texto livre arbitrário), mas cobre exatamente o
// tipo de passo que o próprio Agente QA sem IA costuma gerar, e que a
// maioria das pessoas escreve na mão. Passo fora desses padrões vira
// TODO, igual antes.

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function guessFillCommands(desc: string): string[] {
  const d = stripAccents(desc).toLowerCase();
  const commands: string[] = [];

  if (/\bsenha\b|password/.test(d)) {
    commands.push(`await page.fill('input[type="password"]', 'SenhaTeste123!');`);
  }
  if (/\be-?mail\b/.test(d)) {
    commands.push(`await page.fill('input[type="email"], input[name*="email" i]', 'teste.qa@exemplo.com');`);
  }
  if (/\bcpf\b/.test(d)) {
    commands.push(`await page.fill('input[name*="cpf" i], input[id*="cpf" i]', '${generateCPF()}');`);
  }
  if (/\bcnpj\b/.test(d)) {
    commands.push(`await page.fill('input[name*="cnpj" i], input[id*="cnpj" i]', '${generateCNPJ()}');`);
  }
  if (/telefone|celular/.test(d)) {
    commands.push(`await page.fill('input[type="tel"], input[name*="telefone" i], input[name*="celular" i]', '(11) 98888-7777');`);
  }
  if (/\busuario\b|\blogin\b|username/.test(d)) {
    commands.push(`await page.fill('input[name*="user" i], input[id*="login" i]', 'usuario.teste');`);
  }
  if (/\bnome\b/.test(d) && !commands.length) {
    commands.push(`await page.fill('input[name*="nome" i], input[id*="name" i]', 'Maria Teste');`);
  }

  return commands;
}

/**
 * Tenta traduzir UM passo em português pra um comando Playwright real.
 * Reconhece: navegação ("Acesse ..."), clique ("Clique em ..."),
 * preenchimento ("Preencha ...") e verificação ("Verifique que ...").
 * O que não reconhece vira comentário TODO, como antes.
 */
function escapeQuotes(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/**
 * Constrói um seletor CSS "chute razoável" a partir do NOME do campo
 * (não do valor) — usado no padrão "No campo X, digitar/selecionar Y",
 * que é como a maioria das pessoas descreve formulários em documentos
 * de teste (bem diferente de "Preencha o email", que já tem tratamento
 * próprio via guessFillCommands).
 */
function fieldSelectorFor(fieldName: string): string {
  const slug = stripAccents(fieldName).toLowerCase().replace(/[^a-z0-9]/g, "");
  const safeLabel = escapeQuotes(fieldName);
  return `[name*="${slug}" i], [id*="${slug}" i], [placeholder*="${safeLabel}" i], [aria-label*="${safeLabel}" i]`;
}

function translateStepToCommand(action: string): string {
  const a = action.trim();

  // "Deixar o campo X em branco" / "No campo X, manter Y" — ações
  // intencionais de NÃO fazer nada, não são passos não reconhecidos.
  if (/deixar\s+.+\s+(em branco|vazio)/i.test(a) || /\bmanter\b/i.test(a)) {
    return `// Passo intencional: valor mantido como está / campo em branco — nenhuma ação necessária.`;
  }

  // "No campo X, digitar/selecionar/marcar/informar `valor`" — o padrão
  // mais comum em documentos de teste de formulário (campo por campo).
  let m = a.match(
    /no campo\s+\*?\*?([^,*]+?)\*?\*?\s*,\s*(digitar|selecionar|marcar|informar|preencher)\s*:?\s*[`'"]?([^`'".\n]*)[`'"]?/i
  );
  if (m) {
    const fieldName = m[1].trim();
    const verb = m[2].toLowerCase();
    const value = m[3]?.trim() || "Teste QA";
    const selector = fieldSelectorFor(fieldName);

    if (verb === "marcar") {
      return `await page.check('${selector}');`;
    }
    if (verb === "selecionar") {
      // pode ser um <select> nativo ou um dropdown customizado — tenta os dois
      return `try {\n  await page.selectOption('${selector}', { label: '${escapeQuotes(value)}' });\n} catch {\n  await page.click('text=${escapeQuotes(value)}');\n}`;
    }
    return `await page.fill('${selector}', '${escapeQuotes(value)}');`;
  }

  // Navegação: "Acesse /login", "Acessar a tela de login", "Navegue até https://..."
  m = a.match(/^(?:acess(?:e|ar)|navegu?(?:e|ar)|v[aá]|ir)\s+(?:para|at[ée]|a)?\s*(.+)/i);
  if (m) {
    const target = m[1].trim().replace(/["'.]+$/, "");
    if (/^https?:\/\//i.test(target)) {
      return `await page.goto('${target}');`;
    }
    const pathMatch = target.match(/(\/[a-zA-Z0-9\-_/]+)/);
    if (pathMatch) {
      return `await page.goto(BASE_URL + '${pathMatch[1]}');`;
    }
    return `// TODO: navegar até "${target}" — endereço não reconhecido automaticamente, complete o goto aqui`;
  }

  // Clique: "Clique em Entrar" / "Clicar em Bugs no menu lateral" / "Pressionar Confirmar"
  m = a.match(
    /^(?:clique|clicar|pressione|pressionar|aperte|apertar|selecione|selecionar)\s+(?:em|no|na|o|a)?\s*(?:bot[aã]o|link|item)?\s*["']?([^"'.]+?)["']?(?:\s+(?:no|na|do|da)\s+.+)?$/i
  );
  if (m) {
    const target = m[1].trim();
    return `await page.click('text=${escapeQuotes(target)}');`;
  }

  // Preenchimento genérico: "Preencha email e senha válidos", "Digite o CPF", "Informar telefone"
  m = a.match(/^(?:preench(?:a|er)|digit(?:e|ar)|inform(?:e|ar)|insir(?:a|ir))\s+(.+)/i);
  if (m) {
    const desc = m[1].trim();
    const fills = guessFillCommands(desc);
    if (fills.length > 0) return fills.join("\n");
    return `await page.fill('input', 'Teste QA'); // TODO: confirme o seletor certo pro campo "${desc}"`;
  }

  // Verificação: "Verifique que aparece a mensagem X", "Confirme que o sistema exibe Y"
  m = a.match(/^(?:verifiqu(?:e|ar)|confirm(?:e|ar)|valid(?:e|ar))\s+(?:que\s+)?(.+)/i);
  if (m) {
    const desc = m[1].trim();
    return `// TODO: verifique "${desc}" com um seletor específico, ex:\n// expect(await page.locator('text=...').isVisible() ? 'visivel' : '').toBe('visivel');`;
  }

  return `// TODO: passo não reconhecido automaticamente — "${action}"`;
}

export function generateAutomationScriptHeuristic(
  testCase: { title: string; steps: unknown; startPath?: string | null },
  _baseUrl?: string
): string {
  const steps = Array.isArray(testCase.steps)
    ? (testCase.steps as { action: string; expected: string }[])
    : [];

  const body = steps
    .map((s, i) => {
      const label = escapeQuotes(`Passo ${i + 1}: ${s.action}`.slice(0, 120));
      return `// Passo: ${s.action}\n${translateStepToCommand(s.action)}\nawait stepShot('${label}');`;
    })
    .join("\n\n");

  const initialGoto = testCase.startPath
    ? `await page.goto(BASE_URL + '${testCase.startPath}'); // link direto definido no caso de teste`
    : `await page.goto(BASE_URL);`;

  return `// Script gerado SEM IA, com reconhecimento de padrões de frase em português
// (Acesse.../Clique em.../Preencha.../Verifique...). Passos fora desse
// padrão viram TODO — revise antes de confiar 100% no resultado.
// Se o projeto tiver "Login automático" configurado, ele já roda ANTES
// deste script — não precisa escrever os passos de login aqui.
// stepShot('rótulo') tira um print imediato — já vem depois de cada
// passo automaticamente, pra você ver a tela de cada etapa no resultado.
// Configure ANTHROPIC_API_KEY e clique em "Regerar automação" pra um
// script mais preciso, que entende texto livre de verdade.
${initialGoto}
await stepShot('Página inicial (após BASE_URL / login automático)');

${body || "// Nenhum passo estruturado encontrado neste caso de teste."}

// Assertiva mínima final — troque por algo específico do seu caso, se quiser.
expect(await page.title()).toContain('');
`;
}

// --- Agente Investigador (fallback): heurísticas simples sobre os logs ---
interface InvestigationInput {
  testCaseTitle: string;
  errorMessage?: string;
  consoleLogs: string[];
  networkErrors: { url: string; status: number }[];
  visualDiffPercent?: number;
}
interface InvestigationResult {
  probableCause: string;
  affectedArea: string;
  suggestedFix: string;
}

export function investigateFailureHeuristic(input: InvestigationInput): InvestigationResult | null {
  const hasSignal =
    input.errorMessage || input.consoleLogs.length || input.networkErrors.length || input.visualDiffPercent;
  if (!hasSignal) return null;

  const serverErrors = input.networkErrors.filter((e) => e.status >= 500);
  const authErrors = input.networkErrors.filter((e) => e.status === 401 || e.status === 403);
  const notFoundErrors = input.networkErrors.filter((e) => e.status === 404);
  const jsErrors = input.consoleLogs.filter((l) => /typeerror|cannot read propert|undefined is not|referenceerror/i.test(l));

  if (serverErrors.length > 0) {
    return {
      probableCause: `Requisição(ões) retornaram erro de servidor (${serverErrors.map((e) => e.status).join(", ")}) em ${serverErrors[0].url}.`,
      affectedArea: "Backend / API",
      suggestedFix: "Verificar os logs do backend para a rota indicada e tratar o erro 5xx antes de re-executar o teste.",
    };
  }
  if (authErrors.length > 0) {
    return {
      probableCause: `Requisição(ões) retornaram erro de autenticação/autorização (${authErrors.map((e) => e.status).join(", ")}).`,
      affectedArea: "Autenticação / Permissões",
      suggestedFix: "Confirmar se a sessão/token usada no teste ainda é válida e se o usuário tem permissão para essa ação.",
    };
  }
  if (notFoundErrors.length > 0) {
    return {
      probableCause: `Requisição(ões) para recurso inexistente (404) em ${notFoundErrors[0].url}.`,
      affectedArea: "Rotas / API",
      suggestedFix: "Conferir se a URL/endpoint ainda existe ou se o path mudou.",
    };
  }
  if (jsErrors.length > 0) {
    return {
      probableCause: `Erro de JavaScript no frontend: ${jsErrors[0]}`,
      affectedArea: "Frontend",
      suggestedFix: "Verificar o componente/tela envolvida por referências nulas ou indefinidas.",
    };
  }
  if (input.visualDiffPercent) {
    return {
      probableCause: `O Agente Visual detectou ${input.visualDiffPercent}% de diferença em relação ao baseline.`,
      affectedArea: "Layout / CSS",
      suggestedFix: "Comparar o print atual com o baseline; se a mudança for intencional, atualize o baseline visual.",
    };
  }
  if (input.errorMessage) {
    return {
      probableCause: `A asserção do teste falhou: ${input.errorMessage}`,
      affectedArea: "Funcionalidade testada",
      suggestedFix: "Revisar manualmente o passo que falhou e confirmar se o comportamento do sistema mudou.",
    };
  }

  return {
    probableCause: "Não foi possível determinar uma causa específica só com as evidências capturadas.",
    affectedArea: "Indefinida",
    suggestedFix: "Configure ANTHROPIC_API_KEY para uma análise mais detalhada com IA, ou investigue manualmente os logs anexados ao bug.",
  };
}
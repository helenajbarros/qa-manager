# QA Autopilot

Plataforma de automação de testes: **grave seu teste manual ao vivo**, o sistema gera o script
Playwright, roda em background (com vídeo de cada execução) e abre bug sozinho se falhar.

## ▶ Como rodar (Windows)

1. Instale e abra o **Docker Desktop** (espere ficar verde).
2. Extraia o zip numa pasta **fora do OneDrive/Documentos**, por exemplo `C:\dev\qa-autopilot`.
3. Dê dois cliques em **`iniciar.bat`**. Na primeira vez demora alguns minutos (baixa o Chromium).
4. O navegador abre em http://localhost:5173 — login `admin@qa.com` / senha `123456`.

Outros arquivos: **`parar.bat`** desliga tudo; **`diagnostico.bat`** gera o `diagnostico.txt`
(estado dos containers + logs) para enviar quando algo não funcionar.
Manual (qualquer sistema): `docker compose up --build`. Configurações opcionais em `.env`
(veja `.env.example`): chave de IA, senha do admin, modo de vídeo etc. Nada é obrigatório.

> **Menu enxuto (v6):** a Exploração agora faz parte do Autopilot (mesmo agente, com prints das páginas no relatório).
> Documentação (IA) e o link público de dashboard saíram da interface; os endpoints continuam no backend, sem perda de dados.
> O login único de Projetos → Editar virou o perfil `padrao` em Massa de dados (migrado sozinho na subida).

## Autopilot (o agente que testa o sistema inteiro)

Em **Autopilot**: escolha o projeto → **▶ Rodar**. O agente entra no sistema, explora as páginas, gera os testes
(página abre sem erro, formulário aceita dados válidos, campos obrigatórios bloqueiam envio vazio, valor inválido
é rejeitado, login com senha errada/vazia/válida), executa tudo com vídeo e prints e mostra o que quebrou. A cada nova
rodada ele compara com a anterior: **regressão** (passava e agora falha), **corrigido**, **novo** e **obsoleto**.
Bugs repetidos não são duplicados enquanto o anterior estiver aberto.

**Testar só com o link**: na tela Autopilot, cole o endereço, clique em Testar — o projeto é criado e a rodada começa
(áreas com login precisam de um acesso em Massa de dados). Sistema rodando no seu PC? Use `http://host.docker.internal:PORTA`.

**Rodar sozinho**: em "Rodar sozinho" agende (a cada hora, todo dia, toda semana) e/ou chame o webhook no deploy
(`curl -X POST .../hooks/autopilot/<token>`). Cada rodada reexecuta também os testes que você gravou, cria variações
com valor inválido (e-mail/CPF/CNPJ) a partir dos seus casos aprovados e avisa no Slack só quando há regressão ou teste novo falhando.
O horário usa o fuso `TZ` do backend (padrão America/Sao_Paulo) e só dispara com o sistema ligado.

**Aprender com os casos**: o agente lê os casos que passaram e sugere valores de campos (botão "🧠 Aprender com meus casos"
em Massa de dados; também acontece a cada rodada). Nada vale até você aprovar.

**Exportar projeto de testes** ("⬇ Exportar projeto de testes…" no Autopilot e em Casos de Teste): o cliente escolhe
como receber, num painel só:

| Escolha | Opções |
|---|---|
| Ferramenta e linguagem | Playwright (TypeScript) · Cypress (TypeScript) · Playwright (Python/pytest) · **Playwright (Java)** · **Selenium (Java)** |
| Estilo | Simples · Page Object Model · BDD/Gherkin (Playwright, Cypress e Java com Cucumber) |
| Executor (Java) | JUnit 5 ou TestNG |
| Idioma | README, comentários e Gherkin em Português ou English |
| Variáveis do `.env` | prefixo e nomes à sua escolha (`PERFIL_ADMIN_SENHA`, `QA_ADMIN_PASSWORD`…) |
| Quais testes | todos, por módulo, os selecionados na lista; com ou sem os que falharam (marcados com ⚠) |
| Dados de teste | gerados a cada execução ou fixos |
| Extras | README, pipeline de CI, resumo do resultado, vídeo/prints, ESLint + Prettier + TypeScript estrito (Ruff no Python) |

**Java (Maven)**: Playwright Java e Selenium 4 nos três estilos. Os testes gerados pela plataforma saem completos, inclusive
"texto quebrado na tela" e "login rejeita senha errada". No BDD vão frases em português ou inglês, passos reutilizáveis
(Cucumber + PicoContainer) e o runner JUnit ou TestNG.

**Versões e migração**: na janela de exportação você escolhe a versão de cada biblioteca (Java, TypeScript e Python); o README do
projeto exportado lista as versões usadas. Se o projeto do cliente estiver numa versão mais antiga, o zip leva um
`MIGRACAO.md` com a tabela "hoje → destino", o passo a passo e o que costuma quebrar (ex.: Selenium 3→4, JUnit 4→5).
As versões sugeridas são fixas (o robô não consulta a internet): confira a mais recente no Maven Central, npm ou PyPI.

**Projeto do cliente**: na janela de exportação, envie o `.zip` do projeto de testes que o cliente já tem. O robô lê Maven/Gradle,
Selenium ou Playwright, JUnit ou TestNG, Cucumber (e o idioma dos `.feature`), pacotes, sufixos (`Test`/`IT`, `Page`/`PO`) e as
dependências que ele já usa. Com **Encaixar no projeto dele** ligado (Java), o zip traz só arquivos novos, nos pacotes do
cliente, dentro de um subpacote `autopilot`; é só extrair por cima. `autopilot/INTEGRACAO.md` lista as dependências que
faltam e o comando para rodar só esses testes. Para TypeScript e Python o robô apenas sugere a ferramenta e o estilo.

Cada projeto sai organizado (`src/`, `tests/`, config, `.env.example`), com a mesma lógica de login único por sessão. Senhas
nunca vão no zip. Passos sem equivalente na ferramenta escolhida (ex.: trocar de aba no Cypress) viram teste pulado com aviso
no README, nunca um teste que finge passar.

**Testes de API** (menu **API**): importe o contrato OpenAPI/Swagger (URL ou arquivo, JSON ou YAML). O agente gera testes de
status, formato da resposta, exigência de token, parâmetro obrigatório ausente, 404, corpo sem campo obrigatório e tipo
errado; eles rodam junto com o Autopilot (com regressão, bugs e histórico) ou "só a API". Por segurança, testes que
**escrevem dados** (POST/PUT/PATCH/DELETE) só são gerados se você ligar a opção — use em homologação. Exporta para Playwright,
Postman/Newman, pytest+requests e REST Assured (Java). O token fica na Massa de dados (perfil `api`), criptografado.

**Acessibilidade e performance**: a cada página, o Autopilot roda o axe-core (problemas graves/críticos) e mede o tempo de
carregamento contra um limite (2/4/8 s). Esses testes também saem nos projetos exportados.

**Sugestão de seletor**: quando um teste falha por elemento não encontrado, o erro já mostra elementos parecidos na tela e
um seletor melhor. Nada é alterado sozinho (um seletor "curado" errado esconderia um bug de verdade).

**Massa de dados** (por projeto): perfis de acesso com senha criptografada (`{{admin.usuario}}`, `{{admin.senha}}`),
regras de campos (válidos/inválidos), conjuntos de dados, importação/exportação por Excel, geração automática
(CPF/CNPJ válidos, e-mail único…) e aprendizado: o agente sugere regras a partir dos formulários que vê e do que você
digita ao gravar; nada vale até você aprovar.
Por padrão os formulários **não são enviados** (opção "Enviar os formulários" só para homologação).

## O que tem de novo nesta versão

- **Gravação ao vivo completa**: teclado com acentos/ç/AltGr/emoji, Ctrl+C/V entre o seu PC e a
  tela remota, mouse (botão direito, duplo clique, arrastar, roda), latência e cronômetro.
- **Gravar por partes e ponta a ponta**: pausar, "Nova parte", salvar o fluxo inteiro e/ou cada
  parte; juntar testes já salvos num fluxo único.
- **Novas abas**: link com `target=_blank`/`window.open` durante a gravação é acompanhado (a tela passa a mostrar a aba nova e volta ao fechá-la); o script gerado espera a aba e troca o `page`.
- **Vídeo de toda execução** (`VIDEO_MODE`) e velocidade ajustável no "ver ao vivo".
- Scripts validados antes de rodar (bloqueia `process`, `require`, `eval`…), timeouts, retentativas.
- Segurança: JWT obrigatório, rate limit no login, cadastro público desligado, portas só em 127.0.0.1.
- Docker simples e à prova de falha: código dentro da imagem, healthchecks, `.env` opcional.

## 🆓 Funciona sem assinatura de IA

Todo agente tem uma versão **heurística** (determinística, sem custo de API) que roda
automaticamente quando `ANTHROPIC_API_KEY` não está configurada no `.env` (raiz). O sistema
inteiro — login, projetos, casos de teste, execução, exploração, bugs, relatórios — funciona
de ponta a ponta sem pagar nada. Quando quiser resultados mais elaborados (texto corrido, análise
mais profunda, scripts de automação mais precisos), é só configurar a chave e reiniciar o backend
— nenhum código muda, os agentes trocam de modo sozinhos. Cada tela mostra um selo indicando se
está em "✨ Modo IA ativado" ou "⚙️ Modo heurístico (sem IA)".

| Agente | Sem IA (heurístico) | Com IA (Anthropic) |
|---|---|---|
| QA (gerar casos de teste) | Gera 3 casos padrão (happy path/negativo/edge case) com passos genéricos marcados `[Revisar]` | Interpreta o texto do requisito de verdade e gera casos específicos |
| Executor (gerar automação) | Gera um esqueleto de script com TODOs nos seletores | Gera o script Playwright completo com seletores inferidos |
| Investigador | Regras sobre status HTTP (5xx/401/404) e padrões de erro JS | Análise contextual da causa provável |
| Documentação | Monta o documento com template fixo, 100% factual | Escreve texto corrido, análises e recomendações |

✅ Backend funcional (Node + Express + TypeScript + Prisma + PostgreSQL + JWT)
✅ Frontend funcional (React + Vite + TypeScript + Tailwind)
✅ Módulos implementados: Login/Auth, Projetos, Casos de Teste, Bugs, Dashboard com métricas reais
✅ Agente QA: gera casos de teste automaticamente a partir de uma descrição/requisito (usa a API da Anthropic)
✅ Agente Executor: gera um script Playwright a partir dos passos do caso de teste e EXECUTA de verdade
   num browser headless, salva screenshot como evidência e abre bug automaticamente se falhar
✅ Agente Visual: compara o screenshot de cada execução com um baseline salvo, pixel a pixel,
   calcula % de diferença e gera uma imagem destacando o que mudou
✅ Agente Exploratório: navega sozinho pelo sistema a partir da URL base, seguindo links,
   catalogando páginas/formulários e capturando erros de console e HTTP (tela "Exploração (IA)")
✅ Login automático: se o projeto tiver usuário/senha de teste configurados (tela Projetos →
   Editar → Login automático), o Agente Exploratório loga uma vez antes de começar e mantém a
   sessão (cookies) pras páginas seguintes — dá pra explorar áreas autenticadas do sistema
✅ Execução em lote: seleciona vários casos de teste automatizados (ou "todos automatizados" de
   uma vez) na tela Casos de Teste e roda tudo em paralelo, com resumo ao vivo (concluídos,
   passaram, falharam) — o worker processa até 2 por vez pra não sobrecarregar a máquina
✅ Vídeo da execução: gravado em toda execução (configurável em VIDEO_MODE) — aparece no resultado do caso de teste e
   no bug que ele originou
✅ Agente Investigador: quando um teste (ou a exploração) encontra um erro, a IA analisa os logs
   de console e as requisições de rede capturadas e preenche automaticamente no bug a causa
   provável, a área do sistema envolvida e uma sugestão de correção
✅ Fila de jobs (Redis + BullMQ): execução de teste e exploração rodam em background, sem travar
   a tela — o frontend faz polling do status
✅ Agente Exploratório com interação opt-in em formulários — preenche TODOS os formulários de
   cada página (até 5), com preenchimento inteligente por tipo de campo (CPF/CNPJ com dígito
   verificador válido, telefone, CEP, data de nascimento, endereço, cartão, etc., reconhecidos
   pelo name/id/placeholder/label), pensado para rodar em homologação
✅ Agente de Documentação: gera Plano de Teste, Release Notes, Documentação Técnica, Manual do
   Usuário, Documentação da API e Wiki em Markdown, a partir dos dados reais do projeto — tela
   "Documentação (IA)", com histórico e exportação em .md, PDF, DOCX e PPTX
✅ Integrações com GitHub, Jira e Slack — bug criado por qualquer agente (ou manualmente) já abre
   issue automaticamente e notifica no Slack (tela "Integrações", por projeto)
✅ Notificação no Slack quando uma execução ou exploração termina (fila de jobs)
✅ Dashboard público compartilhável por link — sem login, métricas agregadas apenas (tela Projetos)
✅ Relatório de Bugs pra download direto — PDF, DOCX ou CSV, com todos os bugs do projeto:
   resumo por severidade/status, descrição, ambiente/URL onde foi encontrado, os passos do caso
   de teste que originou o bug (quando veio de uma execução automatizada), evidências (prints)
   embutidas de verdade no PDF/DOCX — não só um link —, link do vídeo da execução quando
   disponível, causa provável e correção sugerida do Agente Investigador, e o link da issue
   externa quando sincronizado com GitHub/Jira
✅ Banco de dados já modelado (Prisma schema) para TODO o domínio do produto (times, requisitos, planos de teste, execuções, ciclos, bugs, IA, integrações) — mesmo que a UI dos módulos futuros ainda não exista, a base de dados já está pronta pra você construir em cima
✅ Docker Compose (sobe Postgres + backend + frontend com 1 comando)

Documentação em `/docs`:
- `ARCHITECTURE.md` — arquitetura geral, decisões técnicas
- `ER-DIAGRAM.md` — modelo de dados completo (diagrama Mermaid)
- `ROADMAP.md` — plano de evolução do MVP até "Enterprise" (os outros agentes, integrações, etc.)

## Como rodar (resumo — detalhes no final da resposta do chat)

```bash
cp backend/.env.example backend/.env
# ANTHROPIC_API_KEY é OPCIONAL — sem ela, os agentes rodam em modo heurístico (sem custo).
# Se quiser a versão com IA, cole sua chave na linha ANTHROPIC_API_KEY= antes de subir.
docker compose up --build
```

> Nota: o build do backend agora usa a imagem oficial do Playwright (`mcr.microsoft.com/playwright`),
> que já traz o Chromium headless embutido — não precisa instalar nada extra pra automação funcionar.
> O `docker compose up` também sobe um Redis (usado pela fila de jobs) automaticamente.

Depois de criar um projeto, edite-o (ou preencha ao criar) com a **URL base** do sistema
que você quer testar — é contra ela que o Agente Executor vai rodar os testes.

Frontend: http://localhost:5173
Backend: http://localhost:3333

Usuário de teste criado no seed: `admin@qa.com` / `123456`

---

## 🎬 Gravar teste manual → gerar script → ver rodando

1. **Casos de Teste → aba "🔴 Gravar ao vivo".** O sistema abre um Chrome no servidor e mostra a tela para você; clique e digite normalmente.
2. **Parar gravação.** O sistema monta os passos em português e o script Playwright. Na tela de revisão você vê:
   - os **avisos** (ex.: "seletor frágil" quando só foi possível identificar o elemento pelo texto);
   - os passos capturados (senhas aparecem mascaradas) e o **script editável** ("Ver / editar o script gerado").
3. **Salvar** e depois **Executar** (com "ver ao vivo" se quiser acompanhar). Cada passo gera um print (filmstrip); se falhar, o vídeo e o bug são criados automaticamente.

O que o gravador captura: cliques (no botão, não no ícone dentro dele), preenchimentos, seleção em `<select>`, caixas marcar/desmarcar, `Enter` e as mudanças de página (viram "aguardar a página", sem recarregar a tela). Seletores, do melhor para o mais frágil: `data-testid`/`data-test`/`data-cy`/`data-qa` → id estável → `name` → `aria-label` → `placeholder` → papel + nome (`role=button[name="Salvar"]`) → texto → caminho CSS. **Dica de QA:** peça `data-testid` ao time de desenvolvimento; é o que deixa o script estável.

Ao final, o script confere a **URL e o título** da tela em que você terminou a gravação, para o teste falhar de verdade se o fluxo for parar em outro lugar.

> Use sempre uma **senha de teste** ao gravar: o valor digitado fica no script (só a exibição é mascarada).

## 🔒 Segurança

| Risco | O que foi feito |
|---|---|
| Script de teste lendo `process.env`/`require` e roubando segredos do servidor | `script-safety.service.ts` bloqueia `process`, `require`, `import`, `eval`, `Function`, `constructor`, `this` e acesso por texto; o executor ainda esconde esses nomes do script. **Não é um sandbox perfeito** — rode o backend em container, sem segredos além dos necessários. |
| Assistir/controlar o navegador de gravação sem login | O WebSocket `/ws/live` exige o token JWT (`?token=`); ids de sessão são UUID. |
| Cadastro aberto em `/auth/register` | Desativado por padrão (`ALLOW_REGISTRATION=true` para liberar; o 1º usuário sempre pode se cadastrar). Senha mínima de 8 caracteres. |
| Força bruta no login | Limite de tentativas por IP (`AUTH_RATE_LIMIT`). |
| `JWT_SECRET` fraco/ausente | Aviso no log; em `NODE_ENV=production` o servidor **não sobe** sem um segredo real. |
| Admin com senha `123456` | Em produção o seed exige `SEED_ADMIN_PASSWORD`; a tela de login só mostra a dica em desenvolvimento. |
| Banco e Redis expostos na rede | Portas do Docker publicadas só em `127.0.0.1`. |
| Teste travado prendendo a fila | Limite de tempo por execução (`EXECUTION_TIMEOUT_MS`) e por ação (`ACTION_TIMEOUT_MS`). |
| Gravação esquecida aberta | Máximo de 3 gravações simultâneas e encerramento automático em 30 min. |
| Erro em rota async deixando a requisição pendurada | `express-async-errors` + handler final devolvendo 500. |

Configure tudo em `.env` (raiz) (veja `backend/.env.example`). **Pendência conhecida:** `authPassword` do login automático do projeto ainda é salvo em texto no banco (veja `docs/ROADMAP.md`).

## 🧪 Testes e CI

```bash
cd backend
npm install
npx prisma generate
npm test          # Jest: gerador de script, validador de segurança, parser do DevTools, captura de seletores (jsdom), autenticação do WebSocket
npm run typecheck
```

O workflow `.github/workflows/ci.yml` roda typecheck + testes do backend e o build do frontend a cada push e pull request.

Ainda **não coberto por testes automáticos**: abrir o Chrome de verdade (gravar/executar) e as rotas com banco. O próximo passo natural é um teste de ponta a ponta com Playwright contra uma página local.


## Gravar por partes e de ponta a ponta

Em **Casos de Teste → 🔴 Gravar ao vivo**: use **⏸ Pausar** para preparar algo sem gravar, **✂ Nova parte** para dividir (ex.: Login, Criar bug) e, ao parar, salve o teste de ponta a ponta, cada parte separada, ou os dois. Testes já salvos podem ser juntados com **🔗 Juntar em ponta a ponta** (ordem da seleção). Todas as execuções guardam vídeo completo (`VIDEO_MODE` no `.env`).


## Massa de dados e documentos válidos

Além de CPF e CNPJ, a plataforma gera **RG, CNH, título de eleitor, PIS/PASEP, cartão de crédito (Luhn), placa Mercosul e RENAVAM**
com dígito verificador correto (como o 4devs), novos a cada execução. O Autopilot escolhe o gerador pelo nome do campo; para usar
à mão nos scripts: `{{rg_valido}}`, `{{cnh_valida}}`, `{{titulo_valido}}`, `{{pis_valido}}`, `{{cartao_valido}}`, `{{placa_valida}}`, `{{renavam_valido}}`.
Também gera **CEP** (real, com rua/bairro/cidade/UF coerentes), **CEP aleatório** de qualquer estado, **celular/telefone** com DDD válido, **nome, sobrenome, nome completo, data de nascimento** e **senha forte**:
`{{cep_valido}}`, `{{cep_aleatorio}}`, `{{endereco}}`, `{{bairro}}`, `{{cidade}}`, `{{uf}}`, `{{celular}}`, `{{telefone_fixo}}`, `{{nome}}`, `{{sobrenome}}`, `{{nome_completo}}`, `{{nascimento}}`, `{{senha_forte}}`.
Só dois endereços são reais (Av. Paulista e Praça da Sé, SP): se o seu sistema consulta o CEP de outro lugar, cadastre-o em Massa de dados → Campos.
Se o sistema aceita só um valor específico, cadastre-o em Massa de dados → Campos (ele tem prioridade sobre o gerado).
Os projetos exportados levam os mesmos geradores (`data.rg()`, `data.cnh()`…), e a exportação com "dados fixos" grava valores já gerados.

## O robô aprende e retesta

- **Guarda no projeto:** cada teste gerado vira um caso de teste (tag `autopilot`) com chave estável; a mesma tela gera sempre o mesmo teste.
  Rode o Autopilot quantas vezes quiser: os testes existentes são reexecutados e comparados com a rodada anterior (regressão, corrigido, novo, obsoleto).
- **Aprende o que é novo:** o relatório guarda um mapa do sistema (telas, menu, campos). Telas, itens de menu ou campos novos aparecem como "Novidades",
  ganham testes novos automaticamente e são executados na mesma rodada. Campos vistos nos formulários viram sugestões em Massa de dados.
- **Retestar:** "↻ Retestar o que já está salvo" roda só os testes guardados, sem explorar. Rodadas agendadas e por webhook repetem as opções da última rodada.
- **Percorre o sistema:** com "Regressão completa" ele clica em menus e submenus, entra em cada tela nova e segue testando lá dentro.

## Regressão completa

No Autopilot, marque **Regressão completa** para percorrer o sistema todo: ele segue os links, clica em menus, abas e botões
seguros, descobre telas de SPA e gera um teste de navegação por item de menu e um de clique por aba/filtro/consulta. Qualquer
chamada de API com erro (4xx/5xx, exceto 401/403) derruba o teste e aparece no relatório com a URL e o clique que a provocou.

Segurança: não clica em nada que exclua, envie, pague, confirme, salve ou saia (ex.: Excluir, Sair, Pagar, Enviar). Esses botões
aparecem no aviso do relatório; para testá-los, grave o fluxo no gravador. Use em homologação. Limites: 80 páginas, 12 cliques por
página, 15 minutos.

### Preencher e avançar

Marque também **Preencher e avançar** para o Autopilot preencher os campos e clicar em Avançar/Próximo/Continuar/Salvar/Enviar,
etapa por etapa. Isso **cria dados de verdade** no sistema: use só em homologação. Os textos criados começam com a **tag** (padrão `QA-AUTO`, você escolhe no campo "Tag do que o robô cria").
No fim da rodada o relatório lista o que tem a tag. Marque **Editar o que o robô criou** e/ou **Apagar o que o robô criou** para o robô
mexer só nesses itens (linha com a tag e um único botão de excluir; nada sem a tag é tocado). Mesmo assim ele nunca clica em Excluir, Pagar, Comprar, Cancelar ou Sair.

## Enviar ao QA Manager
Na tela do Autopilot, abra **Enviar ao QA Manager**, informe o endereço da API (ex.: `https://qa-manager-api.onrender.com`), o e-mail e a senha (você digita; fica criptografada) e clique em **Salvar** e **Testar conexão**. Depois de uma rodada, **Enviar ao QA Manager** cria lá um projeto só do robô (com a tag), os casos, um ciclo com os resultados e os bugs. **Apagar o que o robô enviou** remove só o que ele criou.

## Banco de dados: migrations

A migration inicial (`backend/prisma/migrations/0001_init`) já vem no projeto e foi aplicada num PostgreSQL de verdade para conferir.
Ao subir, o backend roda `prisma migrate deploy`. Bancos antigos (criados via `db push`) são reconhecidos sozinhos: a
migration inicial é marcada como aplicada, sem apagar nada. Versione a pasta `backend/prisma/migrations` no Git.

Quando você mudar o `schema.prisma`, crie uma migration nova no seu PC: `cd backend && npx prisma migrate dev --name descricao`.
O teste `npm test` (migrations.test.ts) falha se o schema e as migrations ficarem diferentes, então você não esquece.

## Casos manuais viram teste automático (v15)
Escreva os passos em português (verbos: Acessar, Clicar em, Preencher, Selecionar, Marcar, Aguardar) e o resultado esperado com o texto entre aspas ou "abre a tela X". Na próxima rodada o Autopilot traduz, executa e reexecuta. O que não for entendido aparece em "Casos que precisam de revisão".

## Cadastro com e-mail descartável (v16)
Defina `DISPOSABLE_EMAIL_DOMAIN` (padrão yopmail.com) e `DEFAULT_SIGNUP_PASSWORD` (padrão @Senha123). Nos casos manuais: Preencher E-mail → Preencher Senha → Clicar em Cadastrar → Ler o código recebido no e-mail → Informar o código no campo Código. A leitura das caixas públicas depende do HTML dos sites (captcha/mudanças podem quebrar).

## Medir o robô (v18)
`cd backend && npm run battery` sobe um sistema com bugs conhecidos e mostra quantos o robô achou (e se acusou algo certo). Rode depois de cada mudança no rastreador. Opções novas na tela do Autopilot: **Permissões** e **Segurança básica** (use só em sistemas autorizados).

## IA opcional (v21)
Nada obriga a ter IA. Para ligar: `ANTHROPIC_API_KEY=...` **ou** um modelo local gratuito compatível com OpenAI, por exemplo Ollama: `AI_BASE_URL=http://localhost:11434/v1` e `AI_MODEL=llama3.1`. Com IA o robô revisa o conteúdo das telas, sugere casos, reescreve passos que não entendeu e entende frases livres no chat.

## Celular e tablet

Ligue **Celular e tablet** nas opções do Autopilot para testar cada tela em 375×667 e 768×1024. O robô aponta rolagem horizontal, elementos cortados e alvos de toque menores que 24 px. É emulação do navegador (como o modo dispositivo do Chrome): pega bem problemas de layout, mas não substitui um teste em aparelho real (gestos, teclado do aparelho, desempenho).

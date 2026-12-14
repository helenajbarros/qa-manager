# Roadmap — do MVP entregue até "Enterprise"

## ✅ Modo sem IA / heurístico (entregue)
Todo agente que dependia da API da Anthropic (QA, Executor, Investigador, Documentação) agora
tem uma versão de fallback determinística, que roda automaticamente quando `ANTHROPIC_API_KEY`
não está configurada:
- **`ai-provider.ts`** — ponto único que checa se há chave configurada (`hasAIProvider()`)
- **`fallback-agents.service.ts`** — versões heurísticas de QA (template happy path/negativo/edge
  case), Executor (esqueleto de script com TODOs nos seletores) e Investigador (regras sobre
  status HTTP 5xx/401/404 e padrões de erro de JS)
- **`document-template.service.ts`** — Agente de Documentação monta o Markdown direto dos dados
  do banco, com template fixo por tipo, sem precisar de um LLM escrever a prosa
- `/health` expõe `aiEnabled`, e cada tela de agente mostra um selo (✨ Modo IA / ⚙️ Modo
  heurístico) — sem precisar abrir o `.env` pra saber em que modo está rodando
- Nenhum outro código precisa mudar pra ligar a IA depois — é só configurar
  `ANTHROPIC_API_KEY` e reiniciar o backend

## ✅ V0 — MVP (entregue neste projeto)
- Auth (login/registro, JWT)
- CRUD de Projetos, Casos de Teste, Bugs
- Dashboard com métricas reais (cobertura, execuções, bugs por severidade)
- Agente QA: gera casos de teste via IA a partir de texto livre

## ✅ V1 — Execução automatizada (parcial, entregue)
- Agente Executor: a IA gera um script Playwright a partir dos passos do caso de teste
  (`POST /test-cases/:id/generate-automation`) e depois o script roda de verdade num
  browser headless (`POST /test-cases/:id/execute`), gravando o resultado em `Execution`
- Screenshot como evidência salvo em disco e servido via `/uploads`
- Se a execução falha, um `Bug` é criado automaticamente com a evidência anexada
  (versão simplificada do Agente Investigador)

### ✅ V1 fechado — todos os itens pendentes foram entregues
- Fila de jobs (Redis + BullMQ) — ver seção própria mais abaixo
- Vídeo da execução — gravado sempre, mas só fica salvo em disco (`uploads/videos`) se o teste
  falhar; se passar, o vídeo temporário é descartado automaticamente, pra não acumular espaço.
  Aparece direto no card do resultado (Casos de Teste) e no card do bug que ele originou
- Notificação via Slack quando um teste falha ou termina — ver seção de Integrações
- Execução em lote — ver seção própria mais abaixo

## V2 — Requisitos e planos inteligentes
- Agente Analista: sobe um PDF/URL, extrai requisitos e já sugere critérios de aceitação
- Geração de casos de teste a partir de Swagger/OpenAPI (não só texto livre)
- Matriz de rastreabilidade (Requisito → Caso de Teste → Execução → Bug)

## V3 — Visual, Exploratório, Investigador

### ✅ Agente Visual (entregue)
- Botão "Definir baseline visual" salva o screenshot da última execução como referência
- Toda execução seguinte compara pixel a pixel com esse baseline (`pixelmatch` + `pngjs`)
- Gera uma imagem de diff destacando em vermelho o que mudou, com o % exato de pixels diferentes
- Diferença acima de 1% reprova o teste automaticamente e abre um bug com as duas imagens anexadas
- Mudança de dimensões da página (ex: elemento novo empurrou o layout) é tratada como 100% de diferença

### ✅ Agente Exploratório (entregue)
- Nova tela "Exploração (IA)" — inicia uma sessão que navega sozinha a partir da URL base do
  projeto, seguindo links do mesmo domínio (BFS, com limite de páginas e profundidade)
- Para cada página visitada: título, screenshot, quantidade de links/formulários encontrados,
  erros de console/JS e requisições HTTP com erro (status >= 400)
- Por segurança, só SEGUE links (GET) — não preenche/envia formulários automaticamente ainda
  (isso fica pra próxima fase, como interação opt-in, pra não arriscar ações destrutivas)
- Página com erro encontrado já abre um bug automaticamente, com a análise do Agente Investigador

### ✅ Agente Investigador (entregue, versão completa)
- Toda execução automatizada agora captura, durante o teste: logs de console/JS do navegador e
  requisições HTTP que retornaram erro (>= 400) — não só o erro final da asserção
- Quando um teste falha (funcional ou regressão visual), essas evidências vão para a IA, que
  responde com: causa provável, área do sistema mais provavelmente envolvida, e uma sugestão de
  correção específica — tudo isso já preenchido automaticamente no bug criado
- O mesmo fluxo roda para os erros encontrados pelo Agente Exploratório
- Sem `ANTHROPIC_API_KEY` configurada, o bug ainda é criado normalmente — só não vem com a análise

### ✅ Fila de jobs (entregue — fecha o item pendente do V1)
- Redis + BullMQ: execução de teste e sessão de exploração agora rodam em background, a
  requisição HTTP só cria o registro (status `PENDING`/`RUNNING`) e enfileira o job
- Workers rodam embutidos no mesmo processo do backend (ver `src/workers/`), por simplicidade —
  pra escalar de verdade, mova pra um serviço separado no docker-compose (mesma imagem, comando
  `node dist/workers/...`) e ajuste a concorrência
- Frontend faz polling (a cada 1.5-2s) até a execução/exploração sair de PENDING/RUNNING — a
  tela não trava mais enquanto o browser headless roda

### ✅ Interação com formulários no Agente Exploratório (entregue, com preenchimento inteligente e múltiplos formulários)
- Checkbox opt-in "Testar formulários" na tela de Exploração — desligado por padrão
- Quando ligado, preenche e envia TODOS os formulários de cada página (até 5 por página, limite
  de segurança pra não rodar indefinidamente em páginas atípicas) — não só o primeiro
- Se o envio de um formulário navegar pra outra página, os formulários restantes daquela página
  são pulados (os handles ficam inválidos); a página de destino é catalogada normalmente como
  qualquer outra no crawler
- O valor de cada campo é inferido pelo name/id/placeholder/aria-label/label associado — reconhece
  CPF e CNPJ (gerados com dígito verificador válido, pra não travar em validação), telefone,
  celular, CEP, data de nascimento, endereço/bairro/cidade/UF, cartão de crédito/CVV/validade,
  nome/sobrenome, empresa, cargo, valor/quantidade, mensagem/observação, entre outros — em vez de
  só um texto genérico. Campos não reconhecidos caem no preenchimento padrão por tipo (email,
  senha, número, data, texto)
- Pensado para rodar em ambiente de homologação, onde o envio real do formulário é esperado

### ✅ Login automático / sessão autenticada no Agente Exploratório (entregue)
- Tela Projetos → Editar → "Login automático": usuário/e-mail + senha de teste, e opcionalmente
  uma URL de login diferente da URL base
- Antes de começar o crawl, o Agente Exploratório faz login uma vez (localiza o campo de senha do
  formulário e usa o campo de texto/e-mail anterior a ele como usuário) usando um `BrowserContext`
  compartilhado — os cookies de sessão persistem nas páginas seguintes, permitindo explorar áreas
  autenticadas do sistema, não só as públicas
- O resultado da tentativa de login (sucesso ou o motivo da falha) fica salvo na sessão e aparece
  na tela, mesmo em modo heurístico (não depende de IA)
- Senha armazenada em texto puro no banco (mesmo padrão das Integrações) — usar só credenciais de
  teste/homologação

### ✅ Execução em lote (entregue)
- Tela Casos de Teste: checkbox por caso automatizado + "Selecionar todos automatizados"
- Botão "Executar selecionados" enfileira todos de uma vez e roda em paralelo (o worker processa
  até 2 simultaneamente, o resto aguarda na fila — evita abrir dezenas de Chromium ao mesmo tempo)
- Resumo ao vivo: quantos concluíram, quantos passaram, quantos falharam, atualizando durante a
  execução (cada caso faz seu próprio polling independente)

### Pendente
- Aprovar/rejeitar regiões específicas do diff visual (ex: ignorar um relógio que muda a cada execução)
- Agrupar execução em lote por Test Plan (hoje é seleção livre de casos, não por plano formal)

## V4 — Integrações e relatórios

### ✅ Agente de Documentação (entregue)
- Nova tela "Documentação (IA)" — gera 6 tipos de documento em Markdown a partir dos dados
  REAIS do projeto (não de um template genérico): Plano de Teste, Release Notes, Documentação
  Técnica, Manual do Usuário, Documentação da API e Wiki do Projeto
- Cada tipo monta um contexto diferente do banco antes de chamar a IA — ex: Release Notes usa
  bugs corrigidos + execuções recentes; Manual do Usuário usa as páginas da última exploração
  automática (ou os casos de teste funcionais, se não houver exploração ainda)
- Documentos ficam salvos no projeto (histórico) e podem ser baixados como `.md`

### ✅ Integrações — GitHub, Jira, Slack (entregue)
- Tela "Integrações" — configuração por projeto (owner/repo/token do GitHub, baseUrl/email/
  apiToken/projectKey do Jira, webhook URL do Slack). Segredos mascarados ao listar
- Todo bug criado — pelo Executor, Visual, Investigador, Exploratório ou manualmente — já
  sincroniza automaticamente: abre issue no GitHub e/ou Jira (se configurados) e guarda o link em
  `Bug.externalIssueUrl`, e notifica no Slack
- Tudo best-effort: se uma integração falhar ou não estiver configurada, não trava o fluxo

### ✅ Notificação quando um job da fila termina (entregue)
- Reusa a integração Slack: toda execução de teste concluída (✅/❌) e toda sessão de exploração
  concluída/com falha notifica no canal configurado do projeto

### ✅ Exportar documentos em PDF/DOCX/PPTX (entregue)
- Botões de exportação na tela "Documentação (IA)", ao lado do "Baixar .md"
- PDF: renderiza o Markdown como HTML e usa o Chromium headless (já usado pelo Executor/
  Exploratório) para gerar o PDF — sem depender de serviço externo
- DOCX: gerado com a lib `docx`, preservando títulos/subtítulos/listas
- PPTX: gerado com `pptxgenjs` — cada `#`/`##` do Markdown vira um slide novo, o resto vira bullets

### ✅ Dashboards compartilháveis via link público (entregue)
- Botão "Gerar link público do dashboard" em Projetos — cria um token e expõe
  `/public/:token/dashboard`, sem autenticação
- Só expõe métricas agregadas (contadores, % de automação, bugs por severidade, taxa de sucesso)
  — nunca bugs individuais, casos de teste ou dados de usuário
- Link pode ser revogado a qualquer momento (gera um 404 imediato pra quem tinha o link antigo)

### ✅ Relatório de Bugs para download (entregue, com evidências embutidas e passos)
- Botões "Relatório PDF", "Relatório DOCX" e "CSV" na própria tela de Bugs
- Determinístico (sem IA) — lista os bugs reais do projeto, com resumo por severidade/status
- Cada bug traz: descrição, ambiente/URL onde foi encontrado, os passos do caso de teste que
  originou o bug (quando veio de execução automatizada), passos para reproduzir (quando registrado
  manualmente), evidências (prints) EMBUTIDAS de verdade no PDF/DOCX (lidas direto da pasta
  `uploads`, não só um link — se o arquivo já não existir mais, o relatório avisa em vez de quebrar),
  causa provável e correção sugerida do Agente Investigador, e o link da issue externa
- Formulário manual de bug agora separa Descrição, Passos para reproduzir e Ambiente/URL em campos
  próprios (antes vinha tudo misturado num campo só)
- CSV pensado pra abrir direto no Excel/Google Sheets e filtrar/ordenar por conta própria

### Pendente
- GitLab e Azure DevOps (hoje só GitHub e Jira)
- Teams e Discord (hoje só Slack)
- OAuth nas integrações (hoje é token/webhook direto — funciona, mas OAuth seria mais seguro e
  não exige o usuário gerar um Personal Access Token manualmente)
- Fila de jobs assíncrona pra geração de PDF/PPTX de documentos muito longos (hoje é síncrono na
  requisição — ok pra documentos de texto, mas pode valer mover pra fila se ficarem enormes)

## V5 — Enterprise
- RBAC completo por rota + auditoria automática de todas as mutações
- SSO (SAML/OIDC)
- Marketplace de agentes (agentes customizados por cliente)
- Multi-tenant real (isolamento por organização)

## Monetização (sugestão de estrutura, não implementada)
- **Free**: 1 projeto, 50 casos de teste, sem automação
- **Pro** (por usuário/mês): projetos ilimitados, Agente QA, execuções manuais
- **Business**: + Agente Executor, integrações, relatórios avançados
- **Enterprise**: SSO, auditoria, SLA, multi-tenant, marketplace de agentes

Isso é só uma referência — pricing real depende de custo de infra (principalmente
chamadas de IA e execução de browsers headless, que são os itens mais caros).

## Pendências de segurança e qualidade (próximos passos)

- [ ] Criptografar `authPassword` (login automático do projeto) em repouso — hoje fica em texto no banco.
- [ ] Executar os scripts em processo/container isolado (hoje rodam no processo do backend, protegidos só pela validação de `script-safety.service.ts`).
- [ ] Teste de ponta a ponta (Playwright contra uma página local) cobrindo gravar → gerar → executar.
- [ ] Testes de rotas com banco (Postgres/Redis no CI).
- [ ] Gravador: capturar upload de arquivo, arrastar e soltar, iframes e mais de uma aba.
- [ ] Trocar `prisma db push --accept-data-loss` por migrations versionadas (`migrate deploy`) antes de usar em produção.

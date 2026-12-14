## v28.52 — Caso sugerido pela IA não vira módulo
- Casos sugeridos pela IA agora entram no módulo real (descoberto pelo texto, entre os módulos do projeto; sem pista vai para "Geral"). Acabou o módulo "IA · sugeridos / negativo / limite". A origem fica só na tag `ia-sugerido`.
- Aceitar a mesma sugestão de novo continua não criando cópia (agora conferido pelo título e pela tag).
- Casos antigos que já estão em módulos "IA · …" não são movidos sozinhos.

## v28.51 — Tela do Autopilot mais simples (nada removido)
- **Tipo de rodada** logo acima do botão Rodar: Rápida, Completa e Só permissões (antes ficavam escondidas dentro das opções). Ligam as mesmas opções de antes.
- **"Vai fazer:"** resumo sempre atualizado do que a rodada vai executar e se ela grava ou não dados no sistema.
- **Gravar dados no sistema** (só homologação) agora fica recolhido, com o modo atual no título; abre sozinho quando você desliga o "Só conferir".
- **Nomes mais claros**: "Opções da rodada" virou "Ajustar a rodada (opcional)"; "Telas carregam" virou "Páginas abrem sem erro".
- O toggle "Regressão completa" repetia o "Exploratório" (era o mesmo botão duas vezes) e foi unificado em "Exploratório".
- As três colunas de opções ganharam o mesmo visual.

## v28.50 — Bugs que voltaram
- Cada bug agora guarda quantas vezes voltou (`reopenCount`) depois de Em revisão ou Fechado. Soma em todos os lugares onde o robô reabre um bug (reteste, dados próprios, permissões).
- **Bugs**: caixinha "↩ Só os que voltaram" e etiqueta "↩ Voltou" (×N se mais de uma vez).
- **Dashboard**: cartão "Bugs que voltaram".
- **Atenção ao atualizar**: tem uma migration nova (`0002_bug_reopen_count`), aplicada sozinha no `.\iniciar.bat`. Os bugs que já estão Reabertos contam como 1 volta; o histórico anterior não dá para reconstituir.

## v28.49 — Bug da exploração ganha caso de teste
- Bug achado na exploração autônoma não tinha caso de teste. Agora o robô cria o caso do cenário ("Página /x — carrega sem erros", com a mesma chave do gerador) ou reaproveita o que já existe, e liga o bug a ele.
- A próxima rodada do Autopilot completa o roteiro automático desse caso, sem duplicar. Com o caso, o bug entra no reteste e nos ciclos enviados ao QA Manager.
- Se a criação do caso falhar, o bug continua sendo criado normalmente (só aparece um aviso no log).

## v28.48 — Alerta de erro já corrigido em outro ambiente
- Se um teste falha em um ambiente (ex.: Homologação) mas já tinha falhado e DEPOIS passado em outro (ex.: Staging), o envio ao QA Manager avisa: no ciclo ("JÁ CORRIGIDO EM OUTRO AMBIENTE"), num comentário no bug e nos avisos da rodada. Significa que a correção provavelmente ainda não foi publicada naquele ambiente.
- Não alerta se o erro voltou a falhar no outro ambiente, nem se nunca falhou lá.

## v28.47 — Reteste entre ambientes
- O reteste prefere a rodada anterior do mesmo ambiente; se não houver, compara com a mais recente de outro ambiente (ex.: homologação com staging), porque o código costuma subir de um para o outro. O ciclo mostra "(ambiente Staging)" e um aviso explica a base.

## v28.46 — Ciclo por ambiente
- O ciclo enviado ao QA Manager agora leva o ambiente testado no nome (ex.: `QA-AUTO Staging Rodada …`, `QA-AUTO Homologação Reteste #2 …`), reconhecido pelo endereço (staging/stg, homolog/hml/uat, dev, qa/teste). Endereço de produção ou desconhecido continua sem rótulo.
- O reteste só compara com rodadas do MESMO ambiente: o que subiu só para staging não vira "falha nova" em homologação.
- A escolha manual (`options.envLabel`) vence o endereço.

## v27

## v28.45
- Aberto pelo QA Manager dentro de um projeto, o Autopilot agora mostra **só aquele projeto** (nesta aba do navegador), em todas as telas que listam projetos. Um aviso no topo diz "mostrando só o projeto X" e tem o botão "Ver todos os projetos". Abrir o Autopilot direto, sem passar pelo QA Manager, continua mostrando todos.
- Se o projeto do QA Manager não estiver ligado a nenhum do Autopilot, nada é escondido; só aparece o aviso explicando.

## v28.44
- Abrir o Autopilot pelo menu do QA Manager agora já cai no **mesmo projeto**: o QA Manager passa o projeto selecionado, e o Autopilot escolhe o projeto ligado a ele (o de destino em "Enviar ao QA Manager") ou, sem vínculo, o de mesmo nome. Se não achar, mostra um aviso e mantém o projeto que estava aberto. Nova rota: GET /api/autopilot/qa-manager/match.

## v28.43
- "Enviar entendimento ao QA Manager" agora também leva o **mapa de telas** (telas, campos e itens de menu vistos pelo robô) e o **resumo da última rodada concluída** (quantos testes, passaram, falharam e quais falharam, só título e módulo; sem mensagem de erro nem URL). Assim o chat do QA Manager responde "como foi a última rodada?" e "quais telas o robô mapeou?". Precisa do QA Manager v1.12.5 ou mais novo para responder; o envio já funciona com o v1.12.x.

## v28.42
- Novo botão "Enviar entendimento ao QA Manager" (no cartão do QA Manager): envia o que o robô aprendeu (regras de negócio, campos e valores aceitos, telas públicas, falsos alarmes e os casos de teste) ao projeto escolhido no QA Manager (por exemplo, o PTHI). O chat de ajuda do QA Manager (v1.12+) passa a responder "o que o robô aprendeu".
  - Precisa do projeto do QA Manager escolhido e do login de admin ou gerente (o QA Manager só aceita esse envio dessas funções).
  - Reenviar substitui o texto anterior (não duplica). Cada texto tem no máximo 19 mil caracteres; se não couber, avisa quantas linhas ficaram de fora.
  - Não envia senha, token nem dado de pessoa, e o QA Manager ainda mascara segredos ao receber. Os valores de exemplo dos campos vão como estão cadastrados: revise antes de enviar se tiver dado real.

## v28.41
- Print do ERRO com marcação: quando um teste falha, o robô tira uma cópia do print com caixas vermelhas em volta do que o erro cita (texto, campo, botão, seletor) e uma faixa no topo com o motivo. É um desenho por cima (a página não é alterada) e some logo depois. O bug leva esse print no lugar do normal; o print limpo continua guardado e é o usado para comparação e baseline. Falha de CRUD (editar/excluir) marca o item onde a operação falhou. Se não houver o que marcar, a faixa diz o motivo; se algo falhar, vale o print normal.

## v28.40
- Revisão de usabilidade (sem remover nada): 
  - "Depois da rodada: revisar e enviar": o envio ao QA Manager agora aparece na tela do Autopilot, logo abaixo do resultado da rodada concluída (continua também em Avançado). O envio segue manual.
  - "Rodar sozinho" virou uma linha de status na tela principal; a configuração (agendar, frequência, horário) e o link ficam em CI/CD.
  - Rótulos mais claros: "Rodar como" → "Entrar como", "Quem explora" → "Explorar com", "Robô (regras)" → "Robô (regras fixas)", e uma linha explicando a diferença entre Rodar e Retestar.

## v28.39
- Bugs abertos ou reabertos por rodada AUTOMÁTICA (horário ou link de CI/deploy) ganham a marca de origem: selo "🔁 agendada" / "🔁 CI/deploy" em Bugs, filtro "Só de rodada automática / manual", e a linha "Origem: rodada automática (...)" no fim da descrição (vai junto ao QA Manager e ao ClickUp). Rodada manual não marca.
- CI/CD → Execuções automáticas: cada rodada lista os bugs que abriu ou reabriu, com atalho para enviar (o envio continua manual, com revisão).

## v28.38
- Novo menu "CI/CD" (em Mais): explicação em palavras simples; Conexão (horário agendado + link de webhook para copiar, mostrar/ocultar e gerar novo; aviso quando o link usa localhost e o GitHub/GitLab não alcança); modelos de pipeline para GitHub Actions e GitLab CI (o link vai como segredo, nunca no arquivo); e "Execuções automáticas" com as rodadas agendadas ou disparadas por link (quando, origem, situação, testes, duração) e o log de cada uma. Atualiza sozinho enquanto houver rodada em andamento.
- Novo endpoint GET /autopilot/automation?projectId=.

## v28.37
- Bugs de CRUD (editar/excluir item criado pelo robô) agora trazem a seção "DADOS PARA TESTAR": perfil usado, login e senha (a senha só em homologação/teste, como nos outros bugs; fora disso fica oculta) e a pré-condição de estar logado com o perfil. Antes só os bugs dos testes comuns tinham essa seção.

## v28.36
- Bugs de CRUD (editar/excluir item criado pelo robô que falha) agora têm print da tela no momento da falha: o link (Drive/R2, se ligado) vai na seção EVIDÊNCIAS do bug e na lista de evidências. Antes esses bugs saíam sem print. Se não der para tirar o print, o bug sai igual.

## v28.35
- Avançado: abas separadas em "Deste projeto" (com o seletor de projeto: Enviar ao QA Manager, Enviar casos ao PTHI, Dados criados pelo robô, Eficácia, Entendimento do sistema) e "Geral" (Usuários, Chave da IA, Dashboard, Integrações — valem para todos os projetos, sem seletor). Lembra a última aba usada.

## v28.34
- Relatório de bugs em Markdown (PDF/Word): links de evidência (Drive, HAR) viram link comum em vez de imagem embutida que aparecia quebrada. Imagem de verdade (.png/.jpg/.webp) continua embutida.

## v28.33
- Relatório de bugs (PDF, Word, Markdown e CSV) ganha a seção "Rede (o que a tela recebeu)": quantas chamadas de dados foram vistas, chamadas com erro (HTTP), parâmetros em base64 decodificados e valores que mudam entre os passos. Só o resumo, sem corpos de resposta e com segredos mascarados; o registro completo continua no botão "🌐 Network" do bug. No CSV, duas colunas novas: "Chamadas com erro" e "Mudanças entre passos". Bug sem dados de rede sai igual a antes.

## v28.32
- "🌐 Network" nos bugs e "Ver rede e console" no histórico: para QUALQUER projeto, vê as chamadas que a tela fez (método, status, endereço, tempo, tamanho), a resposta, a requisição e o console da execução, como a aba Network do DevTools. Filtros Fetch/XHR, Tudo e Só erros, busca por endereço ou texto da resposta, base64 decodificado e botões de copiar.
- Privacidade: senha, token, chave e JWT saem mascarados, e também CPF, CNPJ, e-mail e telefone. O registro fica em pasta oculta que o servidor não serve, só abre com login, e nada vai para Drive, QA Manager ou ClickUp. Padrão: só execuções que falham, por 14 dias (`NETWORK_LOG=all|failed|off`, `NETWORK_LOG_DAYS`).
- A leitura de rede nunca atrasa o teste: no máximo 3 s por corpo e 5 s no total.

## v28.31
- Medições e nota de investigação 100% gerais: removidos os modelos de consulta específicos de um sistema. A seção de dados externos virou um espaço para preencher. Testes novos com outro exemplo (etapas de checkout) garantem que nada do caso original vaza para a nota.

## v28.30
- Medições da tela: ao executar, o robô guarda as chamadas de dados (fetch/XHR) e decodifica parâmetros em base64 (texto que começa com `eyJ`, JSON em base64), mostrando o valor que MUDA de um passo para o outro (ex.: evento 1842 → 1824). Corpos de resposta ficam só na memória; CPF, CNPJ, e-mail, token e senha saem mascarados.
- O bug ganha a seção "MEDIÇÕES DA TELA" quando houver parâmetro decodificado.
- Bugs → botão "📝 Nota de investigação": rascunho em Markdown (cabeçalho, perguntas, valores medidos, método, conclusão, evidências a anexar) para colar em qualquer sistema de chamados, e-mail ou conversa. O robô não consulta o banco; modelos de SELECT só aparecem quando há `eventos`/`is_fluxo_legado`.

## v28.29
- README do projeto exportado ganha a seção "Novidades desta exportação": testes novos, testes cujo código mudou e testes que saíram desde a exportação anterior (por formato). O histórico das últimas 10 vai em `NOVIDADES.md`. Só em exportação completa; com testes escolhidos na lista nada muda. A tela de exportar mostra o resumo ("Desde a última exportação: …").
- Se o histórico falhar por qualquer motivo, a exportação continua normalmente.

## v28.28
- Projeto Cypress exportado roda em outro ambiente sem editar os testes: `.env.homolog` / `.env.producao` (copie dos `.example`) com `npm run test:homolog` e `npm run test:producao`; qualquer nome vale com `npx cypress run --env ambiente=<nome>`.
- `cypress/support/mapa.ts`: troque endereços de tela e textos esperados num só lugar (vazio = nada muda).
- Antes de rodar, o projeto avisa se falta senha no .env ou se a URL do ambiente não abre.

## v28.27
- Exportação Cypress fiel ao que o robô testa: campo pelo rótulo, janela (modal) aberta, texto esperado na tela, botão de confirmar, verificação de texto quebrado (NaN, undefined, acentos), teste de tabelas e "acesso negado" agora viram código Cypress de verdade (ajudantes em cypress/support/robot.ts), em vez de `it.skip` + TODO. O projeto exportado passa em tsc, eslint e prettier.
- Nova opção "Pronto para o cliente" (ligada por padrão): sem comentários "falhou na última rodada", sem o resultado da plataforma no README e sem o arquivo PLATFORM-RESULT.md.

## v28.26
- Script do Google Drive: confere que está implantado na conta do robô (qaautopilot73@gmail.com); em outra conta recusa o envio.

## v28.25
- Bug "A CONFIRMAR": achado duvidoso (caso sugerido pela IA com indício de sistema, teste que parece desatualizado, ou cenário que promete uma ação mas só abriu a tela) sai com "[A CONFIRMAR]" no título e uma seção explicando o motivo; o QA reproduz antes de tratar como defeito. No ClickUp (QA Manager v1.8.12) vai com a tag a-confirmar.
- Reaproveitar o que o robô criou: se já existe item QA-AUTO na tela (visto no registro), o teste de cadastro preenche o formulário mas NÃO envia, para não criar outro; a rodada avisa quais telas foram reaproveitadas. Edição e exclusão continuam atuando nos itens existentes.

## v28.24
- Evidências por link (opcional, Google Drive de uma conta do robô — sem cartão — ou Cloudflare R2): print (comprimido) e HAR sobem para o R2 e só o link vai no bug; não enche ClickUp nem o banco do QA Manager. Vídeo continua local.
- Limpeza: evidência de bug FECHADO há mais de 5 dias (configurável) é apagada do R2; se o bug reabrir antes, a contagem zera. Botões "Testar armazenamento" e "Limpar evidências antigas". Guias: docs/EVIDENCIAS_DRIVE.md (Drive, via mini-script docs/drive-uploader.gs) e docs/EVIDENCIAS_R2.md.

## v28.22
- Reteste no envio ao QA Manager: tipo do envio (automático / rodada inicial / reteste). No reteste o ciclo vira "Reteste #N", compara com a rodada anterior dos mesmos casos e mostra: passaram agora (bug vai para "Em revisão"), continuam falhando, falhas novas e os que seguem passando.
- Bug que continua falhando no reteste recebe um comentário no QA Manager: em que ponto falhou, o erro de agora e se é o mesmo erro ou mudou.
- Se o erro MUDAR no reteste, o robô abre um bug novo vinculado ao anterior (relação nos dois sentidos no QA Manager) e deixa o antigo aberto com aviso.

## v28.21
- QA Manager: bug em revisão (teste passou no reteste) agora vai com o status "Em revisão" (antes ia como "Corrigido"). Requer QA Manager v1.8.11.

## v28.20
- Bug: seções "LINK DE ACESSO" (endereço da tela) e "PRÉ-CONDIÇÕES" (as do caso + perfil logado + ambiente no ar).

## v28.19
- Bug: volta a seção "DADOS PARA TESTAR" (perfil, login, senha só em homologação/staging, e valores digitados) para o dev reproduzir com os mesmos dados.
- Bug: "Passos para reproduzir" agora mostra o que o robô realmente fez, lendo o script executado: acessar a tela, clicar no botão “X”, preencher o campo “Y” com “Z” (senha mascarada nos passos).

## v28.18
- Bugs mais diretos: título "[API|FRONT-END|BACK-END] Módulo — o que falha" (ex.: "POST /rota retorna 400 (campo “status” obrigatório não foi enviado)"; o motivo vem do corpo da resposta da API). Resumo diz claramente se é problema de API, tela ou servidor. Descrição enxuta (resumo, passos, esperado × atual, evidências, causa provável) e sem login/senha. Bugs antigos continuam sendo reconhecidos (sem duplicar).

## v28.17
- Bugs: seção "IMPACTO E QUANDO COMEÇOU" (quem/quanto/onde, última vez que passou, mudanças vistas no sistema entre as rodadas) + campos para o QA completar.


## v28.16
- ClickUp: bug vira task (só manual). Integrações → ClickUp: token (criptografado) e escolha da lista/board. Bugs: caixinha por bug, marcar todos da tela e "Enviar ao ClickUp como task" com confirmação. Bug enviado guarda o link da task e não é enviado de novo.


## v28.15
- Apagar bugs duplicados: agrupa só pelo título (que já leva módulo e teste), para pegar também bugs ligados a casos duplicados diferentes.


## v28.14
- QA Manager: botão "Apagar bugs duplicados do robô" (pré-visualiza e confirma; mesmo título + mesmo caso; só bugs com a tag) e o envio reaproveita bugs que já existem lá em vez de criar outro.


## v28.13
- Casos sugeridos pela IA (tag ia-sugerido) que só "não acharam o elemento/texto esperado" não abrem mais bug: vão como "teste a revisar". Só viram bug se houver erro de API/JS.


## v28.12
- Avançado → "Dados criados pelo robô": registro do que o robô criou no sistema testado (tag), com 1ª/última conferência e situação.


## v28.11
- Avançado: a aba "Enviar casos ao PTHI" (cenários dentro do próprio sistema testado) voltou a aparecer.


## v28.10
- Autopilot: painel "Tipos de teste" (telas carregam, formulários, login, exploratório) com combinações prontas (Rápida, Completa, Só permissões).


## v28.09
- Bugs: o título mostra a camada — [FRONT-END], [API] ou [BACK-END] — além de [MOBILE], [SEGURANÇA], [ACESSIBILIDADE], [PERFORMANCE]. Bugs antigos continuam sendo reconhecidos (sem duplicar).


## v28.08
- Enviar ao QA Manager: opção "só casos novos" (marcada por padrão) e reconhecimento dos casos que já existem lá (pela chave), sem criar cópia mesmo se o registro local se perdeu.


## v28.07
- Casos sugeridos pela IA: aceitar de novo a mesma sugestão não cria cópia.


## v28.06
- Chave da IA: botão Ligar/Desligar IA (a chave continua guardada; desligada, o robô usa só as regras).


## v28.05
- QA Manager: botão "Apagar duplicados do robô" (pré-visualiza, confirma, mantém um caso por título+módulo, só itens com a tag, e registra os que ficam).


## v28.04
- Casos e bugs mais completos: passos enriquecidos (login do perfil, tela, esperado por passo, verificação final) no caso enviado ao QA Manager e nos "passos para reproduzir" dos bugs. Não muda o que o robô executa.


## v28.03
- Casos no QA Manager: descrição com módulo/tipo/perfil/objetivo, passos completos e resultado esperado derivado do título (em vez de "O teste deve passar sem erros").


## v28.02
- Envio de bugs ao QA Manager: 3 por vez, com contador (x/y); contagem "casos/bugs lá" atualiza durante o envio.


## v28.01
- QA Manager: execuções do ciclo são criadas em lotes de 20 com conferência (evita estourar o tempo com centenas de casos).


## v28.00
- Apagar o que o robô enviou: escolha o que remover (bugs, ciclos, casos de teste e módulos); o que ficar desmarcado permanece no QA Manager. Padrão: apaga bugs e ciclos e mantém os casos.


## v27.99
- Enviar ao QA Manager: o card abre sozinho ao voltar durante/depois de um envio e o título mostra o andamento.


## v27.98
- Enviar ao QA Manager: ao voltar para a aba, mostra também o erro do último envio que falhou.


## v27.97
- Eficácia: explica por que a IA não aparece (nunca pedida, cancelada, falhou, rodou como robô).


## v27.96
- Eficácia: cores fixas (roxo = Robô, verde = IA), rótulo em cada barra e aviso quando só há um dos dois para comparar.


## v27.95
- QA Manager: timeout de 60s com até 3 tentativas (Render lento/dormindo); 3 envios simultâneos; rodada antiga envia também os bugs já corrigidos/fechados com o status certo.


## v27.94
- Enviar ao QA Manager roda em segundo plano (continua se sair da aba), mostra o andamento (casos x/y, resultados x/y), envia 5 itens ao mesmo tempo e registra o que já criou durante o envio.


## v27.93
- QA Manager: o que o robô cria fica registrado mesmo se o envio falhar no meio; "Apagar o que o robô enviou" ativa também quando só há ciclo/módulo.


## v27.92
- Chave da IA: gasto estimado (7/35 dias), preço editável por milhão de tokens e saldo aproximado do crédito informado.


## v27.91
- Histórico: apagar uma rodada (lixeira) ou todas as antigas mantendo as N mais recentes.


## v27.90
- Enviar ao QA Manager: escolha qual rodada concluída enviar (padrão: a última).


## v27.89
- Envio ao QA Manager: quando nenhum bug é enviado, explica o motivo (falhas por ambiente, testes que não terminaram, falhas sem bug aberto).

- **v27.88**: ao abrir um bug (ou outra tela) a partir do relatório e voltar para o Autopilot, a tela reabre a rodada que você estava vendo, e não a mais recente (que podia estar rodando e parecia que o Autopilot tinha começado de novo).
- **v27.87**: "Ver todos os testes": filtro (todos / passaram / não passaram) e, em cada teste, link para a captura da tela final e para o vídeo, inclusive dos que passaram (prova de que o fluxo funciona).
- **v27.86**: relatório mais explicado e caso ↔ bug ligados nos dois sentidos. (1) cada falha mostra "📍 Onde aconteceu" (passo X de Y, a ação, a tela e o que ocorreu, ex.: clicar em Novo Integrante na tela /usuarios: a API respondeu HTTP 400) e "O que isso quer dizer" em português; (2) o relatório mostra o bug ligado a cada falha e abre o caso de teste; na tela Bugs há link para o caso e na tela Casos de teste aparecem os bugs ligados com link (rola e destaca); (3) caixa "Como ler este relatório"; (4) o relatório do cliente (PDF/HTML) inclui o "onde aconteceu".
- **v27.85**: janelas com botão desabilitado até preencher (ex.: "Verificar cadastro" pede o CPF antes de abrir o cadastro): o robô agora preenche o campo e só depois procura o botão; "Verificar", "Consultar" e "Validar" passam a contar como botões de avançar (nunca Excluir/Cancelar).
- **v27.84**: ao voltar para a aba do navegador durante uma rodada, a tela atualiza na hora (o navegador deixa abas em segundo plano quase paradas, e o avanço só aparecia depois).
- **v27.83**: (1) "Rodadas anteriores" agrupadas por dia (Hoje, Ontem, data), com filtros por data, perfil e situação e a descrição do que cada rodada rodou (perfil, robô/IA, só conferir ou gravou, retestou o salvo); (2) testes que NÃO terminaram no tempo limite não são mais contados como "falharam": aparecem à parte ("não terminaram") com aviso.
- **v27.82**: a IA reescreve no máximo 40 casos por rodada (cada reescrita é uma chamada paga); antes não havia teto e uma rodada com centenas de casos manuais gastava o limite diário inteiro.
- **v27.81**: aprovar um achado da IA não duplica o bug: se já existe um bug aberto (aberto, em andamento, em revisão ou reaberto) com o mesmo título, devolve o que já está lá.
- **v27.80**: corrige a TELA BRANCA ao abrir uma rodada cancelada (o relatório parcial não tinha a lista de testes e a tela quebrava ao desenhar); o relatório parcial agora traz tests/pages vazios e a tela tolera relatórios sem testes. Novo ErrorBoundary: se qualquer tela quebrar, aparece um aviso com o erro e botão Recarregar, em vez de página em branco.
- **v27.79**: a IA guarda na Massa de dados os valores de campo que sugeriu e o sistema aceitou (sem erro de API/console e a tela avançou). Só campos reaproveitáveis (texto livre, número, cidade, estado, endereço, CEP, URL); nunca senha, e-mail, CPF/CNPJ, nome ou login. Só cria regra nova (origem "ia", confirmada, editável e apagável); nunca mexe numa regra existente. O robô usa esses valores nas próximas rodadas.
- **v27.78**: rodadas grandes (400 testes) não estouram mais o limite: o tempo de espera dos testes cresce com a quantidade (≈20 s por teste ÷ concorrência, de 25 min a 4 h; antes era fixo em 25 min e o resto ficava "não terminou no tempo limite"); EXECUTION_CONCURRENCY (1 a 6, padrão 2) escolhe quantos testes rodam ao mesmo tempo.
- **v27.77**: a exploração continua de onde parou: a rodada começa pelas telas que as últimas 10 rodadas do perfil ainda não conheciam e só revisita as conhecidas se sobrar limite de páginas. Opção "Explorar tudo de novo desde o início" volta ao comportamento antigo.
- **v27.76**: (1) cancelar não joga fora o aprendizado: a rodada cancelada guarda o mapa do que a exploração já viu (telas, menus, janelas) e ele aparece em Avançado > Entendimento do sistema; (2) "Entendimento do sistema" mostra o endereço de cada tela (/editais) em vez do título repetido.
- **v27.75**: avanço da rodada em números: "Explorando as telas (3/10) — /editais", "IA revisando o conteúdo das telas (4/12)", "IA conferindo os resultados (7/25)" e "Executando testes (12/78)", com barra proporcional e porcentagem.
- **v27.74**: Avançado > Usuários (só admin): criar usuário, trocar perfil, redefinir senha, remover (sempre sobra um admin). Perfis aplicados no servidor: Admin (tudo); Líder de QA (operação completa, inclusive gravar no sistema testado); Analista de QA (roda em "Só conferir", cancela, casos, bugs, ensina o robô, aprova achados da IA, envia ao QA Manager; sem gravar no sistema, agendar ou apagar projeto); Desenvolvedor (vê e atualiza bugs); PO/Cliente/Leitor (só leitura). Novos usuários começam como Analista de QA.
- **v27.73**: IA para várias pessoas. (1) chave, limites e uso só para ADMIN (os outros veem só se a IA está ligada); (2) uso por pessoa: chamadas e tokens por dia, últimos 7 dias (Avançado > Chave da IA); rodadas agendadas e webhooks contam como "Sistema"; (3) limites diários de chamadas por pessoa (padrão 200) e do sistema (padrão 1000), 0 = sem limite; passou do limite, o robô segue só com as regras. Todas as chamadas à API da Anthropic passam pela mesma contagem.
- **v27.72**: botão "■ Cancelar rodada" enquanto roda: para a exploração na próxima tela, tira da fila os testes que ainda não começaram (ficam SKIPPED) e interrompe as próximas rodadas (outros perfis e o "os dois"). A rodada fica "cancelada" na lista. Itens já criados no sistema (com a tag) permanecem.
- **v27.71**: tela Avançado > "Chave da IA": cole a chave (e escolha o modelo), salve, teste e remova sem mexer em arquivo. A chave fica criptografada no volume local (uploads/.private), nunca no zip; se vier do .env, a tela só mostra o estado. /uploads não serve arquivos ocultos.
- **v27.70**: modelo de IA padrão atualizado para claude-sonnet-5-5 em todo o projeto e configurável por AI_MODEL (ex.: claude-haiku-5-5 para gastar menos); AI_MODEL, AI_BASE_URL e AI_API_KEY agora chegam ao backend pelo docker compose.
- **v27.69**: IA mais próxima de um QA manual. (1) IA juíza: nos testes que passaram, lê o texto da tela final e compara com o resultado esperado e as regras de negócio; só vira achado com trecho literal da tela e certeza ≥ 60%; (2) memória dos veredictos: tela igual à da última vez reaproveita o veredito (não gasta IA) e achado descartado não volta; (3) casos novos da IA: negativos, de limite e de permissão, com certeza; (4) "Achados da IA" e "Casos novos" no relatório: você aprova (vira bug ou caso) ou descarta. A IA nunca muda o status do teste sozinha.
- **v27.68**: opção "CRUD completo no sistema todo" (cria, confere, edita e apaga só itens com a tag, em todas as telas, na ordem certa: inscrição antes de edital, edital antes de usuário). Liga tudo de uma vez e grava de verdade.
- **v27.67**: IA + robô. (1) Opção "Quem explora": Robô (regras), IA (escolhe onde clicar, sugere valores e prioriza a regressão; só escolhe entre o que o robô achou) ou Os dois (roda um e depois o outro para comparar); (2) Avançado > "Eficácia (robô × IA)": gráfico de telas, cliques, bugs e falsos alarmes por explorador; (3) Avançado > "Entendimento do sistema": menu, telas e janelas por perfil, ligações entre passos (ex.: inscrição precisa de edital) e o que mudou entre rodadas. A IA só funciona com ANTHROPIC_API_KEY ou AI_BASE_URL; sem isso cai nas regras.
- **v27.66**: tag QA-AUTO em tudo que o robô cria: (1) no preencher e avançar do rastreador, qualquer texto livre leva a tag (antes só nome, endereço, cidade e texto); só ficam sem ela campos de formato rígido (documentos, senha, telefone, datas, números, links); (2) o e-mail descartável dos usuários criados começa com a tag (ex.: qa-auto.xxxx@yopmail.com), então o usuário também se acha buscando por ela.
- **v27.65**: o robô agora faz tudo junto, mesmo em "Só conferir": clica em botões e menus, abre o menu recolhido (hambúrguer), preenche campos, avança etapas e segue; as GRAVAÇÕES é que são bloqueadas na rede (login e consultas passam). Antes, "Só conferir" desligava o preencher e avançar. Padrões da tela Autopilot: regressão completa, preencher e avançar e enviar formulários ligados.
- **v27.64**: (1) o robô aprende clicando: ao clicar em botões (ex.: Novo Integrante) registra a janela que abriu (título e campos), cria o teste "clicar abre a janela X" e lista as janelas descobertas no relatório; também clica no menu de ações (⋮) da primeira linha das tabelas e em "Inscrever-se" só com cuidado (não clica); (2) casos manuais: 412 não rodavam por (a) resultado esperado em texto livre e (b) passos de observação/nome solto. Agora rodam os passos e conferem só erros de tela/API (marcados "verificação fraca" e avisados no relatório); "Verificar/Observar/Localizar…" são passos de observação; nome solto de elemento vira clique. Com os 149 casos de exemplo, de 0 passaram a 105 executáveis; (3) o relatório lista os passos não reconhecidos mais frequentes.
- **v27.63**: (1) busca/filtro de tabela espera a lista parar de mudar (até 9 s) em vez de olhar após 0,8 s: em sistemas com busca pela API o robô acusava "linhas que não contêm o termo" e "não encontra nada" sem ser bug; (2) quando um "resultado esperado" com texto citado (ex.: Modal "Pré-cadastrar usuário" abre) falha, o erro mostra os títulos/janelas que apareciam na tela, e o robô espera mais 3 s antes de falhar; (3) aviso quando a MESMA chamada de API falha em 3 ou mais telas (um defeito só).
- **v27.62**: guiado: abre o menu recolhido (ícone hambúrguer) quando não acha o item, aceita "Editais" para o item "Editais de financiamento", não trata "hamburguer" como tela e ignora o "_x000D_" que o Excel deixa nos textos (gerava a tela falsa "Login x000d_"). O aviso dos casos não executados agora diz os motivos mais comuns.
- **v27.61**: CRUD: em "Só conferir" nada é gravado e por isso o bloco CRUD ficava vazio. Agora "Enviar ao sistema" tem as opções "depois editar o que criou" (ligada) e "depois apagar o que criou", que rodam o CRUD de verdade nos itens com a tag; e o bloco CRUD explica isso quando a rodada foi só de conferência.
- **v27.60**: o robô reconhece menus de SPA feitos com <div>/<span> (sem link nem onclick), lendo os textos curtos da lateral e do topo; antes só via link/botão e dizia que não achou Startups, Equipe, Editais…
- **v27.59**: quando o robô não acha as telas citadas nos casos, o relatório mostra um "Diagnóstico": o endereço, o título e o começo do texto da tela na hora de ler o menu (mostra se estava em branco, deslogado ou em outra página).
- **v27.58**: guiado pelos casos: o robô espera o menu aparecer (até ~12 s) antes de dizer que não viu nenhum item; antes, em tela lenta, lia o menu vazio e não abria Startups, Equipe, Editais…
- **v27.57**: textos entre aspas no "resultado esperado" (ex.: Modal "Pré-cadastrar usuário" abre) são procurados ignorando acento, maiúscula e hífen/espaço, e em qualquer elemento visível (não só o primeiro de um tipo).
- **v27.56**: correção: "Enviar ao QA Manager" dava "Rodada não encontrada" porque a rota nova "Enviar ao sistema" (/:id/send) capturava o endereço /qa-manager/send. Corrigido.
- **v27.55**: **correção**: na rodada "Só conferir" o robô bloqueava também POSTs de consulta (lista, busca, filtro, permissões) e telas como /usuarios e /editais quebravam ("undefined.map", "not iterable"). Agora consultas passam e só gravações são bloqueadas. O robô também passa a começar pela tela em que o sistema cai depois do login (ex.: /inicio), onde o menu do perfil aparece, e não pela página pública.
- **v27.54**: bug de "resultado esperado": título "o esperado não aconteceu: …" e texto explicando que, depois da ação, o sistema deveria mostrar aquilo e não mostrou.
- **v27.53**: dependência explícita no título ("pré-cadastro exige startup associada") conta, mesmo em caso que cria outra coisa; "não pede startup" não conta.
- **v27.52**: ordem por dependência: o robô lê os casos, descobre o que cada um cria (cadastrar startup, criar edital…) e roda primeiro quem cria, depois quem usa (vincular, inscrever, editar…), em etapas; o relatório mostra as dependências encontradas.
- **v27.51**: **2 etapas**. (1) Rodar = "Só conferir" (padrão ligado): os testes rodam e qualquer gravação no sistema (POST/PUT/PATCH/DELETE, menos login) é bloqueada e simulada. (2) No relatório, "Enviar ao sistema (criar de verdade)" repete só os casos que PASSARAM, com o mesmo perfil, e grava os itens com a tag. Saiu a aba "Criar no sistema testado" do Avançado. **Correção importante:** as opções módulos marcados, só casos do perfil, acesso e segurança não eram gravadas na rodada e por isso eram ignoradas; agora valem.
- **v27.50**: aviso claro quando o robô só enxerga a tela de login (não entrou); script inválido ("Unexpected identifier") vira "teste desatualizado" em vez de falha do sistema.
- **v27.49**: "Criar no sistema testado" roda só os casos cuja pré-condição pede o perfil escolhido (ex.: "Usuário logado como Admin") e só nos módulos marcados; o relatório diz quantos casos entraram e quantos ficaram de fora.
- **v27.48**: Avançado → "Criar no sistema testado": escolhe o perfil (ou todos) e roda os casos de verdade; o robô cria os itens no sistema com a tag, sem editar nem apagar. Substitui o envio de cenários ao PTHI (que dependia de uma tela de cenários).
- **v27.47**: volta a aba "Enviar ao PTHI (sistema testado)" em Avançado.
- **v27.46**: o bloco "CRUD das telas" agora aparece sempre no relatório; quando vazio explica o motivo (nada com a tag encontrado, ou "Cria dados" desligado).
- **v27.45**: trava de segurança nos casos manuais: passos Editar/Excluir/Remover/Anular/Inativar só agem em linha que contém a tag do robô (QA-AUTO); com texto de linha informado sem a tag, o passo é bloqueado com erro explicando.
- **v27.44**: a tag QA-AUTO agora vai em qualquer campo de texto livre que o robô preencher (criar ou editar): nome, título, descrição, cargo, observação, "Nome do usuário"… Ficam sem tag só campos de formato rígido (e-mail, login, senha, CPF, telefone, datas, números, códigos).
- **v27.43**: tudo que o robô cria (startup, edital…) leva a tag no nome (padrão QA-AUTO), nos casos manuais e nos testes gerados (novo `{{qa_tag}}`); só campos de nome/título/empresa, não e-mail/CPF/senha. A aba "Enviar casos ao sistema testado" saiu de Avançado: texto de cenário vai só ao QA Manager.
- Falha de **login automático** não abre mais bug da tela testada: vira "ambiente/acesso" (o teste nem começou). O envio ao QA Manager manda só bugs de testes que falharam NA rodada enviada (não de rodadas antigas já corrigidas).
- QA Manager: o endereço da API colado duas vezes (ex.: `https://qa-manahttps//…`) agora dá um aviso claro, e "fetch failed" virou "Não consegui conectar em … Confira o endereço".
- **Login reaproveitado entre os testes** (10 min): antes cada execução fazia um login novo; em sistemas que limitam tentativas (o QA Manager aceita 10 a cada 15 min) a rodada falhava em dezenas de testes por "login", não por bug. Agora loga uma vez e reutiliza a sessão. Conferido com Chromium num app que bloqueia o 3º login: sem o cache o 3º e o 4º teste falhavam, com o cache os 4 passam.
- **Enviar ao QA Manager** (Autopilot → "Enviar ao QA Manager"): cria no QA Manager, pela API dele, um projeto só do robô (com a tag), os módulos, os casos de teste (passos e resultado esperado), um ciclo por envio com passou/falhou de cada caso e os bugs com a causa provável e onde investigar. Reenviar atualiza os casos (sem duplicar) e não repete bugs. **Apagar o que o robô enviou** remove só os itens registrados pelo robô. A senha do QA Manager fica criptografada.
- **O que o robô cria no sistema testado**: tag configurável (padrão QA-AUTO; ex.: TESTE-QA) nos textos criados; no fim da rodada o relatório lista o que tem a tag e onde. Opções novas em "Cria dados": **Editar o que o robô criou** e **Apagar o que o robô criou**. Só mexe em itens que levam a tag e cuja linha tem um único botão de excluir (lista inteira nunca é clicada). Conferido num app de teste com Chromium: itens sem a tag ficaram intactos.
- Rastreador: em sistemas SPA (React/Vue) o robô agora espera a tela montar (rede ociosa + menu/botões visíveis) antes de ler os links. Antes ele lia os links cedo demais e via só 1 página.
- Hospedagem estática com SPA (ex.: GitHub Pages, que responde 404 em rota direta e redireciona): o teste de página não cobra mais "HTTP < 400" nesses domínios.
- Login: ao procurar a tela de login por caminhos comuns, o robô agora também tenta dentro da subpasta do sistema (ex.: `usuario.github.io/meu-app/login` e `#/login`), não só na raiz do domínio.
- Bugs: a "Causa provável" agora traz **indícios concretos** (rota e status que falharam, erro de JavaScript, esperado × recebido, elemento não encontrado), **onde investigar primeiro** (log do backend da rota, console, regra de negócio, print) e **confiança** (alta/média/baixa). Funciona com ou sem IA.

- Exportação de API: o **ciclo de vida encadeado** (criar → consultar pelo id devolvido → alterar → apagar → conferir 404/410) agora sai também nos 4 formatos (Playwright, Postman/Newman, pytest, REST Assured), com as mesmas mensagens de falha. Só entra quando "testes que escrevem dados" está ligado.

## v27.42
- "Rodar como" (tela do Autopilot): escolha com qual perfil a rodada explora e testa (Gestor, Admin…) ou "Todos os perfis" — uma rodada completa por perfil, uma depois da outra. O perfil citado no caso ("logado como X") continua valendo mais que o escolhido. A regressão de cada perfil compara só com a última rodada do mesmo perfil, e o relatório avisa com qual perfil foi feita.

## v27.41
- Avançado → Enviar casos ao sistema testado: novo campo "Enviar com o login do perfil": o login padrão, um perfil específico (ex.: Gestor) ou "o perfil de cada caso" (pré-condição "logado como Gestor"). Os cenários ficam criados no sistema por esse perfil; perfil sem login em Massa de dados não é substituído por outro.

## v27.40
- Novo menu "Avançado" (lateral): "Enviar casos ao sistema testado", "Enviar ao QA Manager", Dashboard e Integrações saíram da tela do Autopilot e do menu principal e ficam em abas dentro dele. O Autopilot ficou só com o que se usa a cada rodada. A tag dos itens criados pelo robô fica lembrada entre as telas.

## v27.39
- O bug agora traz a seção "ACESSO E DADOS USADOS NO TESTE": perfil usado, login (e-mail), senha e os valores digitados nos campos (massa de dados), lidos do script que realmente rodou. A senha só aparece em endereço de teste/homologação (staging, dev, hml…); em produção fica oculta. Para forçar: BUG_SHOW_PASSWORD=true ou false no .env.

## v27.38
- Casos que pedem um perfil na pré-condição ("Usuário logado como Gestor") agora rodam com o login desse perfil (Massa de dados). Se o perfil não está cadastrado, o caso falha como problema de acesso/ambiente (sem abrir bug) em vez de rodar como admin e dar resultado enganoso.

## v27.37
- Rodada só dos módulos que você marcar: nova opção "Só os módulos marcados" (Opções da rodada) — o robô nem explora as telas dos módulos desmarcados (rodada curta, sem varrer tudo). No card de módulos, botão "só este" para testar um módulo isolado.

## v27.36
- Permissões por perfil: novo card "Permissões por perfil" no Autopilot. Para cada perfil (os logins de Massa de dados) você declara o que acessa, o que NÃO acessa e onde pode criar, editar e excluir. Em toda rodada o robô entra com cada perfil, abre as telas e confere (sem clicar em criar/editar/excluir): a tela abre ou é negada? os botões aparecem? Divergência vira bug [SEGURANÇA] (tela proibida que abre e botão de excluir sem permissão = grave) e uma tabela no relatório.

## v27.35
- Opções da rodada → "Telas para sempre visitar": endereços (/startups) ou nomes de menu (Eventos), um por linha, salvos por projeto. O robô abre todas em cada rodada e testa cada tela (útil quando ele não descobre sozinho o menu do sistema).

## v27.34
- Título e resumo do bug apontam o ponto específico da falha: "resultado esperado não ocorreu: mensagem “Startup cadastrada com sucesso” é exibida", "botão “Salvar” não apareceu", "campo “E-mail” não apareceu"; e a seção "Como está" diz o último passo concluído antes da falha.
- Corrigido: o executor ignorava a mensagem da verificação e não tinha toBeVisible (a checagem de janela/modal dos casos manuais falhava com erro técnico). Casos manuais são recompilados na próxima rodada para ganhar as mensagens.

## v27.33
- Guiado pelos casos mais esperto: acha o menu sem diferenciar maiúsculas/acentos ("usuarios" abre "Usuários"), volta à tela inicial antes de começar, e quando não abre uma tela o relatório diz o motivo (texto não aparece para o seu perfil / clicou e o endereço não mudou / não conseguiu clicar) e lista os textos de menu que o robô enxergou.

## v27.32
- Bug mais direto e explicado: resumo em uma frase com a tela e o número de tentativas; achados de acessibilidade (axe) traduzidos para linguagem comum, com severidade e regra entre colchetes (ex.: "Botão sem texto ou nome acessível — crítico, 1 elemento(s) [button-name]"); título resume "6 tipo(s) de problema, 4 crítico(s)"; o "esperado" do último passo não se repete mais em "Como deveria ser".

## v27.31
- Bug com evidência de rede: só as chamadas que FALHARAM (HTTP 5xx ou 4xx de API), com status, método, caminho, id da requisição, trecho do que foi enviado e da resposta. Token, senha, cookie, CPF e e-mail são ocultados. Um mini-HAR dessas chamadas é anexado ao bug (Chrome: F12 → Network → Importar HAR).
- Prints, vídeo e HAR na descrição do bug agora são endereços completos e clicáveis (antes saía só /uploads/...). Endereço configurável por PUBLIC_API_URL.

## v27.30
- Título do bug descreve o problema, não o resultado esperado: "Página /perfil — problemas graves de acessibilidade — …" (antes: "… sem problemas graves …", que parecia teste aprovado). Bugs antigos continuam sendo reconhecidos e não duplicam.

## v27.29
- Guiado pelos casos de teste: o robô lê os nomes de menus/telas citados nos passos (ex.: "Acessar o menu Startups", "Clicar em Editais", "Abrir /eventos"), procura cada um pelo texto na tela inicial (funciona mesmo quando o menu não é um link), clica, abre a tela e testa. As telas descobertas ficam memorizadas e entram direto nas próximas rodadas. O relatório diz quais nomes foram abertos e quais não foram achados.
- Prints do relatório abrem dentro do app (janela sobre a tela); se não carregarem, mostra o endereço e a causa provável em vez de uma aba em branco.

## v27.28
- Corrigido: sistemas que guardam o token de login em sessionStorage (por aba) faziam o robô abrir as telas deslogado e ver só a tela de login (1 página, nenhum menu). A sessão agora é copiada para as demais abas do robô.

## v26 — Versões e migração
- Projeto do cliente: quando ele já usa uma versão que serve (mesma versão principal), o robô **adota a versão dele** em vez de impor a sua; só as de outra geração (Selenium 3, JUnit 4…) entram no guia de migração. O que você digita na tela sempre vence.
- Versão de cada biblioteca escolhível na exportação (Java, TypeScript e Python): Playwright, Selenium, JUnit 5, TestNG, Cucumber, Cypress, TypeScript, pytest. Em branco usa o padrão; npm e Python aceitam também `latest`.
- README de cada projeto exportado traz a tabela de versões usadas, o ambiente exigido (JDK/Node/Python) e o comando para ver o que está desatualizado.
- **Guia de migração** (`MIGRACAO.md`): se o projeto do cliente usa versões mais antigas (Selenium 3, JUnit 4, Cucumber antigo, Cypress < 10, TestNG 6, pytest…), o zip leva a tabela "hoje → destino", o passo a passo e o que costuma quebrar. Só aparece quando há salto de versão principal ou mudança conhecida.
- O robô não consulta a internet: as sugestões de versão são fixas; confira a última no Maven Central, npm ou PyPI.

## v25 — Java e projeto do cliente
- Exportação **Playwright Java** e **Selenium 4 Java** (Maven, Java 17), estilos simples, Page Object e BDD com Cucumber; executor JUnit 5 ou TestNG.
- Geradores de dados (CPF, CNPJ, RG, CNH, CEP, nomes…) em Java, validados contra os validadores da plataforma.
- Testes de "texto quebrado" e "login rejeita senha errada" viram Java de verdade (e frases próprias no BDD).
- **Projeto do cliente**: envie o zip dele; o robô detecta build, ferramenta, executor, BDD, pacotes e sufixos, avisa sobre versões antigas
  (Selenium 3, Cucumber antigo, JUnit 4) e gera só arquivos novos, nas pastas dele, com `autopilot/INTEGRACAO.md`.
- BDD: cenários de login/sem sessão agora levam a tag `@sem-login` também no Playwright/Cypress.
- UX: menu em três grupos (Testar, Preparar, Acompanhar); Autopilot com um único cartão de início e opções agrupadas
  ("O que explorar", "O que verificar", "Cria dados"); janela de exportação em 4 passos com "Mais opções" recolhidas.
- Textos antigos corrigidos (lista de casos vazia, dica do botão exportar).

## v24 — Ensinar o robô (página própria)
- Nova página **Ensinar o robô** (menu), com seletor de projeto: Conversa, Regras, Sugestões, Documentos, Ignorados e Documento gerado.
- Histórico do chat salvo por projeto; cada mensagem pode ser editada ou excluída; "limpar conversa".
- Regras editáveis. Telas públicas e falsos alarmes podem ser removidos.
- Leitura de documentos (txt, md, docx, pdf, xlsx): o robô só **sugere** regras e casos; você aceita ou recusa.
- Documento de regras de negócio e requisitos gerado (PDF, Word, HTML, Markdown).
- Correção: sugestão recusada voltava a aparecer (colisão com falsos alarmes).
- Nova dependência no backend: pdf-parse (rebuild do backend).

## v23 — Mais provas e mais entrega
- Segundo sistema de referência (loja): login por fetch, perfis admin/comum, tabelas com bugs plantados, SPA com rotas. `npm run battery` agora roda as duas baterias.
- Teste de tabelas (ordenação, busca, paginação) na regressão completa + teste de regressão por tela (`ap:table:`). Acusa: coluna que não ordena (ex.: valor ordenado como texto), segundo clique que não inverte, busca que mostra linha que não bate ou não restaura, página 2 repetindo itens, "Anterior" que não volta.
- Relatório para o cliente em PDF/HTML (botão no relatório da rodada; rota GET /autopilot/:id/report?format=pdf).
- Fluxos de "Preencher e avançar" viram casos legíveis em português (tag `robo-fluxo`), compiláveis e editáveis.
- Correções encontradas pelas baterias: login por fetch era dado como falho (esperava só a rede ociosar); verificação de texto esperado exigia o texto INTEIRO do elemento (agora "contém", sem diferenciar maiúsculas).

## v22 — O robô propõe o que aprendeu
- Observa números com rótulo (desconto, taxa, juros, frete…) a cada rodada; com 3+ leituras propõe "desconto máximo é 10%". Também propõe "tela X é pública" quando ela abre sem login.
- Nada vira regra sem você aceitar. Aceitar aplica na hora (a regra passa a ser conferida na rodada seguinte); recusar faz o robô não propor de novo.
- Sugestões aparecem em Memória do robô (destaque amarelo) e no aviso da rodada.

## v21 — Chat de ensino, regras sem IA e modelo local
- Chat "Ensinar o robô" (tela do Autopilot → Memória do robô). Sem IA entende frases como "Regra: o desconto máximo é 10%", "O campo CPF usa {{cpf_valido}}", "O campo e-mail não aceita teste@", "A tela /ajuda é pública", "O que você aprendeu?". Com modelo de linguagem entende frases livres (a IA só escolhe uma ação; nunca executa nada).
- Regras de limite ("máximo/mínimo ... N%/R$ N") são conferidas nas telas SEM IA (card Inteligência, severidade alta).
- Modelo local gratuito: AI_BASE_URL (ex.: http://localhost:11434/v1 do Ollama) + AI_MODEL, ou ANTHROPIC_API_KEY. Qualquer um liga as funções de IA.
- Telas marcadas como públicas não geram aviso de "abre sem login".

## v20 — Memória do robô
- "Falso alarme": marque achados (conteúdo, IA, segurança, permissões) e eles não voltam nas próximas rodadas; dá para desfazer.
- Regras de negócio em texto livre ("desconto máximo é 10%"): a IA usa para julgar as telas e sugerir casos.
- Painel "Memória do robô" na tela do Autopilot. Rotas: GET/POST/DELETE /autopilot/memory.

## v19 — Robô mais inteligente
- Detector de conteúdo quebrado (sem IA): "undefined", "NaN", "[object Object]", datas inválidas, variáveis `{{...}}`, acentos quebrados, stack trace e total R$ 0,00 com itens na tela. Vira um teste de regressão por tela (`ap:smell:`).
- Com ANTHROPIC_API_KEY: a IA revisa o conteúdo de cada tela (incoerências), sugere casos novos a partir do mapa de telas (tag `ia-sugerido`) e reescreve passos que o robô não entendeu (tag `ia-reescrito`). A IA nunca devolve código: tudo passa pelo mesmo compilador e pelas mesmas travas de segurança.
- Opção `ai` (ligada por padrão; sem chave, nada muda). Card "Inteligência" no relatório.
- A bateria de referência agora também mede conteúdo quebrado (2/2 achados, 0 falsos positivos).

## v18 — Robô de excelência
- Poda: removidos documentação gerada, dashboard público e link de compartilhamento (sem tela).
- Bateria de referência (`npm run battery` no backend): sistema com bugs plantados; mede recall (5/5 bugs de UI/API), falsos positivos (0), achados de segurança (4/4) e de permissão (1/1).
- Classificação de falhas: ambiente (não abre bug), teste desatualizado (bug de baixa prioridade) ou sistema.
- API: teste de ciclo de vida encadeado (criar → consultar → alterar → apagar → conferir 404), só com "testes que escrevem dados".
- Cobertura e risco por tela no relatório ("onde olhar primeiro").
- Permissões: opção que abre as telas com cada perfil e sem login e acusa acessos indevidos.
- Segurança básica (só GET): cabeçalhos, cookies e XSS refletido. Use só em sistemas autorizados.

## v17 — Bugs automáticos mais úteis
- Falha de teste (inclusive do Autopilot) abre bug com passos para reproduzir e resultado esperado, evidência, causa provável e sugestão.
- Bug resolvido/fechado que volta a falhar é reaberto (REOPENED), sem duplicar.
- Teste que volta a passar move o bug aberto para "Em revisão" para você confirmar e fechar.

## v16 — E-mail descartável e senha padrão
- Campos de e-mail em cadastros passam a usar `{{email_descartavel}}` (qa…@yopmail.com; troque o domínio com `DISPOSABLE_EMAIL_DOMAIN`, ex.: tuamaeaquelaursa.com). O mesmo endereço vale dentro de um teste.
- Campos de senha usam `{{senha_padrao}}` = `@Senha123` (altere com `DEFAULT_SIGNUP_PASSWORD`).
- Scripts ganham `await lerEmail(email, timeoutMs)` → `{ codigo, texto, links }` para yopmail.com e tuamaeaquelaursa.com. Casos manuais: "Ler o código recebido no e-mail", "Informar o código no campo Código", "Clicar no link de confirmação do e-mail".
- Limite: o export para Cypress/Playwright externo ainda não traduz `lerEmail` (o teste é pulado com aviso).

## v15 — Robô aprende com seus casos de teste
- Novo compilador de casos manuais: passos em português ("Acessar Clientes", "Preencher o campo CPF", "Clicar em Salvar") e resultados esperados ("A mensagem 'Cliente salvo' aparece") viram ações e verificações reais, usando as telas/campos que o robô aprendeu.
- Nunca passa em falso: passo não entendido ou caso sem resultado esperado verificável não é executado; aparece em "Casos que precisam de revisão" com o motivo.
- Casos traduzidos recebem a tag `robo-compilado`, são reexecutados em toda rodada e recompilados se os passos mudarem. Scripts seus/gravados nunca são sobrescritos.
- O rastreador agora também guarda campos fora de `<form>` (assistentes de várias etapas).

## v14 — CEP, telefone, nome e mais

- Novos geradores: **CEP** (endereço real do ViaCEP, com rua, bairro, cidade e UF que combinam entre si), **CEP aleatório** (formato válido na faixa oficial de qualquer estado, cidade = capital), **endereço, bairro, cidade, UF**, **celular e telefone fixo** com DDD existente, **nome, sobrenome e nome completo**, **data de nascimento** de adulto (18–70 anos) e **senha forte**.
- Os campos de CEP, telefone, endereço, cidade e estado passam a usar esses geradores (antes eram valores fixos). Dentro de um mesmo teste, CEP, cidade e UF combinam.
- Variáveis: `{{cep_valido}}`, `{{cep_aleatorio}}`, `{{endereco}}`, `{{bairro}}`, `{{cidade}}`, `{{uf}}`, `{{celular}}`, `{{telefone_fixo}}`, `{{nome}}`, `{{sobrenome}}`, `{{nome_completo}}`, `{{nascimento}}`, `{{senha_forte}}`.
- Projetos exportados (Playwright, Cypress, BDD e Python) levam os mesmos geradores (`data.cep()`, `data.celular()`, `data.nomeCompleto()` / `${nome_completo}` / `data.nome_completo()`). Conferido: 2000 valores de cada em TypeScript e em Python, projetos exportados passam em tsc, ESLint, Prettier e ruff.
- Textos com variável (ex.: endereço) não recebem o prefixo QA-AUTO.
- Limite honesto: só 2 endereços são "reais" (Av. Paulista e Praça da Sé, em São Paulo). Se o seu sistema valida o CEP de outro lugar, cadastre-o em Massa de dados → Campos.

## v13 — Massa de dados estilo 4devs

- Novos geradores com dígito verificador válido: **RG, CNH, título de eleitor, PIS/PASEP, cartão de crédito (Luhn, Visa de teste), placa Mercosul e RENAVAM**, além de CPF e CNPJ. Dados fictícios, sem relação com pessoas reais.
- O robô reconhece o campo pelo nome/rótulo (ex.: "RG", "Carteira de motorista", "Título de eleitor", "Número do cartão"; CVV, validade e nome no cartão não contam) e usa o gerador certo, novo a cada execução. Em Massa de dados, os novos tipos aparecem na lista e valem na importação por Excel.
- Variáveis para usar nos scripts: `{{rg_valido}}`, `{{cnh_valida}}`, `{{titulo_valido}}`, `{{pis_valido}}`, `{{cartao_valido}}`, `{{placa_valida}}`, `{{renavam_valido}}` (e `{{cpf_valido}}`, `{{cnpj_valido}}`).
- Testes negativos: valores inválidos prontos para cada tipo (ex.: cartão com Luhn errado).
- **Exportação:** os projetos exportados (Playwright TS, Cypress, BDD e Python) levam os mesmos geradores (`data.rg()`, `data.cnh()`… / `${rg}` no Gherkin). Com "dados fixos", os valores viram literais gerados na hora. Conferido: 2000 valores de cada tipo válidos em TypeScript e em Python; projetos exportados passam em tsc, ESLint, Prettier e ruff.
- Corrigido: os geradores nunca usavam o dígito 9 nos números aleatórios (CPF/CNPJ).

## v12 — O robô que aprende e retesta

- **Correção importante:** "Regressão completa" e "Preencher e avançar" não estavam sendo gravados na rodada (só funcionavam no rastreador isolado). Agora são gravados e usados. Teste novo cobre o caminho completo (startAutopilot → runAutopilot) com banco em memória.
- Rodadas agendadas e por webhook repetem a configuração da última rodada (regressão completa, preencher e avançar, nº de páginas…).
- Submenus: ao clicar num item que abre um menu, o robô descobre os itens novos, reabre o menu pai e clica em cada um (o teste gerado faz o mesmo). Entra em cada tela nova encontrada e segue testando lá dentro.
- **Mapa do sistema** guardado em cada relatório (telas, campos, itens de menu). A rodada seguinte compara e mostra **o que é novidade** (telas, menu e campos novos; o que sumiu); os testes novos são gerados e executados na hora, e os antigos continuam os mesmos.
- Botão **"Retestar o que já está salvo"**: roda de novo só os testes guardados no projeto, sem explorar (rápido, para conferir uma correção). Não apaga nem marca nada como obsoleto.
- Menos ruído: cliques sem efeito com o mesmo nome de um item que navega, e o clique no próprio item da tela atual, não geram teste.
- Limite de páginas da rodada subiu para 80.

## v11.2 — Sistema sem login

- Se o sistema não tem tela de login (nenhum campo de senha em lugar nenhum), o Autopilot e a execução seguem como visitante em vez de reprovar todos os testes, e o relatório avisa para apagar o perfil de acesso ou informar a URL do login.

## v11.1 — Login automático mais esperto

- O login não falha mais com "não encontrei um campo de senha" quando a tela de login é desenhada por JavaScript depois do carregamento (SPA): agora espera a tela aparecer.
- Se a URL informada só tem um botão/link "Entrar"/"Login"/"Acessar", clica nele sozinho; se nada aparecer, tenta /login, /signin, /entrar, /auth/login e outros caminhos comuns.
- Ignora campos ocultos (armadilhas anti-robô) e aceita usuário em campo tel/number (ex.: login por CPF).
- Mensagem de falha mais útil: diz o que tentou e orienta a informar a URL exata da tela de login.

## v11 — Preencher e avançar

- Nova opção do Autopilot: **Preencher e avançar**. Preenche os campos de cada tela (dentro ou fora de `<form>`: selects, checkboxes, textareas) e clica em Avançar, Próximo, Continuar, Salvar ou Enviar, repetindo etapa por etapa até o fim de assistentes de várias telas.
- Gera um teste por fluxo ("Fluxo /cadastro — preencher e avançar (3 etapas)") que refaz o caminho e falha se houver erro de JavaScript ou de API (4xx/5xx).
- Dados de teste identificáveis: textos livres levam o prefixo **QA-AUTO** (e-mail, CPF e usuário usam os valores únicos da massa de dados). Respeita regras cadastradas e `maxLength`.
- Nunca clica em Excluir, Remover, Sair, Pagar, Comprar, Cancelar, Aprovar etc., mesmo nesse modo. `confirm()` é aceito só nesse modo (para concluir "Salvar").
- O relatório avisa quantas etapas foram preenchidas e como achar os dados criados (QA-AUTO).
- Validado num app com assistente de 3 etapas: preencheu, avançou, gravou via API e não disparou DELETE.

## v10 — Regressão completa

- Nova opção do Autopilot: **Regressão completa**. Além de seguir links, clica em menus, abas e botões seguros, descobre as telas de sistemas SPA (React/Vue/Angular) e volta ao estado inicial depois de cada clique.
- Nunca clica em botões que excluem, enviam, pagam, confirmam, salvam ou saem (lista de palavras PT/EN); mostra no relatório quais deixou de clicar e por quê. Diálogos `confirm()/alert()` são sempre recusados.
- Testes novos: "Navegação — X abre /rota" (um por item de menu) e "Tela /rota — clicar em X sem erros" (abas, filtros, botões de consulta).
- **Erros de API agora derrubam o teste**: qualquer chamada xhr/fetch com 4xx/5xx durante a página ou o clique falha o teste e mostra a URL e o status (401/403 são ignorados por serem esperados). Vale para todos os testes e também para os projetos exportados (Playwright, Cypress, Python, BDD).
- Relatório mostra os erros de API por página (e qual clique os provocou) e quantos cliques foram feitos.
- Limites: até 80 páginas, 12 cliques por página, 15 minutos de rastreamento.
- Validado contra um app SPA real (menu, abas, botão que chama API com erro 500 e 404, botões Excluir/Sair): achou as duas falhas de API e não disparou nenhum DELETE/POST.

## v9 — Confiança

- Migration inicial (`0001_init`) incluída e validada em PostgreSQL real; teste que avisa quando schema e migrations divergem.
- Biblioteca `xlsx` (vulnerável, sem correção) trocada por `exceljs`; só .xlsx (o formato antigo .xls não é mais aceito — salve como .xlsx). `npm audit` de produção: 0 vulnerabilidades.
- Execução real: Autopilot rodado contra um sistema local (Chromium + axe) e o projeto Playwright exportado instalado e executado. Bugs encontrados e corrigidos:
  - Os formulários nunca eram lidos quando o backend rodava via `tsx` (`__name is not defined`), então não saíam testes de formulário nem de login. Corrigido em todos os navegadores da plataforma.
  - A página inicial era explorada duas vezes (`http://x` e `http://x/`); URLs agora são normalizadas.
  - Botão de entrar sem id/name (comum) não era reconhecido: agora usa o texto do botão.
  - O teste "rejeita senha incorreta" falhava em sistemas que trocam a tela por uma mensagem de erro; agora aceita campo de senha, URL ainda no login ou mensagem de erro.
- Exports: features Cypress BDD conferidas contra os passos (61/61 casam, nenhum ambíguo); Java/pom do REST Assured conferidos com parser (ainda sem compilar: sem Maven aqui).
- Saída do REST Assured mais bem indentada.

## v8 — Excelência (multi-ferramenta, API, acessibilidade)

- Receita neutra (IR): os scripts viram passos independentes de ferramenta; o que não é reconhecido vira passo "raw" visível, nunca some.
- Exportadores: Playwright TS, Cypress TS, Playwright Python — estilos Simples, Page Object Model e BDD (Playwright e Cypress); Gherkin em PT/EN.
- Painel de exportação: ferramenta, estilo, idioma, prefixo/estilo das variáveis, quais testes, com/sem falhos, dados gerados/fixos, README/CI/resumo/vídeo, qualidade (ESLint/Prettier/TS estrito; Ruff).
- Testes de API a partir de OpenAPI 3/Swagger 2 (JSON/YAML): gerador, execução no Autopilot (regressão, bugs), exportação Playwright/Postman/pytest/REST Assured. Escrita de dados só com opt-in.
- Acessibilidade (axe-core) e performance (Navigation Timing) por página, também nos projetos exportados.
- Sugestão de seletor quando o elemento não é encontrado.
- Opções do Autopilot: acessibilidade, performance (limite), só API.
- Novo modelo `ApiSpec` (aplicado por `prisma db push` na subida).
- API: a URL base recusa link de contrato/docs (.json, /docs, /swagger); a tela avisa quando falta o token e quando a base usa localhost (dentro do Docker, use host.docker.internal).
- Correções da auditoria: testes de API não entram mais nos projetos de interface exportados; "só a API" não exige a URL da interface; o teste de página agora diz "A página respondeu HTTP 404" em vez de mensagem genérica; Esc fecha o painel de exportação; dependências do Express atualizadas (1 crítica e 2 moderadas resolvidas).
- `npm test` do backend agora usa `node --experimental-vm-modules` (necessário para o Prettier dentro do Jest).

## v7 — Banco

- Subida do backend via scripts/start.sh: migrations (migrate deploy, com baseline automático para bancos antigos) ou db push SEM --accept-data-loss.
- scripts/make-baseline.sh gera a migration inicial sem banco e sem apagar dados.

## v6 — Projeto enxuto

- Exploração fundida no Autopilot; Documentação (IA) e dashboard público removidos da interface.
- Login único do projeto migrado para o perfil `padrao` (Massa de dados); Projetos só guarda a URL de login.
- Menu principal: Autopilot, Projetos, Massa de dados, Casos de Teste, Bugs, Histórico, Dashboard, Integrações.

## v5 — Autopilot autônomo

- "Testar um link": cria o projeto e roda sozinho.
- Agendamento (hora/dia/semana) + webhook para deploy/CI + aviso no Slack só de regressão.
- Rodada reexecuta os testes gravados/criados e gera variações negativas a partir dos casos aprovados.
- Aprendizado de valores de campos a partir dos casos de teste que passaram.

## v4 — Autopilot + Massa de dados

- Exportar os testes como projeto Playwright organizado (src/, tests/, README, CI), validado com o @playwright/test real.
- Agente Autopilot (explorar → gerar → executar → relatório com regressões).
- Massa de dados por projeto (perfis, campos, conjuntos, Excel, aprendizado), senhas criptografadas (AES-256-GCM).
- Bugs automáticos não duplicam enquanto o anterior estiver aberto.
- UX: Autopilot como tela inicial, projeto escolhido lembrado entre telas, menu enxuto (+ "Mais").

## v3 — QA Autopilot

- Gravação e execução com múltiplas abas (nova aba, fechar aba, prints da aba ativa, transmissão ao vivo segue a aba).
- Renomeado para QA Autopilot; iniciar.bat / parar.bat / diagnostico.bat; Docker sem portas desnecessárias.

# Changelog

## v2 — gravação por partes e controle remoto

- Gravação ao vivo: teclado completo (acentos, ç, AltGr, IME, emoji, setas, F1–F12, Ctrl+A/Z/Y), copiar (Ctrl+C/X → seu computador) e colar (Ctrl+V), botão direito, duplo/triplo clique, arrastar, roda do mouse, coordenadas corretas com faixas pretas, latência, cronômetro, reconexão e campo "Enviar texto".
- Gravar por partes: pausar/retomar, "Nova parte" com nome, salvar o ponta a ponta e/ou cada parte; opção de manter o ritmo (esperas) no script.
- Juntar testes já salvos num fluxo de ponta a ponta ("🔗 Juntar em ponta a ponta").
- Vídeo de TODA execução (VIDEO_MODE, VIDEO_RETENTION_DAYS) e velocidade ajustável no "ver ao vivo".
- Criação de projeto: URL normalizada, mensagens de erro claras, /health verifica o banco, docker-compose reinstala dependências.
- A gravação agora pertence a quem a iniciou; janela separada virou rota /recorder/:id.

## Melhorias de gravação, segurança e testes

**Gravador → gerador de script**
- Seletores mais estáveis (data-testid, id estável, papel+nome); avisa quando o seletor é frágil.
- Clique no ícone dentro de um botão agora grava o botão.
- Novos tipos de passo: seleção em `<select>`, `Enter`, aguardar navegação.
- Senhas mascaradas nos passos; textos com aspas/quebras de linha não quebram mais o script (`JSON.stringify`).
- Redirecionamentos seguidos viram uma única espera; verificação final por URL e título.
- Script gerado pode ser editado na tela de revisão antes de salvar.
- Corrigido: script terminando em comentário (`// …`) gerava erro de sintaxe ao executar.

**Executor**
- Tempo limite por execução e por ação; execução em modo estrito com `process`/`require`… escondidos.
- `expect` ganhou `toMatch` e `toBeTruthy`.
- Scripts perigosos são barrados antes de abrir o navegador.

**Segurança**: WebSocket autenticado, cadastro fechado, limite de login, segredo JWT obrigatório em produção, portas locais do Docker, seed sem senha fraca em produção.

**Testes**: 53 testes automatizados (Jest + jsdom) e workflow de CI.

## v27.1
- Compilador de casos: campos achados pelo rótulo (com alternativa por XPath), "Clicar em X na linha Y", pseudo-passo "Resultado esperado do cenário completo" só verifica.
- Novo plano `Varredura_QA_Manager.md` (14 casos: criar/editar/excluir módulos, projetos, casos, ciclos, bugs e navegação), tag QA-AUTO.

## v27.2
- Exportação do Playwright e do Cypress também em **JavaScript** (opção "Gerar em JavaScript" no painel de exportação; padrão continua TypeScript). Conversão por compilador: sem tipos, módulos ES, imports com `.js`, sem tsconfig/typescript, ESLint sem typescript-eslint. Validado: Playwright lista os testes, Cucumber (BDD) faz dry-run, config do Cypress carrega.

## v27.3
- **Módulos para retestar** (por projeto): card no Autopilot com um checkbox por módulo. Os desmarcados não são executados nas próximas rodadas (manuais, agendadas e por webhook); os testes continuam salvos e o aviso aparece no relatório (`scope`). Módulo novo entra marcado por padrão.

## v27.4
- **Impacto entre módulos**: quando um módulo muda (tela/menu/campo novo ou removido, ou testes que passaram a falhar), o relatório e os avisos dizem "o módulo X teve alterações e pode ter afetado Y", com o motivo (campo de negócio em comum, ação que leva ao outro módulo, ou ligação que você ensinou). Avisa também se Y está fora do reteste. Ligações manuais em "Módulos para retestar → Impacto entre módulos". Sem IA.

## v27.5
- **Reteste ampliado pelo impacto**: módulos desmarcados em "Módulos para retestar" que podem ter sido afetados por uma mudança (tela/menu/campo novo ou removido) entram no reteste daquela rodada, com aviso. A seleção salva não muda. Dá para desligar no próprio card (padrão: ligado).

## v27.6
- **Bugs no padrão sênior** (`bug-writer.ts`, sem IA): título `[Módulo] cenário — sintoma`; descrição com Resumo, Ambiente, Passo a passo numerado, **Como deveria ser**, **Como está** (erro técnico traduzido, sem stack trace), Impacto, Evidências, Causa provável e Correção sugerida. Vale para falhas de execução, regressão visual, exploração e envio ao QA Manager. Bug aberto do mesmo teste continua sendo reaproveitado/reaberto (casado pela parte fixa do título).

## v27.7
- "Enviar ao QA Manager" e "Apagar o que o robô enviou" pedem confirmação extra quando o endereço da API não parece de teste/homologação/local (pode ter dados reais de outros projetos). Texto lembra que o robô só mexe no projeto próprio com a tag.

## v27.8
- **Celular e tablet** (opção "Celular e tablet" no Autopilot, desligada por padrão): cada tela é aberta em 375×667 e 768×1024 (recarregando para o CSS/JS responsivo valer) e o robô procura rolagem horizontal, elementos cortados na borda e alvos de toque menores que 24 px (WCAG 2.2). Prints do celular e do tablet em cada teste. Os achados viram bug no padrão sênior.
- Exportação do teste de responsividade em Playwright TS (simples/POM), Cypress e Playwright Python. BDD e Java deixam o caso pendente com aviso (nunca verde falso).

## v27.9
- Aviso quando o contrato de API do projeto aponta para outro sistema (ex.: contrato do QA Manager importado no projeto do PTHI), com o caminho para remover. O contrato continua sendo por projeto: trocar de projeto mostra só o contrato daquele projeto.

## v27.10
- Compilador de casos: passos escritos numa linha só ("1. Navegar ate Documentos; 2. Clicar no documento") são separados em vários; "Navegar até X no Menu Lateral" e "Confirmar exclusão" são entendidos; marcadores "— Início do cenário —" ignorados.
- "Casos que precisam de revisão": resumo por motivo, só 15 à mostra (o resto recolhido), no máximo 2 pontos por caso, e os casos [E2E] encadeados não poluem a lista (ficam numa linha de contagem).

## v27.11
- **"Cria dados" só em homologação**: ao iniciar uma rodada manual com Preencher e avançar / Enviar formulários / Editar / Apagar em um endereço que não parece de teste, o Autopilot pede confirmação (e lembra a tag e que só mexe no que ele criou). Rodadas agendadas e por webhook desligam sozinhas essas opções em endereço que não parece de homologação, com aviso no relatório.

## v27.12
- **Tipo de ambiente por projeto** (card "Cria dados"): "Reconhecer pelo endereço" (padrão), "Homologação / staging / teste" ou "Produção". Produção nunca cria, edita nem apaga dados (nem rodada manual); homologação libera sem pedir confirmação; no automático, a rodada manual pede confirmação se o endereço não parecer de teste e as automáticas só criam dados em endereço reconhecido como teste.

## v27.13
- Compilador: entende botões soltos ("Salvar", "Excluir", "Renomear", "Buscar"…), "Prosseguir e Voltar", "Menu > Excluir > Sim", "Modal Upload" e "Deixar campo X em branco".

## v27.14
- Módulo ≠ nome do sistema: o caminho-base do sistema (ex.: /qa-manager/ no GitHub Pages) não vira mais módulo; nomes saem com inicial maiúscula (Login, não login/Login duplicados).
- Módulos cadastrados por projeto (card "Módulos para retestar"): o robô usa esses nomes nas telas, descobre o módulo de casos sem módulo pelo texto, e eles vão para o título dos bugs e para o QA Manager.

## v27.15
- Bugs de celular/tablet: título `[Módulo] [MOBILE] …` e descrição com as telas testadas (ex.: Celular — 375×667, Tablet — 768×1024), toque e recomendação de conferir em aparelho real.

## v27.16
- Título do bug mostra o tipo do teste em colchetes: [MOBILE], [PERFORMANCE], [ACESSIBILIDADE], [API] (e [SEGURANÇA] quando houver teste com esse tag).

## v27.17
- Bug traz a "URL da tela testada" (onde o teste terminou/falhou, sem parâmetros de busca) na descrição.

## v27.18
- Histórico de retestes no bug: quando o dev corrige e o teste falha de novo, o bug reabre com uma nota datada ("o problema CONTINUA, mesmo erro" ou "OUTRO motivo, novo erro", com o erro de antes e o de agora) e "Possivelmente relacionado a" outros bugs abertos com o mesmo endpoint/HTTP. Quando passa, a nota diz que a correção parece ter funcionado. O histórico também vai ao QA Manager.

## v27.19
- Todo bug traz a seção "VALIDAÇÃO PELO QA HUMANO" e as notas de reteste lembram de confirmar manualmente.

## v27.20
- "Apagar o que o robô criou": se o SISTEMA falha ao excluir (erro HTTP/JS na exclusão, ou o item continua na lista depois de confirmado), abre bug `[Módulo] Excluir item criado pelo robô em /tela — …` (um por tela; reabre se já tinha sido resolvido). Falha só do robô (não achou botão/confirmação) continua só como aviso.

## v27.21
- CRUD completo por tela: Criar/Ler (item com a tag aparece), Editar (salva e a lista reflete) e Excluir (some da lista). Falha do sistema em editar/excluir abre bug; tabela "CRUD das telas" no relatório.

## v27.22
- "Enviar os casos para a tela de cenários do sistema (PTHI)": o robô entra com o perfil de acesso, abre a tela de cenários, cria cada caso pelo formulário (título, descrição, passos, esperado, prioridade, módulo — pelos rótulos), confere na lista e não duplica. Só em homologação; tag no título; "Ensaio" preenche 1 cenário sem salvar.
- QA Manager: "Escolher um projeto que já existe (ex.: PTHI)": envia casos/ciclo/bugs para ele, reaproveita módulos de mesmo nome e só apaga depois o que o robô criou.

## v27.23
- Relatório: bloco "Criado no sistema pelo robô" (ex.: startup nova, com a tag) e aviso para desmarcar "Apagar" se quiser ver no sistema.
- Envio ao QA Manager: a descrição do ciclo traz o que o robô criou no sistema testado e o CRUD por tela.

## v27.24
- CRUD em mais telas: com "Preencher e avançar", em telas de lista o robô clica em Novo/Criar/Adicionar/Cadastrar/Incluir, preenche e salva um item com a tag — só nos módulos marcados para retestar. Depois lista, edita e exclui (bloco "CRUD das telas").
- Corrigido: o clique em "Salvar" podia pegar um botão escondido (de janela fechada) e a edição ser dada como salva sem ser.

## v27.25
- O card "Enviar os casos para a tela de cenários" usa o nome do projeto selecionado (ex.: "…de PTHI", "…de Demo") e não aparece para o projeto do próprio QA Manager, que tem o card dele.

## v27.26
- Módulos para retestar: ✎ renomear e 🗑 excluir em cada módulo (e ✎ nos módulos cadastrados). Renomear troca nos casos, no escopo e nas ligações e vale nas próximas rodadas; excluir move os casos para "Geral" (nada é apagado).

## v27.27
- Login do robô: o botão de entrar agora é escolhido perto do campo de senha, por texto (Entrar, Login, Acessar…), ignorando "mostrar senha", "esqueci a senha", cadastro, cookies e login social; se nada muda em 3 s, aperta Enter no campo de senha. Campos com máscara (CPF) são digitados tecla por tecla quando o preenchimento é descartado.
- O aviso "Login não realizado…" agora aparece nos avisos do relatório.

# Integração com o ClickUp (v1.8.2)

**Enviar:** na tela de Bugs, marque os bugs e clique em "Enviar ao ClickUp como task". O link da task fica na coluna Tracker.
**Espelhar:** quando a task muda de status no ClickUp (ex.: "em andamento"), o status do bug muda aqui.

## Configuração (só admin, uma vez)
1. ClickUp → Configurações → Apps → API Token (começa com `pk_`).
2. Na tela de Bugs, clique em ⚙ → cole o token → "Salvar token" (fica criptografado, não volta para a tela).
3. "Buscar listas (boards)" → escolha a lista → "Usar esta lista".
4. (Opcional) "Ligar espelhamento automático": cria um webhook no ClickUp apontando para este servidor. Exige servidor em https
   (defina `PUBLIC_API_URL=https://seu-servidor` se estiver atrás de proxy). Sem isso, use "↻ Sincronizar status".

## Quem pode o quê
- Admin: configura token, lista e espelhamento.
- Admin, manager e editor: enviam bugs e sincronizam. Viewer só consulta.

## Mapa de status (ClickUp → bug)
tipo open / "a fazer" → aberto · "em andamento", "review", "teste" → em andamento · tipo done / "concluído" → corrigido · tipo closed → fechado.
Status que o QA Manager não sabe traduzir não mudam o bug (aparecem em "Sincronizar status").

## Envio automático (opcional)
No ⚙, marque "Enviar ao ClickUp assim que um bug for criado". Vale só para bugs criados na tela "Novo bug" por admin/manager/editor.
Bugs vindos do QA Autopilot continuam manuais. Se o ClickUp falhar, o bug é criado normalmente e você envia depois pelo botão.

## Rodando local com Docker
Abra `http://localhost:8080/qa-manager/` (login inicial `admin@qa.com` / `admin123`). A tela usa o backend do próprio compose, não o servidor publicado.

## Token: cada pessoa usa o seu (v1.8.3)
Cada usuário (editor ou acima) cola o próprio token pessoal em ⚙ ClickUp (ClickUp → Configurações → API da ClickUp). A task sai no nome de quem enviou. Sem token pessoal, o envio é bloqueado. O admin escolhe a lista e liga o espelhamento. Os tokens ficam criptografados no banco.

## v1.8.6: anexos e status nos dois sentidos
- Ao enviar, os arquivos de evidência do bug (até 10) são anexados na task.
- Mudou o status do bug aqui → muda na task (usa o status equivalente da lista; se não houver, registra no histórico). Usa o token de quem mudou.
- Mudou na task → muda aqui (webhook ou "Sincronizar status").

## v1.8.7: quem moveu e responsável espelhados
- Mudou o status da task no ClickUp → o bug muda aqui, o histórico mostra o status e **quem moveu** ("movido no ClickUp por Fulano"). Se a pessoa tiver usuário no QA Manager com o **mesmo e-mail** (ou mesmo nome), a mudança aparece no nome dela.
- Atribuiu alguém à task → vira o **responsável** do bug (casando pelo e-mail/nome do usuário) e ele recebe notificação. Remover o responsável na task limpa aqui. Sem usuário correspondente, o histórico avisa para cadastrar com o mesmo e-mail.
- "Sincronizar status" também atualiza o responsável.
- **Importante:** quem já ligou o espelhamento deve **desligar e ligar de novo** (Opções do admin) para o ClickUp passar a avisar também as trocas de responsável.

## v1.8.9: responsável travado + nome sem conta
- Bug que está no ClickUp: o campo Responsável é definido lá; aqui fica só leitura ("🔗 definido no ClickUp") e editar o bug não o troca.
- Se o dev atribuído no ClickUp ainda não tem usuário no QA Manager (e-mail/nome iguais), o **nome dele do ClickUp aparece mesmo assim** (lista e tela do bug); quando o usuário for cadastrado e a task for sincronizada, passa a ser o usuário de verdade. Coluna nova `bugs.clickup_assignee` criada sozinha.

## v1.8.11: novo status "Em revisão"
Bug com a correção feita e aguardando o QA conferir (o robô viu o teste passar no reteste, ou a task está em "revisão/teste/homologação" no ClickUp). Conta como ativo, tem card próprio e entra nos dashboards. Fluxo: Aberto → Em andamento → **Em revisão** → Corrigido/Fechado. Usa o Autopilot v28.21 (envia IN_REVIEW como "Em revisão").

## v1.8.12: tag a-confirmar
Bug do Autopilot marcado "[A CONFIRMAR]" (caso sugerido pela IA, teste duvidoso ou cenário que só abre a tela) vai ao ClickUp com a tag `a-confirmar`.

## v1.8.13: importar do ClickUp
Task criada **direto no ClickUp** (na lista configurada) vira bug no QA Manager:
- **⬇ Importar do ClickUp** (botão na tela de Bugs, para quem edita): traz as tasks abertas da lista que ainda não são bugs, no projeto selecionado no topo.
- **Automático** (Opções do admin → "Importar automaticamente…"): cada task nova da lista vira bug no projeto escolhido. **Desligue e ligue de novo o espelhamento** para o ClickUp passar a avisar as tasks novas.
- Campos: título = nome da task; descrição = texto da task + "Importado do ClickUp, criado por Fulano"; severidade/prioridade pela prioridade do ClickUp (urgente→crítica, alta→alta, normal→média, baixa→baixa); status pelo status da task; responsável pelo e-mail/nome (ou só o nome do ClickUp se não tiver conta); link da task no Tracker. Daí em diante o espelhamento de status e responsável funciona como nos outros bugs.
- Não reimporta o que já é bug, nem as tasks criadas pelo próprio QA Manager (tag `qa-manager`).
- O webhook usa o token de quem ligou o espelhamento (guardado cifrado, só para isso).

## v1.15.0: "Código do robô" em campo próprio
- O caso de teste ganhou o campo **Código do robô (QA Autopilot)**: a identificação interna que o Autopilot usa para reconhecer o caso e não criar cópia. Aparece na edição do caso, com uma explicação curta, quando o caso veio do Autopilot.
- **Só o administrador altera ou apaga.** Os demais perfis veem o campo bloqueado. Se o admin apagar, o Autopilot pode criar um caso repetido ao enviar de novo (o campo avisa isso).
- Mudança de banco: coluna nova `ref_externa` em `test_cases` (só acrescenta, aplicada sozinha ao subir). Precisa estar no ar antes do Autopilot v28.54.

## v1.14.0: excluir módulo distribuindo os casos
- Ao excluir um módulo que tem casos, abre uma lista com **cada caso e o módulo sugerido** (pelo texto do título, passos e descrição, entre os módulos que já existem). Você ajusta o que quiser, escolhe um destino para os que ficaram sem sugestão e confirma; só então o módulo é excluído.
- Os bugs ligados a cada caso acompanham o novo módulo. Só aceita destino do mesmo projeto.
- Serve para limpar módulos que não são módulos de verdade, como os "IA · sugeridos" criados por versões antigas do Autopilot. Módulos "IA · …" não aparecem como destino.

## v1.13.1: cartão "Bugs que voltaram" só aparece quando há bug que voltou
- No Dashboard o cartão some quando nenhum bug voltou (número zero não ocupa espaço).

## v1.13.0: bugs que voltaram
- **Bugs**: caixinha "↩ Voltaram (N)" filtra os bugs que já foram Corrigidos/Fechados e reabriram; a lista mostra a etiqueta "↩ Voltou" (com ×N se foi mais de uma vez).
- **Dashboard**: cartão "Bugs que voltaram" (respeita o projeto escolhido).
- Lido do histórico de status de cada bug. Mudanças feitas antes de o histórico existir (ou não registradas pelo espelhamento do ClickUp) não aparecem.

## v1.12.6: Autopilot abre no mesmo projeto
- "Abrir o Autopilot" passa o projeto selecionado no QA Manager (id e nome). O Autopilot (v28.44+) abre nesse projeto: primeiro pelo vínculo de envio ("Enviar ao QA Manager"), depois pelo nome. Se não achar, avisa e mantém o projeto que estava aberto.
## v1.12.5: chat responde sobre a rodada e o mapa de telas do robô
- Perguntas como "como foi a última rodada do robô?" e "quais telas o robô mapeou?" são respondidas com o que o Autopilot enviou (v28.43+), sem sair do servidor.
## v1.12.4: a lista de Bugs mostrava só os 50 mais novos
- A tela de Bugs (e Plano de teste, detalhe do bug e Ciclos) pedia a lista sem informar o limite, e o servidor devolvia só os 50 bugs mais recentes. Os mais antigos não apareciam, nem nos contadores (Abertos, Corrigidos…), embora existissem e fossem sincronizados com o ClickUp.
- Agora essas telas pedem até 2000 bugs. Sem limite informado, o padrão do servidor continua em 50.
## v1.12.3: chat responde sobre ciclos de teste
- "No último ciclo, qual a porcentagem de erros?" agora usa os resultados reais das execuções, e não uma busca nos títulos dos casos.
- A resposta mostra o total, quantas passaram, falharam, foram bloqueadas ou não executadas, e a taxa de erro (falhou) sobre o total e sobre o que já foi executado.
- "Último ciclo" = o criado mais recentemente. Também aceita o nome do ciclo ou "últimos ciclos" (até 5). Só nomes e contagens: nada de bugs ou pessoas.
## v1.12.2: chat de ajuda responde melhor
- Novos guias: criar ciclo de teste, registrar resultado, criar módulo, criar caso, criar projeto e dashboard.
- A busca só devolve um guia quando o título ou as palavras-chave batem. Antes, "criar um ciclo" devolvia os guias de bug.
- "Que projeto é o PTHI?" / "sobre o projeto" devolve um resumo (módulos, casos, bugs, ambientes). Se o projeto não tem a resposta, o chat segue para os guias de uso.
## v1.12.1: novo ícone do chat
- O botão e o painel do chat usam um balão de conversa com um bug dentro (no lugar do emoji).

## v1.12.0: o chat também responde sobre o projeto
- Com um projeto selecionado, o chat responde sobre módulos, casos de teste, contagem de bugs, ambientes e o que o robô aprendeu. Só para quem tem acesso ao projeto.
- Padrão: busca local, sem enviar nada para fora. Em **Usuários → Chat de ajuda**, o admin pode permitir que a IA receba a estrutura do projeto. Desligado por padrão. Bugs (títulos, descrições, comentários) nunca vão para a IA.
- Novo armazenamento de conhecimento por projeto, com máscara de segredos. O ícone do chat é um balão de conversa com um bug dentro.

## v1.11.0: chat de ajuda com voz
- Botão **Ajuda** (balão de chat com um bug) em todas as telas: tira dúvidas de uso do QA Manager, digitando ou falando.
- Modo básico (busca nos guias, sem custo) e modo com IA opcional (Claude, só com base nos guias). Veja `HELP_CHAT.md`.
- Nenhum dado do sistema vai para a IA, e o chat não executa ações.
- Limite diário de perguntas com IA por pessoa; acabando, volta ao modo básico.

## v1.10.0: acesso ao Autopilot controlado pelo admin
- Novo menu **Automação → Autopilot**, que só aparece para o admin e para quem o admin liberar. Abre o Autopilot numa janela própria (o login dele ainda é separado).
- Em **Usuários**, coluna **Autopilot** (só admin vê): caixa "liberado" por pessoa. Todos começam sem acesso; admin tem sempre.
- O admin configura o endereço do Autopilot na própria tela do Autopilot (aceita só http e https).
- O servidor confere o acesso no banco a cada chamada, e não pelo papel que vem no token.
- Quem teve o acesso mudado precisa entrar de novo (ou recarregar a página) para o menu aparecer ou sumir.

## v1.9.3: aviso sobre spam
- Tela "Esqueci minha senha": depois de enviar, aparece o aviso "Não chegou? Olhe a caixa de spam e clique em Não é spam".
- Os e-mails de redefinição de senha e de notificação trazem a mesma orientação no rodapé.
- A dica também está no balãozinho de "Receber notificações por e-mail" (menu lateral).

## v1.9.2: acentos no aviso de menção
- A notificação "Você foi mencionado em um comentário" saía sem acento ("Voce ... comentario"). Corrigido; vale para o sino e para o e-mail.

## v1.9.1: "Esqueci minha senha" não trava mais em "Enviando..."
- O pedido responde na hora e o e-mail sai em segundo plano. Antes a tela esperava o servidor de e-mail e podia ficar presa.
- O envio tem limite de tempo (10 s para conectar, 20 s de silêncio). Falhas aparecem no log do servidor com o prefixo `[mail]`, sem senha nem conteúdo.

## v1.9.0: "Esqueci minha senha" e notificações por e-mail
- **Esqueci minha senha** na tela de login: link por e-mail (vale 30 min, uso único; só o hash fica no banco; resposta igual exista o e-mail ou não).
- **Notificações por e-mail**: bug atribuído e menção chegam também por e-mail. Cada pessoa liga/desliga em "Receber notificações por e-mail" (menu lateral).
- Faixa **E-mail** em Usuários (só admin): mostra se está ligado e envia e-mail de teste.
- Tudo é opcional: sem `SMTP_HOST` e `SMTP_FROM` nada muda. Guia: `EMAIL.md`.
- Novo no banco: tabela `password_resets` e coluna `users.notify_email` (criadas sozinhas ao iniciar).

## v1.8.25: módulo pela tag do título
- O módulo é achado pela tag `[Assim]` do título, ignorando acento e singular/plural: [Edital] → Editais, [Usuario] → Usuários. Procura só nos módulos do projeto do bug.
- [E-mail] / [Email] → módulo Notificações (criado se faltar no projeto).
- Tags de plataforma ([Mobile], [Web], [Android], [iOS]…) NÃO viram módulo: vale a próxima tag. `[Mobile] [Edital] ...` → Editais. "Mobile" foi adicionado aos tipos de teste do bug.
- Tags desconhecidas ([Avaliação], [Startup]…) não criam nada.
- "Importar do ClickUp" também preenche o módulo dos bugs do projeto que estavam sem módulo, e a mensagem diz quantos.

## v1.8.23: filtro "Criado por" nos Casos de Teste
- Novo filtro na lista de Casos de Teste para ver só os casos criados por uma pessoa (autor vem do histórico "criou o caso de teste"). Casos importados ou antigos sem esse registro aparecem em "(sem autor)". Botão "Limpar" junto.

## v1.8.22: "Aberto por" também para bugs importados sem usuário
- Bugs importados do ClickUp cujo criador não tem conta no QA Manager mostravam "—". Agora usam o nome do criador da task (guardado na descrição) na coluna "Aberto por", na busca e no filtro "Criado por".

## v1.8.21: filtro "Criado por"
- Novo filtro na lista de Bugs para ver só os reports de uma pessoa (a lista vem dos autores existentes; "(sem autor)" mostra os que não têm). Entra no botão "Limpar".

## v1.8.20: lista vazia em "Página 2 de 1"
- Correção: ao clicar num cartão (Abertos, etc.) estando numa página adiante, a lista ficava vazia ("Página 2 de 1"). Agora volta à página 1 e a página nunca passa do total.

## v1.8.19: lista de bugs completa e origem visível
- Correção: com "Todos os ciclos" a lista mostrava só bugs ligados a algum ciclo, então os importados do ClickUp ficavam escondidos (11 de 48). Agora mostra todos. "Sem vínculo com ciclo" continua separando os sem ciclo.
- Correção: o seletor de itens por página (10/25/50/Todos) não tinha efeito; a paginação sempre usava 10.
- Novo: bugs importados do ClickUp ganham o selo "⬇ importado" na coluna Tracker e o filtro "Origem" (importados do ClickUp / criados aqui).

## v1.8.18: "Sincronizar status" mostra o que encontrou
- A mensagem agora lista os status que vieram do ClickUp com a contagem (ex.: IN REVIEW (2)), quantas tasks não puderam ser lidas e quantos bugs já fechados aqui não são conferidos. Serve para achar por que um cartão continua zerado.

## v1.8.17: vínculo do bug com o caso de teste no ciclo
- Antes: o bug marcava como "falhou" o caso em TODOS os ciclos ativos e sobrescrevia bug já vinculado. Agora liga só um ciclo: o escolhido no novo campo "No ciclo" do formulário ou, sem escolha, o ciclo ativo mais recente que tem o caso.
- Nunca troca um bug já vinculado; sem escolher ciclo, também não mexe em execução que passou.
- Editar o bug e escolher/trocar o caso de teste também vincula.

## v1.8.16: status do ClickUp em inglês e português

- Correção: "Sincronizar status" deixava "Em revisão" zerado. O sistema não reconhecia nomes em inglês (PENDING, BLOCKED, FINISHED) e o tipo do status podia sobrepor o nome (IN REVIEW).
- Agora o nome é lido sem acento/caixa e vale EN + PT: BACKLOG/PENDING/BLOCKED → aberto; EM PROGRESSO → em andamento; IN REVIEW / EM REVISÃO → em revisão; COMPLETED → corrigido; FINISHED → fechado.
- Ao enviar status para o ClickUp, evita escolher BLOCKED/PENDING para "aberto".

## v1.8.15: relatórios mais seguros e legíveis
- Relatório de Defeitos: a coluna Descrição agora mantém as quebras de linha (RESUMO, PASSOS, MEDIÇÕES DA TELA aparecem em linhas separadas) e ficou um pouco mais larga.
- Todo texto que vem de fora (título, descrição, módulo, versão, criado por, ambiente, casos de teste) é escapado antes de entrar no HTML dos relatórios (Defeitos, Qualidade, Regressão, Notas de versão, Risco, Status, Técnico, Cobertura). Antes, um valor com `<` ou código HTML vindo do sistema testado podia quebrar o relatório ou executar script. Links do tracker só aceitam http/https.
- `npm run check:reports` (pasta frontend) confere isso com um bug de teste malicioso.

## v1.8.14: paginação compacta
Listas com muitas páginas (ex.: 36) mostram `1 … 4 5 [6] 7 8 … 36` em vez de uma fileira com todos os números, que estourava a largura e empurrava a tela (o menu lateral cobria as colunas). A área principal também não cresce mais além da janela.

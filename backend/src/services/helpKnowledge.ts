/**
 * Guia do QA Manager usado pelo chat de ajuda. É a ÚNICA fonte das respostas:
 * o assistente não recebe dados de bugs, casos, usuários nem de nenhuma outra tabela.
 * Mantenha curto e fiel ao que o sistema faz hoje.
 */
export interface HelpTopic { id: string; title: string; keywords: string[]; body: string }

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: "criar-bug", title: "Como criar um bug",
    keywords: ["criar bug", "novo bug", "abrir bug", "registrar bug", "reportar", "cadastrar bug", "bug"],
    body: "Abra o menu Bugs e clique em \"+ Novo bug\". Preencha título, descrição, severidade, prioridade, módulo e ambiente. Se quiser ligar o bug a um teste, escolha o Caso de teste (e, opcionalmente, o ciclo). Salve ao final.",
  },
  {
    id: "vincular-caso", title: "Vincular um bug a um caso de teste e a um ciclo",
    keywords: ["vincular", "vinculo", "no ciclo", "execucao", "falhou", "ligar bug", "vincular bug"],
    body: "Ao criar o bug, escolha o Caso de teste e, se quiser, o campo 'No ciclo'. O sistema marca a execução daquele caso como 'falhou' e grava o bug nela. Com um ciclo escolhido, só aquele ciclo é afetado. Sem ciclo escolhido, vale o ciclo ativo mais recente que tem o caso. Um bug já vinculado nunca é trocado, e uma execução que passou não é alterada nesse caso. Editar o bug e escolher o caso de teste também vincula.",
  },
  {
    id: "criar-ciclo", title: "Como criar um ciclo de teste",
    keywords: ["criar ciclo", "novo ciclo", "ciclo de teste", "ciclos de teste", "cadastrar ciclo", "abrir ciclo", "adicionar testes", "plano de teste", "plano"],
    body: "Abra o menu Ciclos de Teste e clique em \"+ Novo ciclo\". Preencha o Nome (obrigatório) e, se quiser, Versão, Status, Data início, Data fim, Tipos de teste e Descrição, e salve. Depois clique em \"▶ Abrir\" no ciclo e use \"+ Adicionar testes\" para escolher os casos de teste que entram nele. O botão Plano mostra se o plano de teste já foi criado (✅ Plano) ou ainda está pendente (⚠️ Plano).",
  },
  {
    id: "executar-teste", title: "Como registrar o resultado de um teste",
    keywords: ["executar teste", "registrar resultado", "resultado do teste", "marcar passou", "marcar falhou", "executar caso", "evidencia", "anexar evidencia", "executar"],
    body: "Abra o ciclo (\"▶ Abrir\") e, na lista de execuções, clique no botão ▶ da linha do caso. Escolha o Status do resultado, escreva um Comentário, informe a URL de evidência ou anexe arquivos de evidência, e use \"Vincular bug\" se já existir um bug para essa falha. Salve ao final.",
  },
  {
    id: "criar-modulo", title: "Como criar um módulo",
    keywords: ["criar modulo", "novo modulo", "cadastrar modulo", "adicionar modulo"],
    body: "Abra o menu Módulos e clique em \"+ Novo módulo\". Informe o Nome e, se quiser, a Descrição. Os casos de teste pertencem a um módulo, então crie o módulo antes dos casos.",
  },
  {
    id: "criar-caso", title: "Como criar um caso de teste",
    keywords: ["criar caso", "novo caso", "caso de teste", "casos de teste", "cadastrar caso", "importar excel", "importar planilha", "exportar"],
    body: "Abra o menu Casos de Teste e clique em \"+ Novo caso\". Escolha o módulo e preencha título, pré-condições, passos, resultado esperado e prioridade. A mesma tela permite importar casos de uma planilha Excel e exportar pelo botão Exportar.",
  },
  {
    id: "criar-projeto", title: "Como criar um projeto",
    keywords: ["criar projeto", "novo projeto", "cadastrar projeto", "projetos", "logo do projeto"],
    body: "Admin e Gerente abrem Administração → Projetos e criam um novo projeto com Nome, Descrição e, se quiser, a Logo. Para uma pessoa enxergar o projeto, vincule-a a ele na tela Usuários (quem não é Admin só vê os projetos vinculados).",
  },
  {
    id: "dashboard", title: "Dashboard e filtros",
    keywords: ["dashboard", "painel", "indicadores", "taxa de sucesso", "taxa de falha", "periodo", "exportar relatorio"],
    body: "O Dashboard mostra casos cadastrados, total executado, taxas de sucesso e de falha, bloqueados, não executados e bugs, com gráficos por status. Dá para filtrar por Período, Ciclo, Módulo e Status da execução. O botão Exportar gera os relatórios.",
  },
  {
    id: "atribuir-mencionar", title: "Atribuir um bug e mencionar alguém",
    keywords: ["atribuir", "responsavel", "mencionar", "mencao", "arroba", "notificar", "comentario"],
    body: "Escolha o responsável no próprio bug. A pessoa recebe um aviso no sino e, se estiver com a opção ligada, também por e-mail. Para mencionar alguém, escreva @ seguido do nome num comentário do bug.",
  },
  {
    id: "email-notificacoes", title: "Notificações por e-mail",
    keywords: ["email", "e-mail", "notificacao", "notificacoes", "spam", "desligar", "desativar", "receber"],
    body: "Quando você é atribuído a um bug ou mencionado, recebe um e-mail além do aviso no sino. Para parar de receber, desmarque 'Receber notificações por e-mail' no menu lateral. O primeiro e-mail pode cair no spam: abra-o e clique em 'Não é spam' para os próximos chegarem na caixa de entrada.",
  },
  {
    id: "esqueci-senha", title: "Esqueci minha senha",
    keywords: ["senha", "esqueci", "redefinir", "recuperar", "trocar senha", "login"],
    body: "Na tela de login, clique em 'Esqueci minha senha' e informe o e-mail da sua conta. Você recebe um link que vale por 30 minutos e só pode ser usado uma vez. Olhe também o spam. Se a tela disser que a recuperação não está ligada, ou se o seu e-mail não for real, peça ao administrador para redefinir a senha em Usuários.",
  },
  {
    id: "clickup", title: "ClickUp: enviar, importar e sincronizar status",
    keywords: ["clickup", "task", "importar", "sincronizar", "status", "enviar", "espelhar", "webhook"],
    body: "O administrador configura o ClickUp (botão de configuração na tela de Bugs) e cada pessoa usa o seu token pessoal. Na lista de Bugs, marque os bugs e envie ao ClickUp. 'Importar do ClickUp' traz as tasks da lista como bugs. 'Sincronizar status' atualiza o status dos bugs já ligados ao ClickUp e mostra a lista de status lidos. Bugs já fechados não são conferidos. O espelhamento automático (webhook) só funciona na versão online, porque o ClickUp precisa alcançar o servidor pela internet.",
  },
  {
    id: "ciclos-arquivados", title: "Arquivar ciclos e ver bugs de ciclos arquivados",
    keywords: ["arquivar", "arquivado", "arquivados", "ciclo arquivado", "finalizados", "fechado"],
    body: "Arquivar um ciclo fecha automaticamente os bugs ligados a ele (aparecem com um cadeado) e não avisa o ClickUp. Para vê-los, abra Bugs, vá na aba Finalizados e marque 'Mostrar bugs de ciclos arquivados'. Se a lista vier vazia, clique em 'Limpar' para tirar os outros filtros.",
  },
  {
    id: "filtros-bugs", title: "Filtros e paginação da lista de Bugs",
    keywords: ["filtro", "filtrar", "criado por", "origem", "importado", "paginacao", "pagina", "limpar", "buscar"],
    body: "Na lista de Bugs há filtros por módulo, severidade, ciclo, 'Criado por' e 'Origem' (importados do ClickUp ou criados no QA Manager), além dos cartões de status no topo. O botão 'Limpar' remove todos os filtros. A paginação permite 10, 25, 50 ou todos por página. Bugs importados do ClickUp têm o selo 'importado'.",
  },
  {
    id: "modulo-tag", title: "Módulo preenchido pela tag do título",
    keywords: ["tag do titulo", "tag no titulo", "colchetes", "mobile", "tipo de teste", "modulo pela tag", "modulo importado"],
    body: "Ao importar do ClickUp, o módulo pode vir da tag entre colchetes no título, como [Editais]. [E-mail] vai para o módulo Notificações. Tags de plataforma como [Mobile], [Web] ou [Android] não viram módulo: vale a próxima tag, e o tipo de teste do bug pode ser Mobile. Tags sem módulo correspondente deixam o módulo vazio.",
  },
  {
    id: "usuarios-perfis", title: "Usuários e perfis de acesso",
    keywords: ["usuario", "usuarios", "perfil", "perfis", "admin", "gerente", "colaborador", "visualizador", "permissao", "criar usuario"],
    body: "Os perfis são Admin (acesso total, inclusive Backup), Gerente (tudo, exceto Backup), Colaborador/Tester (cria e edita nos projetos atribuídos) e Visualizador (somente leitura). Admin e Gerente criam usuários em Usuários. Quem não é Admin precisa estar vinculado a pelo menos um projeto para ver os dados.",
  },
  {
    id: "autopilot-acesso", title: "Acesso ao Autopilot",
    keywords: ["autopilot", "robo", "automacao", "acesso", "liberar", "teste automatizado"],
    body: "O menu Autopilot só aparece para o Admin e para quem o administrador liberou, na coluna 'Autopilot' da tela de Usuários. Ele abre o Autopilot numa janela separada, com login próprio. Se o endereço for localhost, só funciona no computador onde o Autopilot está rodando. Se você não vê o menu, peça acesso ao administrador.",
  },
];

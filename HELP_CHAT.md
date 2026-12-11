# Chat de ajuda do QA Manager

Botão **Ajuda (balão de chat com um bug)** no canto inferior direito de todas as telas (depois do login). Aceita digitar ou falar (microfone, em navegadores com reconhecimento de voz, como Chrome e Edge).

## Dois modos
- **Básico (padrão, sem custo):** busca nos guias do sistema (`backend/src/services/helpKnowledge.ts`) e mostra o trecho certo.
- **Com IA (opcional):** se houver a chave, o Claude redige a resposta, usando **somente** os guias. Se a IA falhar ou o limite diário acabar, o chat volta sozinho para o modo básico.

## Ligar a IA (opcional)
No Render, em **Environment**:

| Variável | Valor |
|---|---|
| `ANTHROPIC_API_KEY` | a chave da API da Anthropic (**só no Render, nunca no chat nem no git**) |
| `HELP_AI_MODEL` | opcional; padrão `claude-haiku-5-5` |
| `HELP_AI_DAILY_LIMIT` | opcional; perguntas com IA por pessoa por dia; padrão 30 |

No Docker local, as mesmas variáveis vão no `.env`. O contador diário fica na memória do servidor e zera quando ele reinicia.

## Perguntas sobre o projeto
Com um projeto selecionado, o chat também responde sobre ele: módulos e casos de teste, contagem de bugs, ambientes e **o que o robô aprendeu**.
- **Quem pode perguntar:** só quem tem acesso ao projeto (mesma regra da lista de projetos).
- **Sem IA (padrão):** a resposta vem de busca local, sem enviar nada para fora.
- **Com IA:** só se o admin ligar o interruptor em **Usuários → Chat de ajuda** ("Permitir que a IA receba a estrutura do projeto"). Desligado por padrão.
- **O que nunca vai à IA:** título e descrição de bugs, comentários e dados de pessoas. Só nomes de módulos, títulos de casos, contagens e o texto de conhecimento.
- **De onde vem "o que o robô aprendeu":** de textos guardados por projeto (`project_knowledge`). Admin ou gerente com acesso ao projeto envia por `PUT /api/help/projects/:id/knowledge` com `{source: "autopilot" | "manual", title, content}`. O envio automático pelo Autopilot vem numa próxima versão. Senhas, tokens, chaves e CPF são mascarados antes de guardar.

## O que vai para a IA (dúvidas de uso)
Só a pergunta digitada e o texto dos guias. **Nenhum dado do sistema** (bugs, casos, usuários, tokens) é enviado. O chat não executa ações: só explica como fazer pela tela.

## Manter os guias
Edite `helpKnowledge.ts` quando uma tela ou regra mudar. Cada guia tem título, palavras-chave (para a busca) e o texto. Guia desatualizado gera resposta desatualizada.

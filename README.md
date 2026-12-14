# 📋 QA Manager — Sistema de Gestão de Testes

Sistema completo de gerenciamento de testes de QA com dashboard de métricas, gestão de ciclos, casos de teste, bugs, plano de teste, relatórios executivos e controle de acesso por projeto.

Também conversa com outras ferramentas: **ClickUp** (envia e importa bugs, espelha status), **QA Autopilot** (o robô que gera e roda testes envia casos, ciclos e bugs para cá) e **e-mail** (recuperação de senha e avisos). Tem um **chat de ajuda** que responde sobre o sistema e sobre o projeto.

---

## 🚀 Stack

| Camada | Tecnologia |
|--------|-----------|
| Frontend | React + TypeScript + Vite |
| Backend | Node.js + TypeScript + Express |
| Banco | PostgreSQL (Render) |
| Deploy Frontend | GitHub Pages |
| Deploy Backend | Render (Basic $6/mês) |

---

## 🌐 URLs

- **Frontend:** https://helenajbarros.github.io/qa-manager/
- **Backend:** https://qa-manager-api.onrender.com
- **Banco:** PostgreSQL no Render

---

## 📁 Estrutura

```
qa-manager/
├── frontend/          # React + TypeScript
│   ├── src/
│   │   ├── pages/     # Dashboard, Bugs, Cycles, TestPlan, etc.
│   │   ├── components/# UI, ExportButton, FileUpload
│   │   ├── context/   # AuthContext, ProjectContext
│   │   ├── services/  # resources.ts (APIs)
│   │   └── hooks/     # useAsync
│   └── vite.config.ts
└── backend/           # Node + TypeScript
    └── src/
        ├── controllers/
        ├── services/
        ├── routes/
        ├── middlewares/
        └── database/
```

---

## ⚙️ Instalação local

### Backend
```bash
cd backend
npm install
npm run dev:ts
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

---

## 🗃️ Banco de Dados

Principais tabelas:

| Tabela | Descrição |
|--------|-----------|
| `projects` | Projetos de QA |
| `project_environments` | Ambientes customizáveis por projeto |
| `modules` | Módulos de cada projeto |
| `test_cases` | Casos de teste |
| `test_cycles` | Ciclos de teste |
| `test_executions` | Execuções dos casos |
| `test_plans` | Planos de teste por ciclo |
| `bugs` | Bugs com environment_id e version |
| `users` | Usuários com controle de acesso |
| `user_projects` | Vínculo usuário ↔ projeto |
| `evidence_files` | Arquivos de evidência |
| `bug_activity` | Histórico de cada bug (criação, mudanças de status, envio ao ClickUp…). Dele saem o tempo de resolução e os "bugs que voltaram" |
| `bug_comments` | Comentários dos bugs |
| `notifications` | Avisos (sino) e base para o e-mail |
| `password_resets` | Pedidos de "Esqueci minha senha" (só o hash do código) |
| `app_settings` | Configurações do sistema (ClickUp, chat de ajuda…) |
| `project_knowledge` | Conhecimento do projeto para o chat (ex.: o que o robô aprendeu) |

`test_cases` também guarda `ref_externa` (o **Código do robô**, veja abaixo).

---

## 👥 Perfis de Acesso

| Perfil | Permissões |
|--------|-----------|
| Admin | Acesso total incluindo backup |
| Gerente | Tudo exceto backup, cria usuários |
| Colaborador | Cria e edita nos projetos vinculados |
| Visualizador | Somente leitura |

> Usuários sem projeto vinculado não têm acesso a nenhuma funcionalidade.

O menu **Autopilot** só aparece para quem o admin liberou (Usuários → "Acesso ao Autopilot"). O admin sempre tem acesso.

---

## 📊 Funcionalidades

### Dashboard
- Métricas por ciclo ativo (sucesso, falha, bloqueados)
- Filtros por período, ciclo, módulo e versão
- Gráfico de bugs por ambiente (customizável)
- Histórico por versão com tooltip nos ciclos

### Casos de Teste
- CRUD com módulo, prioridade, passos e resultado esperado
- Paginação com seletor (10/25/50/Todos)
- Filtro **Criado por**
- Exportar em Excel e HTML+PDF
- **Código do robô**: nos casos que vieram do QA Autopilot aparece, na edição, a identificação interna que o robô usa para reconhecer o caso e não criar cópia. **Só o admin altera ou apaga** (os outros perfis veem bloqueado); se apagar, o Autopilot pode criar um caso repetido ao enviar de novo.

### Módulos
- Criar, renomear e excluir.
- Ao excluir um módulo que tem casos, o sistema mostra **cada caso com o módulo sugerido** (pelo texto do caso) para você ajustar e só então exclui. Os bugs ligados acompanham. Serve para limpar módulos criados por engano.

### Ciclos de Teste
- Execução por caso de teste com status
- Upload de evidências
- Indicador visual de Plano de Teste criado/pendente
- Tooltip com métricas por versão

### Plano de Teste
- Criado antes do ciclo de testes
- Pré-preenchido automaticamente com dados do projeto
- Risco por módulo calculado pelo histórico de bugs
- Pré-preenche com ciclo anterior quando existe
- Exportar como PDF
- Permissão: Admin/Gerente editam, demais visualizam

### Bugs
- Ambiente customizável por projeto (environment_id)
- Campo versão para rastreio
- Filtro por ciclo, sem vínculo com ciclo (exploratórios)
- Filtros por status, severidade, módulo, **Criado por** e **Origem** (criado aqui ou importado do ClickUp)
- **Bugs que voltaram**: caixinha "↩ Voltaram", etiqueta "↩ Voltou" (com ×N) e cartão no Dashboard (aparece só quando há algum). Conta quando o bug sai de Corrigido/Fechado e reabre, lido do histórico de status
- Vínculo do bug com o caso de teste e o ciclo (a execução do caso vira "falhou")
- Abas Ativos / Finalizados; a lista traz todos os bugs do projeto (até 2000)
- Link público compartilhável

### ClickUp
Enviar bugs como task, importar tasks, espelhar status nos dois sentidos e sincronizar sob demanda. Configuração e regras em [`CLICKUP.md`](CLICKUP.md).

### Chat de ajuda
Botão no canto da tela. Responde como usar o sistema, e também sobre o projeto (módulos, casos, bugs, ciclos, última rodada do robô). Aceita voz. Modo básico sem custo; IA opcional, com chave só no servidor e dados do projeto só se o admin ligar. Veja [`HELP_CHAT.md`](HELP_CHAT.md).

### E-mail
"Esqueci minha senha" (link de 30 min, uso único) e aviso por e-mail quando alguém é atribuído a um bug ou mencionado. Desligado sem configuração. Veja [`EMAIL.md`](EMAIL.md).

### Autopilot
Menu que abre o QA Autopilot (rodando à parte) já no mesmo projeto em que você está. O robô envia para cá projetos, casos, ciclos e bugs, e o entendimento do sistema que ele construiu alimenta o chat.

### Ambientes
- Configurados por projeto (nome e cor customizados)
- Usados nos bugs e no gráfico do dashboard

### Exportação
| Relatório | Público |
|-----------|---------|
| Excel (.xlsx) | Dados |
| Relatório Técnico (HTML) | Time de QA |
| Relatório de Defeitos | Time de QA |
| Plano de Teste | Time de QA |
| Quality Gate Report | Gestão/Cliente |
| Release Notes de QA | Gestão/Cliente |

---

## 🚢 Deploy

### Frontend (GitHub Pages)
```bash
git push origin main
# GitHub Actions faz o build e deploy automaticamente
```

### Backend (Render)
- Deploy automático ao push no `main`
- Build: `npm install && npm run build`
- Start: `npm start`

---

## 📄 Documentação

- [`CLICKUP.md`](CLICKUP.md) — integração com o ClickUp e **histórico de versões** (changelog completo)
- [`EMAIL.md`](EMAIL.md) — e-mail: variáveis, Gmail com senha de app, spam
- [`HELP_CHAT.md`](HELP_CHAT.md) — chat de ajuda: modos, chave da IA, limites e privacidade
- `QA_Manager_Manual_Usuario_v1_7_0.docx` — Manual do usuário (da v1.7.0, desatualizado)
- `QA_Manager_Documentacao_v1_7_0.docx` — Documentação técnica (da v1.7.0, desatualizado)

---

## 📌 Versão atual: v1.15.0

Histórico completo em [`CLICKUP.md`](CLICKUP.md). Resumo das versões recentes:

| Versão | O que mudou |
|--------|-------------|
| v1.15.0 | **Código do robô** em campo próprio nos casos (só o admin altera) |
| v1.14.0 | Excluir módulo distribuindo os casos pelos módulos certos |
| v1.13.x | **Bugs que voltaram**: filtro, etiqueta e cartão no Dashboard |
| v1.12.x | Chat também responde sobre o projeto, ciclos e o que o robô aprendeu; lista de bugs completa; Autopilot abre no mesmo projeto |
| v1.11.0 | Chat de ajuda com voz |
| v1.10.0 | Acesso ao Autopilot liberado pelo admin |
| v1.9.x | "Esqueci minha senha" e notificações por e-mail |
| v1.8.x | Integração com ClickUp (envio, importação, espelhamento de status), filtros "Criado por" e "Origem", relatórios mais seguros |
| v1.7.0 | Plano de Teste por ciclo, ambientes customizáveis, 4 tipos de relatório, histórico por versão |

---

## 🧪 Testes e documentação da API

```bash
cd backend
npm install
npm test          # Jest + Supertest (health, Swagger, autenticação e permissões)
```

- Documentação interativa (Swagger): `http://localhost:3001/api/docs` (ou `/api/docs` na URL da API em produção).
- O CI (`.github/workflows/ci.yml`) roda build e testes do backend e build do frontend a cada push/PR.
- Segredos (`JWT_SECRET`, senha do banco) ficam só em variáveis de ambiente/`.env`, nunca no repositório.

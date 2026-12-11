# Arquitetura — QA Autopilot

## Visão geral

```
[React + Vite Frontend] <--HTTP/JSON--> [Express API] <--Prisma--> [PostgreSQL]
                                              |
                                              +--> [Anthropic API] (Agentes QA, Executor, Investigador, Documentação)
                                              +--> [Redis + BullMQ] (fila: execução de teste, exploração)
                                                        |
                                                        +--> [Workers embutidos no processo do backend]
                                                                +--> [Playwright headless] (Executor, Exploratório)
```

A partir desta versão, execuções de teste e sessões de exploração não rodam mais de forma
síncrona na requisição HTTP: a rota cria o registro (`Execution`/`ExploratorySession`) com
status `PENDING`/`RUNNING`, enfileira um job no BullMQ e responde imediatamente (202). Um worker
(rodando no mesmo processo Node do backend, ver `src/workers/`) consome a fila, executa o
Playwright de fato e atualiza o registro no banco quando termina. O frontend faz polling do
status a cada 1.5–2s até sair do estado pendente.

## Decisões técnicas do MVP entregue

- **Monolito modular no backend** (Express + rotas por domínio) em vez de microsserviços — mais rápido de rodar e entender no início; migrar para serviços (ex: um serviço separado para execução de testes) quando o volume justificar.
- **Prisma + PostgreSQL** como fonte única da verdade, com schema já cobrindo TODO o domínio do briefing (times, requisitos, planos, execuções, ciclos, bugs, integrações, auditoria) — mesmo os módulos sem UI ainda têm tabela pronta.
- **JWT stateless** para autenticação — simples de escalar horizontalmente.
- **Agente QA como serviço isolado** (`ai.service.ts`) que chama a API da Anthropic com um system prompt especializado e retorna JSON estruturado — é o padrão para implementar os outros agentes.

## Como os outros agentes (Executor, Visual, Exploratório, Investigador, Documentação) se encaixam

Cada agente é, na prática:
1. Uma fila de jobs (BullMQ + Redis) — para não travar a API enquanto roda Playwright/Selenium.
2. Um worker que executa a tarefa (rodar um teste, comparar imagens com uma lib tipo `pixelmatch`, navegar com Playwright em modo autônomo).
3. Persistência do resultado nas tabelas `Execution` / `Bug` já existentes no schema.
4. Um agente de IA opcional na ponta (ex: Investigador chama a Anthropic API com o log/erro para sugerir causa provável).

## Segurança

- Senhas com bcrypt, nunca em texto plano.
- RBAC via enum `Role` no banco + `userRole` no JWT — falta apenas o middleware de autorização por rota (checar `req.userRole` antes de liberar ações administrativas).
- Auditoria: tabela `AuditLog` já modelada — falta plugar um middleware que grave toda mutação relevante.

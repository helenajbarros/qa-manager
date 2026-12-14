# Modelo de Dados — QA Autopilot

```mermaid
erDiagram
    User ||--o{ ProjectMember : "participa"
    Project ||--o{ ProjectMember : tem
    Project ||--o{ Requirement : tem
    Project ||--o{ TestPlan : tem
    Project ||--o{ TestCase : tem
    Project ||--o{ Bug : tem
    Project ||--o{ TestCycle : tem
    Project ||--o{ Integration : tem

    Requirement ||--o{ TestCase : origina
    TestPlan ||--o{ TestCase : agrupa
    TestCase ||--o{ Execution : possui
    TestCase ||--o{ Bug : gera
    TestCycle ||--o{ Execution : agrupa
    Execution ||--o{ Bug : gera

    User ||--o{ TestCase : "dono de"
    User ||--o{ Bug : "reporta"
    User ||--o{ Bug : "responsável por"
    User ||--o{ AuditLog : gera
```

O schema completo (com todos os campos) está em `backend/prisma/schema.prisma`.
Ele já cobre 100% das entidades do briefing original: Usuários, Projetos, Times,
Requisitos, Planos de Teste, Casos de Teste, Ciclos, Execuções, Bugs, Integrações e Auditoria.

import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  // Em produção a senha do admin precisa vir do ambiente — nunca deixe o
  // padrão "123456" num servidor acessível pela internet.
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || (process.env.NODE_ENV === "production" ? "" : "123456");
  if (!adminPassword) {
    throw new Error("Defina SEED_ADMIN_PASSWORD para rodar o seed em produção.");
  }
  const passwordHash = await bcrypt.hash(adminPassword, 10);

  const admin = await prisma.user.upsert({
    where: { email: "admin@qa.com" },
    update: {},
    create: {
      name: "Administrador",
      email: "admin@qa.com",
      passwordHash,
      role: Role.ADMIN,
    },
  });

  const project = await prisma.project.upsert({
    where: { id: "00000000-0000-0000-0000-000000000001" },
    update: {},
    create: {
      id: "00000000-0000-0000-0000-000000000001",
      name: "Projeto Demo",
      description: "Projeto de exemplo criado no seed",
    },
  });

  await prisma.projectMember.upsert({
    where: { projectId_userId: { projectId: project.id, userId: admin.id } },
    update: {},
    create: { projectId: project.id, userId: admin.id, role: Role.ADMIN },
  });

  await prisma.testCase.createMany({
    data: [
      {
        projectId: project.id,
        ownerId: admin.id,
        title: "Login com credenciais válidas",
        type: "FUNCTIONAL",
        priority: "HIGH",
        status: "READY",
        steps: [
          { action: "Acessar a tela de login", expected: "Tela de login exibida" },
          { action: "Preencher email e senha válidos", expected: "Campos preenchidos" },
          { action: "Clicar em Entrar", expected: "Usuário redirecionado ao dashboard" },
        ],
        tags: ["auth", "smoke"],
      },
      {
        projectId: project.id,
        ownerId: admin.id,
        title: "Login com senha inválida",
        type: "FUNCTIONAL",
        priority: "MEDIUM",
        status: "READY",
        steps: [
          { action: "Acessar a tela de login", expected: "Tela de login exibida" },
          { action: "Preencher senha incorreta", expected: "Campo preenchido" },
          { action: "Clicar em Entrar", expected: "Mensagem de erro exibida" },
        ],
        tags: ["auth", "negative"],
      },
    ],
    skipDuplicates: true,
  });

  console.log("Seed concluído. Login: admin@qa.com (senha: SEED_ADMIN_PASSWORD, ou 123456 em desenvolvimento).");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

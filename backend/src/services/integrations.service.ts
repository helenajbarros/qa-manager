import { prisma } from "../config/db";

/**
 * Integrações com ferramentas externas — cada projeto configura suas
 * próprias credenciais (tela "Integrações"), guardadas em Integration.config.
 * Toda chamada aqui é best-effort: se a integração não estiver configurada
 * ou a chamada falhar, retorna null/silencia — nunca derruba o fluxo
 * principal (criar bug, terminar execução etc.).
 */

interface BugPayload {
  title: string;
  description: string;
  severity: string;
  priority: string;
}

async function getIntegration(projectId: string, provider: string) {
  return prisma.integration.findFirst({ where: { projectId, provider } });
}

export async function notifySlack(projectId: string, message: string): Promise<void> {
  const integration = await getIntegration(projectId, "slack");
  const webhookUrl = (integration?.config as any)?.webhookUrl;
  if (!webhookUrl) return;

  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: message }),
    });
  } catch {
    // notificação é best-effort
  }
}

export async function createGithubIssue(projectId: string, bug: BugPayload): Promise<string | null> {
  const integration = await getIntegration(projectId, "github");
  const config = integration?.config as any;
  if (!config?.token || !config?.owner || !config?.repo) return null;

  try {
    const response = await fetch(`https://api.github.com/repos/${config.owner}/${config.repo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: bug.title,
        body: `${bug.description}\n\n**Severidade:** ${bug.severity} · **Prioridade:** ${bug.priority}\n\n_Criado automaticamente pelo QA Autopilot_`,
        labels: ["qa-autopilot"],
      }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.html_url || null;
  } catch {
    return null;
  }
}

export async function createJiraIssue(projectId: string, bug: BugPayload): Promise<string | null> {
  const integration = await getIntegration(projectId, "jira");
  const config = integration?.config as any;
  if (!config?.baseUrl || !config?.email || !config?.apiToken || !config?.projectKey) return null;

  try {
    const auth = Buffer.from(`${config.email}:${config.apiToken}`).toString("base64");
    const response = await fetch(`${config.baseUrl.replace(/\/$/, "")}/rest/api/3/issue`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          project: { key: config.projectKey },
          summary: bug.title,
          description: {
            type: "doc",
            version: 1,
            content: [
              {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: `${bug.description} (Severidade: ${bug.severity}, Prioridade: ${bug.priority})`,
                  },
                ],
              },
            ],
          },
          issuetype: { name: "Bug" },
        },
      }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.key ? `${config.baseUrl.replace(/\/$/, "")}/browse/${data.key}` : null;
  } catch {
    return null;
  }
}

/**
 * Chamado sempre que um bug é criado (automaticamente pelo Executor,
 * Visual, Investigador, Exploratório, ou manualmente) — sincroniza com
 * GitHub/Jira se configurados, e notifica no Slack.
 */
export async function syncBugToIntegrations(
  projectId: string,
  bugId: string,
  bug: BugPayload
): Promise<void> {
  const [githubUrl, jiraUrl] = await Promise.all([
    createGithubIssue(projectId, bug),
    createJiraIssue(projectId, bug),
  ]);

  const externalIssueUrl = githubUrl || jiraUrl || undefined;
  if (externalIssueUrl) {
    await prisma.bug.update({ where: { id: bugId }, data: { externalIssueUrl } }).catch(() => {});
  }

  await notifySlack(
    projectId,
    `🐛 Novo bug [${bug.severity}] *${bug.title}*${externalIssueUrl ? `\n${externalIssueUrl}` : ""}`
  );
}

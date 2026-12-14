import { useEffect, useState } from "react";
import { api } from "../api/client";
import { Link } from "react-router-dom";
import ProjectSelect, { useProject } from "../components/ProjectSelect";
import QaManagerCard from "../components/QaManagerCard";
import OwnItemsCard from "../components/OwnItemsCard";
import PthiSendCard from "../components/PthiSendCard";
import Dashboard from "./Dashboard";
import Integrations from "./Integrations";
import UsersCard from "../components/UsersCard";
import AIKeyCard from "../components/AIKeyCard";
import EfficacyCard from "../components/EfficacyCard";
import SystemMapCard from "../components/SystemMapCard";

type Tab = "qm" | "pthi" | "dados" | "usuarios" | "chave" | "efic" | "mapa" | "dash" | "integr";
const TABS: { key: Tab; label: string; scope: "projeto" | "geral" }[] = [
  { key: "qm", label: "Enviar ao QA Manager", scope: "projeto" },
  { key: "pthi", label: "Enviar casos ao PTHI", scope: "projeto" },
  { key: "dados", label: "Dados criados pelo robô", scope: "projeto" },
  { key: "efic", label: "Eficácia (robô × IA)", scope: "projeto" },
  { key: "mapa", label: "Entendimento do sistema", scope: "projeto" },
  { key: "usuarios", label: "Usuários", scope: "geral" },
  { key: "chave", label: "Chave da IA", scope: "geral" },
  { key: "dash", label: "Dashboard", scope: "geral" },
  { key: "integr", label: "Integrações", scope: "geral" },
];

/** Recursos de uso menos frequente, fora da tela principal. */
export default function Advanced() {
  const { projects, projectId, setProjectId } = useProject();
  const [tab, setTabState] = useState<Tab>(() => {
    const saved = localStorage.getItem("advancedTab") as Tab | null;
    return saved && TABS.some((t) => t.key === saved) ? saved : "qm";
  });
  const setTab = (t: Tab) => { localStorage.setItem("advancedTab", t); setTabState(t); };
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminKnown, setAdminKnown] = useState(false);
  useEffect(() => { api.get("/settings/ai").then((r) => setIsAdmin(!!r.data.isAdmin)).catch(() => setIsAdmin(false)).finally(() => setAdminKnown(true)); }, []);
  const tag = localStorage.getItem("autoTag") || "QA-AUTO";
  useEffect(() => { if (adminKnown && !isAdmin && (tab === "usuarios" || tab === "chave")) setTab("qm"); }, [adminKnown, isAdmin, tab]);

  return (
    <div className="max-w-5xl">
      <h1 className="text-2xl font-semibold mb-1">Avançado</h1>
      <p className="text-sm text-slate-400 mb-5">Recursos de uso menos frequente. A rotina do dia a dia fica no <Link to="/" className="underline text-indigo-300">Autopilot</Link>.</p>
      {(["projeto", "geral"] as const).map((scope) => (
        <div key={scope} className="mb-4">
          <div className="flex flex-wrap items-center gap-3 mb-2">
            {scope === "projeto" ? (
              <>
                <span className="text-xs uppercase tracking-wide text-slate-500">Deste projeto</span>
                <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} />
              </>
            ) : (
              <span className="text-xs uppercase tracking-wide text-slate-500">Geral (vale para todos os projetos)</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {TABS.filter((t) => t.scope === scope && (isAdmin || (t.key !== "usuarios" && t.key !== "chave"))).map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`text-sm px-3 py-1.5 rounded-lg ${tab === t.key ? "bg-indigo-500/20 text-indigo-200" : "text-slate-400 hover:bg-slate-800"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      ))}

      {tab === "qm" && projectId && <QaManagerCard projectId={projectId} tag={tag} />}
      {tab === "dados" && projectId && <OwnItemsCard projectId={projectId} />}
      {tab === "pthi" && projectId && <PthiSendCard projectId={projectId} projectName={projects.find((p) => p.id === projectId)?.name || ""} tag={tag} />}
      {tab === "usuarios" && isAdmin && <UsersCard />}
      {tab === "chave" && <AIKeyCard />}
      {tab === "efic" && projectId && <EfficacyCard projectId={projectId} />}
      {tab === "mapa" && projectId && <SystemMapCard projectId={projectId} />}
      {tab === "dash" && <Dashboard />}
      {tab === "integr" && <Integrations />}
    </div>
  );
}

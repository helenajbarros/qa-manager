import { useEffect, useState } from "react";
import { api } from "../api/client";

export interface ProjectLite {
  id: string;
  name: string;
  baseUrl?: string | null;
}

/** Projeto escolhido fica lembrado entre telas (localStorage): escolhe uma vez, vale em todas. */
export function useProject() {
  const [projects, setProjects] = useState<ProjectLite[]>([]);
  const [projectId, setProjectIdState] = useState<string>(() => localStorage.getItem("projectId") || "");
  const [loaded, setLoaded] = useState(false);

  async function reload(selectId?: string) {
    try {
      const res = await api.get("/projects");
      const list: ProjectLite[] = res.data;
      setProjects(list);
      // Veio do QA Manager ("Abrir o Autopilot" dentro de um projeto): abre neste mesmo projeto
      let fromQm = "";
      if (!selectId) {
        const raw = sessionStorage.getItem("qmCtx");
        if (raw) {
          sessionStorage.removeItem("qmCtx");
          try {
            const ctx = JSON.parse(raw);
            const m = await api.get("/autopilot/qa-manager/match", { params: { qmId: ctx.id || undefined, name: ctx.name || "" } });
            const pid = m.data?.projectId;
            if (pid && list.some((p) => p.id === pid)) {
              fromQm = pid;
              // trava a lista neste projeto (nesta aba); "Ver todos os projetos" no aviso desfaz
              sessionStorage.setItem("qmLock", pid);
              sessionStorage.setItem("qmLockName", list.find((p) => p.id === pid)?.name || ctx.name || "");
              setProjects(list.filter((p) => p.id === pid));
              window.dispatchEvent(new Event("qm-notice"));
            }
            else {
              sessionStorage.setItem("qmNotice", `O projeto "${ctx.name || "?"}" do QA Manager ainda não está ligado a um projeto do Autopilot. Mantive o que estava aberto. Para ligar, escolha o projeto de destino em Avançado → Enviar ao QA Manager.`);
              window.dispatchEvent(new Event("qm-notice"));
            }
          } catch { /* sem resposta: mantém o projeto atual */ }
        }
      }
      setProjectIdState((cur) => {
        const wanted = selectId || fromQm || cur;
        const next = list.some((p) => p.id === wanted) ? wanted : list[0]?.id || "";
        if (next) localStorage.setItem("projectId", next);
        return next;
      });
    } catch {
      /* a tela mostra o estado vazio */
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function setProjectId(id: string) {
    localStorage.setItem("projectId", id);
    setProjectIdState(id);
  }

  return { projects, projectId, setProjectId, project: projects.find((p) => p.id === projectId), loaded, reload };
}

export default function ProjectSelect({
  projects,
  value,
  onChange,
}: {
  projects: ProjectLite[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
    >
      {projects.length === 0 && <option value="">Nenhum projeto</option>}
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

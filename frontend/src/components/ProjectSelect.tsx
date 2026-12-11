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
      setProjectIdState((cur) => {
        const wanted = selectId || cur;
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

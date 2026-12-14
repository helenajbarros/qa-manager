import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import ErrorBoundary from "./ErrorBoundary";

const groups = [
  {
    title: "Testar",
    links: [
      { to: "/", label: "Autopilot", end: true },
      { to: "/test-cases", label: "Casos de teste" },
      { to: "/bugs", label: "Bugs" },
      { to: "/history", label: "Histórico" },
    ],
  },
  {
    title: "Preparar",
    links: [
      { to: "/projects", label: "Projetos" },
      { to: "/test-data", label: "Massa de dados" },
      { to: "/teach", label: "Ensinar o robô" },
      { to: "/api", label: "API" },
    ],
  },
  {
    title: "Mais",
    links: [
      { to: "/cicd", label: "CI/CD" },
      { to: "/advanced", label: "Avançado" },
    ],
  },
];

export default function Layout() {
  const navigate = useNavigate();

  function logout() {
    localStorage.removeItem("token");
    navigate("/login");
  }

  const [notice, setNotice] = useState<string>(() => sessionStorage.getItem("qmNotice") || "");
  const [lockName, setLockName] = useState<string>(() => (sessionStorage.getItem("qmLock") ? sessionStorage.getItem("qmLockName") || "" : ""));
  useEffect(() => {
    const on = () => {
      setNotice(sessionStorage.getItem("qmNotice") || "");
      setLockName(sessionStorage.getItem("qmLock") ? sessionStorage.getItem("qmLockName") || "" : "");
    };
    window.addEventListener("qm-notice", on);
    return () => window.removeEventListener("qm-notice", on);
  }, []);
  const closeNotice = () => { sessionStorage.removeItem("qmNotice"); setNotice(""); };
  const showAll = () => { sessionStorage.removeItem("qmLock"); sessionStorage.removeItem("qmLockName"); window.location.reload(); };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      <aside className="w-60 border-r border-slate-800 p-5 flex flex-col">
        <div className="mb-6">
          <div className="text-lg font-semibold tracking-tight">QA <span className="text-indigo-400">Autopilot</span></div>
          <div className="text-xs text-slate-500">Plataforma de testes</div>
        </div>
        <nav className="flex flex-col gap-5 flex-1">
          {groups.map((g) => (
            <div key={g.title}>
              <div className="px-3 mb-1 text-[11px] uppercase tracking-wider text-slate-600">{g.title}</div>
              <div className="flex flex-col gap-0.5">
                {g.links.map((l) => (
                  <NavLink
                    key={l.to}
                    to={l.to}
                    end={(l as { end?: boolean }).end}
                    className={({ isActive }) =>
                      `px-3 py-1.5 rounded-lg text-sm transition-colors ${
                        isActive ? "bg-indigo-500/15 text-indigo-300" : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                      }`
                    }
                  >
                    {l.label}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <button
          onClick={logout}
          className="text-sm text-slate-500 hover:text-red-400 text-left px-3 py-2"
        >
          Sair
        </button>
      </aside>
      <main className="flex-1 p-8 overflow-y-auto">
        {lockName && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 text-xs text-indigo-200">
            <span>Aberto pelo QA Manager: mostrando só o projeto <b>{lockName}</b>.</span>
            <button onClick={showAll} className="underline hover:text-white">Ver todos os projetos</button>
          </div>
        )}
        {notice && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
            <span>{notice}</span>
            <button onClick={closeNotice} className="text-amber-300 hover:text-amber-100" aria-label="Fechar aviso">✕</button>
          </div>
        )}
        <ErrorBoundary><Outlet /></ErrorBoundary>
      </main>
    </div>
  );
}

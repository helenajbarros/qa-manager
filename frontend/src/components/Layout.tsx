import { NavLink, Outlet, useNavigate } from "react-router-dom";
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
        <ErrorBoundary><Outlet /></ErrorBoundary>
      </main>
    </div>
  );
}

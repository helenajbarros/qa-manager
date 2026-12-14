import { Routes, Route, Navigate } from "react-router-dom";
import Login from "./pages/Login";
import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import Projects from "./pages/Projects";
import TestCases from "./pages/TestCases";
import Bugs from "./pages/Bugs";
import Integrations from "./pages/Integrations";
import History from "./pages/History";
import RecorderWindow from "./pages/RecorderWindow";
import Autopilot from "./pages/Autopilot";
import TestData from "./pages/TestData";
import ApiTests from "./pages/ApiTests";
import Advanced from "./pages/Advanced";
import CiCd from "./pages/CiCd";
import Ensinar from "./pages/Ensinar";

// O QA Manager abre o Autopilot com ?qm_project=ID&qm_name=NOME. Guardamos e limpamos a URL já aqui,
// porque o login pode redirecionar e perder o endereço. O projeto é escolhido em useProject, depois do login.
(function captureQmContext() {
  try {
    const p = new URLSearchParams(window.location.search);
    const id = p.get("qm_project"), name = p.get("qm_name");
    if (id || name) {
      sessionStorage.setItem("qmCtx", JSON.stringify({ id: id ? Number(id) : null, name: (name || "").slice(0, 120) }));
      p.delete("qm_project"); p.delete("qm_name");
      const qs = p.toString();
      window.history.replaceState({}, "", window.location.pathname + (qs ? "?" + qs : "") + window.location.hash);
    }
  } catch { /* sem sessionStorage: segue sem escolher */ }
})();

function isAuthenticated() {
  return !!localStorage.getItem("token");
}

function PrivateRoute({ children }: { children: JSX.Element }) {
  return isAuthenticated() ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/recorder/:sessionId"
        element={
          <PrivateRoute>
            <RecorderWindow />
          </PrivateRoute>
        }
      />
      <Route
        path="/"
        element={
          <PrivateRoute>
            <Layout />
          </PrivateRoute>
        }
      >
        <Route index element={<Autopilot />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="advanced" element={<Advanced />} />
        <Route path="cicd" element={<CiCd />} />
        <Route path="teach" element={<Ensinar />} />
        <Route path="api" element={<ApiTests />} />
        <Route path="test-data" element={<TestData />} />
        <Route path="projects" element={<Projects />} />
        <Route path="test-cases" element={<TestCases />} />
        <Route path="bugs" element={<Bugs />} />
        <Route path="integrations" element={<Integrations />} />
        <Route path="history" element={<History />} />
      </Route>
    </Routes>
  );
}

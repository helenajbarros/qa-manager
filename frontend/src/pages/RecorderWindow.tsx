import { useParams } from "react-router-dom";
import RemoteScreen from "../components/RemoteScreen";
import { liveWsUrl } from "../api/client";

// Janela separada da gravação (tela cheia). Usa o mesmo login do app
// (localStorage é compartilhado entre janelas do mesmo site).
export default function RecorderWindow() {
  const { sessionId } = useParams();
  if (!sessionId) return <div className="p-6 text-red-400 text-sm">Sessão inválida.</div>;
  return (
    <div className="min-h-screen bg-slate-950 p-3">
      <RemoteScreen wsUrl={liveWsUrl(sessionId)} />
    </div>
  );
}

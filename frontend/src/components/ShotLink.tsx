import { useState } from "react";

const API_URL = (import.meta as any).env?.VITE_API_URL || "http://localhost:3333";

/** Abre o print dentro do próprio app; se não carregar, mostra o endereço e o motivo provável em vez de uma aba em branco. */
export default function ShotLink({ url, label = "ver print", className = "text-indigo-400 underline" }: { url: string; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const full = /^https?:\/\//i.test(url) ? url : `${API_URL}${url.startsWith("/") ? "" : "/"}${url}`;
  return (
    <>
      <button type="button" className={className} onClick={() => { setFailed(false); setOpen(true); }}>{label}</button>
      {open && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-start justify-center p-4 overflow-auto" onClick={() => setOpen(false)}>
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-3 max-w-5xl w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-2 text-xs">
              <a className="text-indigo-400 underline" href={full} target="_blank" rel="noreferrer">abrir em outra aba</a>
              <button className="text-slate-300 hover:text-white" onClick={() => setOpen(false)}>fechar ✕</button>
            </div>
            {failed ? (
              <div className="text-sm text-amber-300 p-4">
                Não consegui carregar este print. Causas comuns: o arquivo foi apagado (a rodada é antiga ou o volume do Docker foi recriado) ou o backend está fora do ar.
                <div className="mt-2 text-xs text-slate-400 break-all">Endereço: {full}</div>
                <div className="mt-1 text-xs text-slate-400">Rode de novo para gerar prints novos.</div>
              </div>
            ) : (
              <img src={full} alt="print da tela" className="max-w-full rounded" onError={() => setFailed(true)} />
            )}
          </div>
        </div>
      )}
    </>
  );
}

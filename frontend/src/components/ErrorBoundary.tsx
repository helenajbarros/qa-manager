import { Component, ReactNode } from "react";

/** Se uma tela quebrar, mostra o aviso em vez de deixar a página inteira em branco. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error("[tela quebrou]", error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="max-w-2xl mx-auto mt-16 p-6 rounded-2xl border border-red-800/60 bg-red-950/30 text-red-100">
        <h2 className="text-lg font-semibold mb-2">Esta tela encontrou um erro</h2>
        <p className="text-sm text-red-200 mb-3">O resto do sistema continua funcionando. Recarregue a página; se repetir, mande esta mensagem para quem mantém o QA Autopilot:</p>
        <pre className="text-xs bg-black/40 rounded-lg p-3 overflow-auto mb-4 whitespace-pre-wrap">{String(this.state.error.message || this.state.error)}</pre>
        <div className="flex gap-2">
          <button className="bg-indigo-500 hover:bg-indigo-400 text-white px-4 py-2 rounded-lg text-sm" onClick={() => window.location.reload()}>Recarregar</button>
          <button className="border border-slate-600 px-4 py-2 rounded-lg text-sm" onClick={() => { this.setState({ error: null }); window.location.assign("/"); }}>Ir para o início</button>
        </div>
      </div>
    );
  }
}

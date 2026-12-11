import { pageWindow } from "../utils/pagination";
import { useState, useEffect, useCallback, useRef, ChangeEvent } from "react";
import { usersApi, projectsApi, authApi, helpApi } from "../services/resources.js";
import { useProject } from "../context/ProjectContext.js";
import { useAuth } from "../context/AuthContext.js";
import { Loading, ErrorMsg, Empty, Modal, ConfirmModal, Field, Select } from "../components/UI.js";
import type { User, Project, UserRole } from "../types/index.js";

interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  onChange: (p: number) => void;
}

interface UserFormData {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  active: number;
  default_project_id: string;
}

interface UserFormProps {
  initial?: Partial<User & { default_project_id?: number | string }>;
  projects: Project[];
  onSave: (form: UserFormData) => void;
  onCancel: () => void;
  saving: boolean;
  isAdmin: boolean;
  isEdit: boolean;
}

interface ProjectModalState {
  user: User;
  selectedIds: number[];
}

type ModalState =
  | { mode: "create"; item?: null }
  | { mode: "edit"; item: User };

const PAGE_SIZE_USERS = 10;

function UsersPagination({ page, totalPages, total, onChange }: PaginationProps) {
  if (totalPages <= 1) return null;
  return (
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",
      padding:"12px 0 0",fontSize:12,color:"var(--text-muted)"}}>
      <span>{total} usuário(s) — Página {page} de {totalPages}</span>
      <div style={{display:"flex",gap:4}}>
        <button onClick={()=>onChange(Math.max(1,page-1))} disabled={page===1}
          style={{padding:"3px 10px",borderRadius:6,border:"1px solid var(--border)",
            background:"none",cursor:page===1?"not-allowed":"pointer",
            color:page===1?"var(--text-muted)":"var(--text)",fontSize:12}}>← Anterior</button>
        {pageWindow(page,totalPages).map((p,idx)=>p==="…"?<span key={"e"+idx} style={{padding:"0 4px",alignSelf:"center"}}>…</span>:(
          <button key={p} onClick={()=>onChange(p)}
            style={{padding:"3px 8px",borderRadius:6,border:"1px solid var(--border)",
              background:p===page?"var(--accent)":"none",
              color:p===page?"white":"var(--text)",cursor:"pointer",fontSize:12,minWidth:28}}>
            {p}
          </button>
        ))}
        <button onClick={()=>onChange(Math.min(totalPages,page+1))} disabled={page===totalPages}
          style={{padding:"3px 10px",borderRadius:6,border:"1px solid var(--border)",
            background:"none",cursor:page===totalPages?"not-allowed":"pointer",
            color:page===totalPages?"var(--text-muted)":"var(--text)",fontSize:12}}>Próxima →</button>
      </div>
    </div>
  );
}

function getBase() {
  return import.meta.env.VITE_API_URL ? `${import.meta.env.VITE_API_URL}/api` : "/api";
}
function getToken() { return localStorage.getItem("qa_token"); }

async function fetchUserProjects(userId: number) {
  try {
    const res = await fetch(`${getBase()}/users/projects/${userId}`, {
      headers: { Authorization: `Bearer ${getToken()}` }
    });
    if (!res.ok) return [];
    const json = await res.json();
    const ids = json.data ?? json ?? [];
    return ids.map(Number);
  } catch { return []; }
}

async function saveUserProjects(userId: number, projectIds: number[]) {
  await fetch(`${getBase()}/users/projects/${userId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ project_ids: projectIds }),
  });
}

const ROLE_LABELS = { admin:"Admin", manager:"Gerente", editor:"Colaborador / Tester", viewer:"Visualizador" };
const ROLE_COLORS = { admin:"var(--danger)", manager:"#7C3AED", editor:"var(--accent)", viewer:"var(--text-muted)" };

const ROLE_OPTS_ADMIN = [
  { value:"admin",   label:"Admin — acesso total" },
  { value:"manager", label:"Gerente — tudo exceto backup" },
  { value:"editor",  label:"Colaborador / Tester — pode criar e editar" },
  { value:"viewer",  label:"Visualizador — somente leitura" },
];
const ROLE_OPTS_MANAGER = [
  { value:"manager", label:"Gerente — tudo exceto backup" },
  { value:"editor",  label:"Colaborador / Tester — pode criar e editar" },
  { value:"viewer",  label:"Visualizador — somente leitura" },
];

const NO_PROJECT_ROLES = ["admin"];

function UserForm({ initial={}, onSave, onCancel, saving, isEdit, currentUserIsAdmin, projects=[] }) {
  const roleOpts = currentUserIsAdmin ? ROLE_OPTS_ADMIN : ROLE_OPTS_MANAGER;
  const allowedValues = roleOpts.map(o => o.value);
  const roleWasDowngraded = !currentUserIsAdmin && !allowedValues.includes(initial.role);
  const safeRole = allowedValues.includes(initial.role) ? initial.role : (allowedValues[0] || "editor");
  const [form, setForm] = useState({
    name:               initial.name               || "",
    email:              initial.email              || "",
    password:           "",
    role:               safeRole,
    active:             initial.active !== undefined ? initial.active : 1,
    default_project_id: initial.default_project_id || "",
  });
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <Field label="Nome completo *">
        <input data-testid="input-usuario-nome" value={form.name} onChange={set("name")} placeholder="Ex: João Silva" autoFocus />
      </Field>
      <Field label="E-mail *">
        <input data-testid="input-usuario-email" type="email" value={form.email} onChange={set("email")} placeholder="joao@empresa.com" />
      </Field>
      <Field label={isEdit ? "Nova senha (deixe em branco para não alterar)" : "Senha *"}>
        <input type="password" value={form.password} onChange={set("password")}
          placeholder={isEdit ? "••••••••" : "Mínimo 6 caracteres"} />
      </Field>
      <div className="form-row">
        <Field label="Perfil de acesso">
          {roleWasDowngraded && (
            <div style={{ fontSize:12, color:"var(--danger)", background:"#FEE2E2",
              borderRadius:6, padding:"6px 10px", marginBottom:8 }}>
              ⚠ Este usuário tem perfil Admin — você não pode editar o perfil dele.
            </div>
          )}
          <Select data-testid="select-usuario-perfil" value={form.role} onChange={v => setForm(f => ({ ...f, role: v }))} options={roleOpts} />
        </Field>
        {isEdit && (
          <Field label="Status">
            <Select value={String(form.active)}
              onChange={v => setForm(f => ({ ...f, active: Number(v) }))}
              options={[{ value:"1", label:"Ativo" }, { value:"0", label:"Inativo" }]} />
          </Field>
        )}
      </div>
      <Field label="Projeto padrão ao logar">
        <Select value={String(form.default_project_id||"")}
          onChange={v => setForm(f => ({ ...f, default_project_id: v||null }))}
          options={projects.map(p => ({ value: String(p.id), label: p.name }))}
          placeholder="Primeiro projeto da lista" />
      </Field>

      <div style={{ background:"var(--bg)", borderRadius:6, padding:"10px 12px",
        fontSize:12, color:"var(--text-muted)", marginBottom:4 }}>
        <strong>Permissões:</strong><br />
        🔴 <strong>Admin</strong> — acesso total incluindo backup e banco<br />
        🟣 <strong>Gerente</strong> — tudo exceto backup, vinculável a projetos<br />
        🔵 <strong>Colaborador / Tester</strong> — cria e edita nos projetos atribuídos<br />
        ⚫ <strong>Visualizador</strong> — somente leitura nos projetos atribuídos
      </div>
      <div className="modal-footer">
        <button className="btn" onClick={onCancel}>Cancelar</button>
        <button className="btn btn-primary" onClick={() => onSave(form)}
          disabled={saving || !form.name.trim() || !form.email.trim() ||
            (!isEdit && !form.password.trim())}>
          {saving ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </>
  );
}

function ProjectAccessModal({ user, projects, onClose }) {
  const [selected, setSelected] = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [saving,   setSaving]   = useState(false);

  useEffect(() => {
    setLoading(true);
    fetchUserProjects(user.id).then(ids => {
      setSelected(ids.map(Number));
      setLoading(false);
    });
  }, [user.id]);

  function toggle(pid) {
    const numPid = Number(pid);
    setSelected(s => s.includes(numPid) ? s.filter(x => x !== numPid) : [...s, numPid]);
  }

  async function handleSave() {
    setSaving(true);
    try { await saveUserProjects(user.id, selected); onClose(); }
    finally { setSaving(false); }
  }

  return (
    <Modal title={`Projetos — ${user.name}`} onClose={onClose}>
      {loading ? <Loading /> : (
        <>
          <div style={{ fontSize:13, color:"var(--text-muted)", marginBottom:16, padding:"8px 12px",
            background:"var(--accent-bg)", borderRadius:6 }}>
            Selecione quais projetos <strong>{user.name}</strong> pode acessar.
          </div>

          <div style={{ display:"flex", flexDirection:"column", gap:8, marginBottom:16 }}>
            {projects.map(p => (
              <label key={p.id} style={{
                display:"flex", alignItems:"center", gap:12, padding:"10px 14px",
                background: selected.includes(p.id) ? "var(--accent-bg)" : "var(--surface)",
                border: `1px solid ${selected.includes(p.id) ? "var(--accent)" : "var(--border)"}`,
                borderRadius:8, cursor:"pointer"
              }}>
                <input type="checkbox" checked={selected.map(Number).includes(Number(p.id))}
                  onChange={() => toggle(p.id)}
                  style={{ width:16, height:16, cursor:"pointer" }} />
                {p.logo_url && (
                  <img src={p.logo_url} alt="" style={{ width:28, height:28, borderRadius:6, objectFit:"cover" }} />
                )}
                <div>
                  <div style={{ fontWeight:600, fontSize:13 }}>{p.name}</div>
                  {p.description && <div style={{ fontSize:11, color:"var(--text-muted)" }}>{p.description}</div>}
                </div>
                {selected.includes(p.id) && (
                  <span style={{ marginLeft:"auto", fontSize:11, color:"var(--accent)", fontWeight:600 }}>✓ Permitido</span>
                )}
              </label>
            ))}
          </div>

          {projects.length === 0 && (
            <div style={{ textAlign:"center", color:"var(--text-muted)", padding:24 }}>
              Nenhum projeto cadastrado.
            </div>
          )}

          {selected.length === 0 && (
            <div style={{padding:"8px 12px",background:"#FEE2E2",borderRadius:6,
              fontSize:12,color:"#991B1B",marginBottom:8}}>
              ⚠️ Selecione pelo menos 1 projeto para vincular o usuário.
            </div>
          )}
          <div className="modal-footer">
            <button className="btn" onClick={onClose}>Cancelar</button>
            <button className="btn btn-primary" onClick={handleSave} disabled={saving||selected.length===0}>
              {saving ? "Salvando…" : `Salvar (${selected.length} projeto${selected.length !== 1 ? "s" : ""})`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** Só para o admin: mostra se o envio de e-mail está ligado e deixa mandar um e-mail de teste para si. */
function HelpAiBar() {
  const [st, setSt] = useState<{ on: boolean; ai: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    helpApi.getSettings().then((r: any) => { const d = r?.data ?? r; setSt({ on: !!d.project_data_to_ai, ai: !!d.ai }); }).catch(() => setSt(null));
  }, []);
  if (!st) return null;
  async function toggle(v: boolean) {
    setBusy(true);
    try { const r: any = await helpApi.setSettings(v); const d = r?.data ?? r; setSt({ on: !!d.project_data_to_ai, ai: !!d.ai }); } finally { setBusy(false); }
  }
  return (
    <div className="card" style={{ padding: "10px 14px", marginBottom: 12, fontSize: 13 }}>
      <strong>Chat de ajuda</strong>{" "}
      <span style={{ color: "var(--text-muted)" }}>{st.ai ? "IA ligada" : "modo básico (sem IA)"}</span>
      <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 8, cursor: st.ai ? "pointer" : "not-allowed", opacity: st.ai ? 1 : 0.6 }}>
        <input type="checkbox" checked={st.on} disabled={busy || !st.ai} onChange={e => toggle(e.target.checked)} />
        <span>
          Permitir que a IA receba a <strong>estrutura do projeto</strong> (nomes de módulos, títulos dos casos e o que o robô aprendeu) para responder dúvidas sobre ele.
          <span style={{ display: "block", color: "var(--text-muted)", fontSize: 12 }}>
            Desligado por padrão. Títulos e descrições de bugs, comentários e dados de pessoas nunca são enviados. Sem isso, o chat responde sobre o projeto só com busca local, sem enviar nada para fora.
          </span>
        </span>
      </label>
    </div>
  );
}

function MailStatusBar() {
  const [st, setSt] = useState<{ enabled: boolean; resetEnabled: boolean; from: string | null } | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { authApi.mailStatus().then(setSt).catch(() => setSt(null)); }, []);
  if (!st) return null;
  async function test() {
    setBusy(true); setMsg("");
    try { const r = await authApi.mailTest(); setMsg(`E-mail de teste enviado para ${r.sentTo}.`); }
    catch (e) { setMsg((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: 13, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
      <strong>E-mail</strong>
      {st.enabled
        ? <span style={{ color: "var(--success, #047857)" }}>ligado (remetente: {st.from})</span>
        : <span style={{ color: "var(--text-muted)" }}>desligado: notificações e "Esqueci minha senha" por e-mail não funcionam (veja EMAIL.md)</span>}
      {st.enabled && !st.resetEnabled && <span style={{ color: "var(--danger)" }}>falta APP_PUBLIC_URL: sem ela o "Esqueci minha senha" não funciona</span>}
      {st.enabled && <button className="btn btn-sm" onClick={test} disabled={busy}>{busy ? "Enviando…" : "Enviar e-mail de teste para mim"}</button>}
      {msg && <span style={{ color: "var(--text-muted)" }}>{msg}</span>}
    </div>
  );
}

export default function Users() {
  const { user: me, isAdmin } = useAuth();
  const { projects: contextProjects, currentProject, loading: projectsLoading } = useProject();
  const pid = currentProject?.id;
  const projects = contextProjects || [];

  const [users,   setUsers]   = useState<any[]>([]);
  const [l1,      setL1]      = useState(true);
  const [e1,      setE1]      = useState<string|null>(null);
  const pidRef = useRef<number|null>(null);

  // Atualiza ref sempre que pid muda
  useEffect(() => {
    pidRef.current = pid || Number(localStorage.getItem('qa_project_id')) || null;
  }, [pid]);

  const refetch = useCallback(async () => {
    setL1(true);
    try {
      const activePid = pidRef.current || Number(localStorage.getItem('qa_project_id')) || null;
      const res = await (activePid ? usersApi.list({ project_id: activePid }) : usersApi.list()) as any;
      setUsers(res?.data ?? res ?? []);
      setE1(null);
    } catch(e: any) {
      setE1(e.message);
    } finally {
      setL1(false);
    }
  }, []);

  useEffect(() => {
    const activePid = pid || Number(localStorage.getItem('qa_project_id')) || null;
    pidRef.current = activePid;
    setL1(true);
    (activePid ? usersApi.list({ project_id: activePid }) : usersApi.list()).then((res: any) => {
      setUsers(res?.data ?? res ?? []);
      setE1(null);
    }).catch((e: any) => setE1(e.message))
    .finally(() => setL1(false));
  }, [pid]);

  const [modal,           setModal]           = useState<ModalState | null>(null);
  const [search,          setSearch]          = useState("");
  const [page,            setPage]            = useState(1);
  const [confirm,         setConfirm]         = useState<User | null>(null);
  const [projectModal,    setProjectModal]    = useState<ProjectModalState | null>(null);
  const [userProjects,    setUserProjects]    = useState<Record<number,number[]>>({});
  const [projectsVersion, setProjectsVersion] = useState(0);

  useEffect(() => {
    const users2 = users || [];
    if (!users2.length) return;
    Promise.allSettled(users2.map((u: any) =>
      fetchUserProjects(u.id).then(ids => ({ id: u.id, ids: ids.map(Number) }))
    )).then(results => {
      const map: Record<number,number[]> = {};
      results.forEach(r => {
        if (r.status === 'fulfilled') map[r.value.id] = r.value.ids;
      });
      setUserProjects(map);
    });
  }, [users, projectsVersion]);

  const [saving, setSaving] = useState(false);
  const [err,    setErr]    = useState<string | null>(null);

  async function toggleAutopilot(u: any, enabled: boolean) {
    const before = users;
    setUsers((list: any[]) => list.map(x => x.id === u.id ? { ...x, can_autopilot: enabled, autopilot_access: enabled } : x));
    try { await usersApi.setAutopilotAccess(u.id, enabled); }
    catch (e) { setUsers(before); setErr((e as Error).message); }
  }

  if (projectsLoading || l1) return <Loading />;
  if (e1) return <ErrorMsg msg={e1} />;

  const filteredUsers = (users||[]).filter(u =>
    !search ||
    u.name.toLowerCase().includes(search.toLowerCase()) ||
    u.email.toLowerCase().includes(search.toLowerCase())
  );
  const totalUserPages = Math.ceil(filteredUsers.length / PAGE_SIZE_USERS);
  const pagedUsers     = filteredUsers.slice((page-1)*PAGE_SIZE_USERS, page*PAGE_SIZE_USERS);

  async function handleSave(form) {
    setSaving(true); setErr(null);
    try {
      const data = { ...form };
      if (modal.mode === "edit" && !data.password) delete data.password;
      if (!isAdmin && data.role === "admin") {
        setErr("Gerentes não podem criar usuários Admin.");
        setSaving(false); return;
      }
      if (!isAdmin && modal.mode === "edit") {
        const target = modal.item;
        if (target.role === "admin") {
          setErr("Gerentes não podem editar usuários Admin.");
          setSaving(false); return;
        }
        if (target.id !== me?.id && String(target.created_by_id) !== String(me?.id)) {
          setErr("Gerentes só podem editar usuários que criaram.");
          setSaving(false); return;
        }
      }
      if (modal.mode === "create") {
        const created = await usersApi.create(data) as any;
        const createdId = (created?.data ?? created)?.id;
        setModal(null);
        await refetch();
        if (createdId && !["admin","viewer"].includes(data.role)) {
          setTimeout(() => {
            const newUser = (users || []).find((u: any) => u.id === createdId)
              || { id: createdId, name: data.name, role: data.role };
            setProjectModal({ user: newUser, selectedIds: [] });
          }, 600);
        }
      } else {
        await usersApi.update(modal.item.id, data);
        setModal(null); refetch();
      }
    } catch(e) { setErr(e.message); }
    finally { setSaving(false); }
  }

  async function handleDelete(id) {
    try { await usersApi.delete(id); setConfirm(null); refetch(); }
    catch(e) { setErr(e.message); }
  }

  const needsProjectLink = u => !NO_PROJECT_ROLES.includes(u.role);

  return (
    <div className="page">
      {isAdmin && <MailStatusBar />}
      {isAdmin && <HelpAiBar />}
      <div className="page-header">
        <h1>Usuários & Permissões</h1>
        <button data-testid="btn-novo-usuario" className="btn btn-primary" onClick={() => setModal({ mode:"create" })}>
          + Novo usuário
        </button>
      </div>

      {err && <ErrorMsg msg={err} />}

      <div style={{display:"flex",gap:10,marginBottom:16}}>
        <input value={search} onChange={e=>{ setSearch(e.target.value); setPage(1); }}
          placeholder="🔍 Buscar por nome ou e-mail..."
          style={{padding:"6px 10px",borderRadius:6,border:"1px solid var(--border)",
            fontSize:13,flex:1,maxWidth:360}} />
        <span style={{fontSize:12,color:"var(--text-muted)",alignSelf:"center"}}>
          {filteredUsers.length} usuário(s)
        </span>
      </div>

      <div className="card">
        {!filteredUsers.length ? <Empty icon="👥" text="Nenhum usuário encontrado neste projeto." /> : (
          <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Status</th><th>Projetos</th>{isAdmin && <th title="Quem pode ver e usar o menu Autopilot">Autopilot</th>}<th>Criado em</th><th></th></tr>
              </thead>
              <tbody>
                {pagedUsers.map(u => (
                  <tr key={u.id}>
                    <td style={{ fontWeight:500 }}>
                      {u.name}
                      {u.id === me?.id && (
                        <span style={{ fontSize:10, marginLeft:6, color:"var(--accent)",
                          background:"var(--accent-bg)", padding:"1px 6px", borderRadius:10 }}>
                          você
                        </span>
                      )}
                    </td>
                    <td style={{ color:"var(--text-muted)" }}>{u.email}</td>
                    <td>
                      <span style={{ fontSize:12, fontWeight:500, color:ROLE_COLORS[u.role]||"var(--text-muted)" }}>
                        {ROLE_LABELS[u.role]||u.role}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${u.active ? "badge-passed" : "badge-closed"}`}>
                        {u.active ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    <td>
                      {!needsProjectLink(u) ? (
                        <span style={{ fontSize:11, color:"var(--text-muted)" }}>Todos</span>
                      ) : (() => {
                        const canManageProjects = isAdmin || String(u.created_by_id) === String(me?.id);
                        const isMe = u.id === me?.id;
                        const projectsLoaded = isMe ? true : u.id in userProjects;
                        const hasProjects = isMe
                          ? (projects?.length > 0)
                          : (userProjects[u.id]||[]).length > 0;
                        const projectCount = isMe
                          ? projects?.length || 0
                          : (userProjects[u.id]||[]).length;
                        if (!projectsLoaded) return <span style={{fontSize:11,color:"var(--text-muted)"}}>…</span>;
                        return canManageProjects ? (
                          <button className="btn btn-sm"
                            onClick={() => setProjectModal({ user: u, selectedIds: [] })}
                            style={{ fontSize:11,
                              background: hasProjects ? "#D1FAE5" : "#FEF3C7",
                              color: hasProjects ? "#065F46" : "#92400E",
                              border: `1px solid ${hasProjects ? "#6EE7B7" : "#FDE68A"}`
                            }}>
                            {hasProjects
                              ? `✅ ${projectCount} projeto(s)`
                              : "⚠️ Vincular projeto"}
                          </button>
                        ) : (
                          <span style={{ fontSize:11,
                            color: hasProjects ? "#065F46" : "#92400E",
                            background: hasProjects ? "#D1FAE5" : "#FEF3C7",
                            padding:"2px 8px", borderRadius:6,
                            border: `1px solid ${hasProjects ? "#6EE7B7" : "#FDE68A"}`
                          }}>
                            {hasProjects ? `✅ ${projectCount} projeto(s)` : "⚠️ Sem projeto"}
                          </span>
                        );
                      })()}
                    </td>
                    {isAdmin && (
                      <td>
                        {u.role === "admin" ? (
                          <span style={{ fontSize:11, color:"var(--text-muted)" }}>sempre</span>
                        ) : (
                          <label style={{ display:"inline-flex", alignItems:"center", gap:4, cursor:"pointer", fontSize:12 }}>
                            <input type="checkbox" checked={!!u.can_autopilot}
                              onChange={e => toggleAutopilot(u, e.target.checked)} />
                            {u.can_autopilot ? "liberado" : "—"}
                          </label>
                        )}
                      </td>
                    )}
                    <td style={{ color:"var(--text-muted)" }}>
                      {new Date(u.created_at).toLocaleDateString("pt-BR")}
                    </td>
                    <td>
                      <div className="actions">
                        {(isAdmin || u.id === me?.id || (!isAdmin && u.role !== "admin" && String(u.created_by_id) === String(me?.id))) && (
                          <button className="btn btn-sm"
                            onClick={() => setModal({ mode:"edit", item:u })}>✏ Editar</button>
                        )}
                        {u.id !== me?.id && (isAdmin || (!isAdmin && u.role !== "admin" && String(u.created_by_id) === String(me?.id))) && (
                          <button className="btn btn-sm btn-danger"
                            onClick={() => setConfirm(u)}>🗑</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            <UsersPagination page={page} totalPages={totalUserPages} total={filteredUsers.length} onChange={setPage} />
          </>
        )}
      </div>

      {modal && (
        <Modal title={modal.mode === "create" ? "Novo usuário" : "Editar usuário"}
          onClose={() => setModal(null)}>
          <UserForm initial={modal.item||{}} onSave={handleSave}
            onCancel={() => setModal(null)} saving={saving}
            isEdit={modal.mode === "edit"}
            currentUserIsAdmin={isAdmin}
            projects={projects||[]} />
        </Modal>
      )}

      {confirm && (
        <ConfirmModal message={`Excluir o usuário "${confirm.name}"?`}
          onConfirm={() => handleDelete(confirm.id)} onCancel={() => setConfirm(null)} />
      )}

      {projectModal && (
        <ProjectAccessModal
          user={projectModal.user}
          projects={projects || []}
          onClose={async () => {
            setProjectModal(null);
            setUserProjects({});
            await refetch();
            const us = (users || []) as any[];
            const results = await Promise.allSettled(
              us.map(u => fetchUserProjects(u.id).then(ids => ({ id: u.id, ids: ids.map(Number) })))
            );
            const map: Record<number,number[]> = {};
            results.forEach(r => { if (r.status==='fulfilled') map[r.value.id] = r.value.ids; });
            setUserProjects(map);
            setProjectsVersion(v => v+1);
          }}
        />
      )}
    </div>
  );
}

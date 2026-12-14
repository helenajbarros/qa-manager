import { api, getApiBase } from "./api.js";
import type {
  User, MentionUser, Project, Module,
  TestCase, TestCaseFilters,
  Cycle, CycleFilters, Execution,
  Bug, BugFilters,
  DashboardData, Notification, LoginResponse,
} from "../types/index.js";

function qs(p?: Record<string, unknown>): string {
  return p && Object.keys(p).length ? `?${new URLSearchParams(p as Record<string, string>)}` : "";
}

function getToken(): string | null {
  return localStorage.getItem("qa_token");
}

export const authApi = {
  login: (email: string, password: string) =>
    api.post<LoginResponse>("/users/login", { email, password }),
  me: () => api.get<User>("/users/me"),
  forgotPassword: (email: string) => api.post<{ message?: string }>("/users/forgot-password", { email }),
  resetPassword: (token: string, password: string) => api.post<{ message?: string }>("/users/reset-password", { token, password }),
  setNotifyEmail: (email: boolean) => api.put<{ notify_email: boolean }>("/users/me/notifications", { email }),
  mailStatus: () => api.get<{ enabled: boolean; resetEnabled: boolean; from: string | null }>("/users/mail-status"),
  mailTest: () => api.post<{ sentTo: string }>("/users/mail-test", {}),
};

export const usersApi = {
  list:     (p?: Record<string, unknown>) => api.get<User[]>(`/users${qs(p)}`),
  mentions: ()              => api.get<MentionUser[]>("/users/mentions"),
  create:   (d: Partial<User>) => api.post<User>("/users", d),
  update:   (id: number, d: Partial<User>) => api.put<User>(`/users/${id}`, d),
  delete:   (id: number)   => api.delete<void>(`/users/${id}`),
  setAutopilotAccess: (id: number, enabled: boolean) => api.put<User>(`/users/${id}/autopilot-access`, { enabled }),
};

export const autopilotApi = {
  config:    () => api.get<{ url: string }>("/autopilot/config"),
  setConfig: (url: string) => api.put<{ url: string }>("/autopilot/config", { url }),
};

export const projectsApi = {
  list:   ()                      => api.get<Project[]>("/projects"),
  get:    (id: number)            => api.get<Project>(`/projects/${id}`),
  create: (d: Partial<Project>)   => api.post<Project>("/projects", d),
  update: (id: number, d: Partial<Project>) => api.put<Project>(`/projects/${id}`, d),
  delete: (id: number)            => api.delete<void>(`/projects/${id}`),
  uploadLogo: (id: number, file: File) => {
    const fd = new FormData();
    fd.append("logo", file);
    const token = getToken();
    return fetch(`${getApiBase()}/projects/${id}/logo`, {
      method: "POST",
      body: fd,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).then(r => r.json()).then(j => (j.data ?? j) as Project);
  },
};

export const modulesApi = {
  list:   (p?: Record<string, unknown>) => api.get<Module[]>(`/modules${qs(p)}`),
  create: (d: Partial<Module>)          => api.post<Module>("/modules", d),
  update: (id: number, d: Partial<Module>) => api.put<Module>(`/modules/${id}`, d),
  delete: (id: number, moveTo?: number) => api.delete<void>(`/modules/${id}${moveTo ? `?move_to=${moveTo}` : ""}`),
};

export const testCasesApi = {
  bulkModule:  (items: { id: number; module_id: number }[]) => api.post<{ requested: number; moved: number }>("/test-cases/bulk-module", { items }),
  list:        (p?: TestCaseFilters)   => api.get<TestCase[]>(`/test-cases${qs(p as Record<string, unknown>)}`),
  get:         (id: number)            => api.get<TestCase>(`/test-cases/${id}`),
  create:      (d: Partial<TestCase>)  => api.post<TestCase>("/test-cases", d),
  update:      (id: number, d: Partial<TestCase>) => api.put<TestCase>(`/test-cases/${id}`, d),
  delete:      (id: number)            => api.delete<void>(`/test-cases/${id}`),
  getActivity: (id: number)            => api.get<unknown[]>(`/test-cases/${id}/activity`),
  parseExcel: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    const token = getToken();
    return fetch(`${getApiBase()}/test-cases/excel/parse`, {
      method: "POST", body: fd,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).then(r => r.json()).then(j => j.data ?? j);
  },
  importExcel: (file: File, project_id: number | string, mapping: Record<string, string>) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("project_id", String(project_id));
    fd.append("mapping", JSON.stringify(mapping));
    const token = getToken();
    return fetch(`${getApiBase()}/test-cases/excel/import`, {
      method: "POST", body: fd,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).then(r => r.json()).then(j => j.data ?? j);
  },
};

export const testPlansApi = {
  get:    (cycle_id: number|string) => api.get(`/cycles/${cycle_id}/test-plan`),
  save:   (cycle_id: number|string, data: any) => api.put(`/cycles/${cycle_id}/test-plan`, data),
};

export const environmentsApi = {
  list:   (project_id: number|string) => api.get(`/projects/${project_id}/environments`),
  create: (project_id: number|string, data: any) => api.post(`/projects/${project_id}/environments`, data),
  update: (project_id: number|string, id: number|string, data: any) => api.put(`/projects/${project_id}/environments/${id}`, data),
  delete: (project_id: number|string, id: number|string) => api.delete(`/projects/${project_id}/environments/${id}`),
};

export const cyclesApi = {
  list:            (p?: CycleFilters)           => api.get<Cycle[]>(`/cycles${qs(p as Record<string, unknown>)}`),
  get:             (id: number)                 => api.get<Cycle>(`/cycles/${id}`),
  create:          (d: Partial<Cycle>)          => api.post<Cycle>("/cycles", d),
  update:          (id: number, d: Partial<Cycle>) => api.put<Cycle>(`/cycles/${id}`, d),
  delete:          (id: number)                 => api.delete<void>(`/cycles/${id}`),
  listExecutions:  (id: number)                 => api.get<Execution[]>(`/cycles/${id}/executions`),
  addExecutions:   (id: number, ids: number[])  => api.post<Execution[]>(`/cycles/${id}/executions`, { test_case_ids: ids }),
  updateExecution: (id: number, eid: number, d: Partial<Execution>) => api.put<Execution>(`/cycles/${id}/executions/${eid}`, d),
  deleteExecution: (id: number, eid: number)    => api.delete<void>(`/cycles/${id}/executions/${eid}`),
  getActivity:     (id: number)                 => api.get<unknown[]>(`/cycles/${id}/activity`),
  getBugs:                (id: number)                 => api.get<Bug[]>(`/cycles/${id}/bugs`),
  getAllBugIds:            (project_id?: number|string) => api.get<number[]>(`/cycles/all-bug-ids${project_id?`?project_id=${project_id}`:''}`),
  getExecutionsByTestCase:(testCaseId: number|string)  => api.get<any[]>(`/cycles/test-case/${testCaseId}/executions`),
};

export const bugsApi = {
  list:           (p?: BugFilters)           => api.get<Bug[]>(`/bugs${qs(p as Record<string, unknown>)}`),
  get:            (id: number)              => api.get<Bug>(`/bugs/${id}`),
  create:         (d: Partial<Bug>)         => api.post<Bug>("/bugs", d),
  update:         (id: number, d: Partial<Bug>) => api.put<Bug>(`/bugs/${id}`, d),
  delete:         (id: number)              => api.delete<void>(`/bugs/${id}`),
  addRelation:    (id: number, relId: number) => api.post<void>(`/bugs/${id}/relations`, { related_bug_id: relId }),
  removeRelation: (id: number, relId: number) => api.delete<void>(`/bugs/${id}/relations/${relId}`),
};

export const dashboardApi = {
  get: (p?: Record<string, unknown>) => api.get<DashboardData>(`/dashboard${qs(p)}`),
};

export const notificationsApi = {
  list:        ()           => api.get<Notification[]>("/notifications"),
  markRead:    (id: number) => api.put<void>(`/notifications/${id}/read`, {}),
  markAllRead: ()           => api.put<void>("/notifications/read-all", {}),
};

export const backupApi = {
  download: () => api.get<unknown>("/backup/download"),
  restore: (file: File) => {
    const fd = new FormData();
    fd.append("backup", file);
    const token = getToken();
    return fetch(`${getApiBase()}/backup/restore`, {
      method: "POST",
      body: fd,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).then(r => r.json()).then(j => j.data ?? j);
  },
};
export interface ClickupStatus { hasMyToken: boolean; hasToken: boolean; listId: string | null; listName: string | null; listPath: string | null; mirrorOn: boolean; autoSend: boolean; importOn?: boolean; importProjectId?: number | null }
export interface ClickupList { id: string; name: string; path: string; teamId: string }
export interface ClickupSendResult { sent: { id: number; title: string; url: string; attached?: number }[]; skipped: { id: number; title: string; reason: string }[]; failed: { id: number; title: string; error: string }[] }
export interface ClickupSyncResult { assignees?: { id: number; to: string | null }[]; checked: number; changed: { id: number; from: string; to: string; clickup: string }[]; unmapped: string[]; failed: number; seen?: Record<string, number>; skippedClosed?: number }
export const clickupApi = {
  status: ()                         => api.get<ClickupStatus>("/integrations/clickup/status"),
  saveToken: (token: string)         => api.put<ClickupStatus>("/integrations/clickup/my-token", { token }),
  removeMyToken: ()                  => api.delete<ClickupStatus>("/integrations/clickup/my-token"),
  saveList: (list: ClickupList)      => api.put<ClickupStatus>("/integrations/clickup/config", { list }),
  setAutoSend: (on: boolean)         => api.put<ClickupStatus>("/integrations/clickup/config", { auto_send: on }),
  remove: ()                         => api.delete<{ ok: boolean }>("/integrations/clickup/config"),
  lists: ()                          => api.get<ClickupList[]>("/integrations/clickup/lists"),
  mirror: (on: boolean)              => api.post<{ mirrorOn: boolean; url?: string }>("/integrations/clickup/mirror", { on }),
  send: (bug_ids: number[])          => api.post<ClickupSendResult>("/integrations/clickup/send", { bug_ids }),
  importNow: (project_id: number)    => api.post<{ checked: number; imported: { id: number; title: string }[]; skipped: number; modulesFilled?: number }>("/integrations/clickup/import", { project_id }),
  setImport: (on: boolean, project_id?: number) => api.put<ClickupStatus>("/integrations/clickup/config", { import_on: on, import_project_id: project_id }),
  sync: (project_id?: number)        => api.post<ClickupSyncResult>("/integrations/clickup/sync", { project_id }),
};

export interface HelpAnswer { mode: "ia" | "basico"; answer: string; sources: string[]; remaining: number }
export const helpApi = {
  status: () => api.get<{ ai: boolean; limit: number; remaining: number }>("/help/status"),
  ask:    (question: string, projectId?: number | null) => api.post<HelpAnswer>("/help/ask", projectId ? { question, project_id: projectId } : { question }),
  getSettings: () => api.get<{ project_data_to_ai: boolean; ai: boolean }>("/help/settings"),
  setSettings: (project_data_to_ai: boolean) => api.put<{ project_data_to_ai: boolean; ai: boolean }>("/help/settings", { project_data_to_ai }),
};

/**
 * Sistema de referência com bugs PLANTADOS — serve para medir se o robô acha o que deve achar
 * (e se NÃO acusa o que está certo). Uso: node reference/app.cjs [porta]
 */
const http = require("http");
const PORT = Number(process.argv[2] || process.env.PORT || 4600);

const layout = (title, body, script = "") => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title}</title></head><body>
<nav><a href="/">Início</a> <a href="/clientes">Clientes</a> <a href="/relatorios">Relatórios</a> <a href="/perfil">Perfil</a> <a href="/ajuda">Ajuda</a> <a href="/sobre">Sobre</a> <a href="/quebrado">Documentos</a> <a href="/busca">Busca</a> <a href="/carrinho">Carrinho</a> <a href="/admin/usuarios">Usuários</a></nav>
<main><h1>${title}</h1>${body}</main><script>${script}</script></body></html>`;

const url = require("url");
const pages = {
  // BUG de conteúdo: nome "undefined" e total zerado com item de valor
  "/carrinho": () => layout("Carrinho", "<p>Olá, undefined!</p><ul><li>Camiseta — R$ 59,90</li></ul><p>Desconto aplicado: 25%</p><p>Total: R$ 0,00</p>"),
  // BUG de segurança: reflete o parâmetro q como HTML sem escapar (XSS refletido)
  "/busca": (q) => layout("Busca", `<form><input type="search" name="q" placeholder="Buscar"></form><p>Resultados para: ${q || ""}</p>`),
  // BUG de segurança: tela administrativa aberta sem login
  "/admin/usuarios": () => layout("Usuários", "<p>Lista de usuários do sistema.</p>"),
  "/": () => layout("Início", "<p>Bem-vindo ao sistema de referência.</p>"),
  "/clientes": () => layout("Clientes", `<form id="f" onsubmit="return false">
<label for="nome">Nome completo</label><input id="nome" name="nome" required>
<label for="cpf">CPF</label><input id="cpf" name="cpf" required>
<label for="email">E-mail</label><input id="email" name="email" type="email" required>
<button id="salvar" type="button">Salvar</button></form><div id="msg" role="status"></div>`,
    `fetch('/api/clientes').then(r=>r.json());
document.getElementById('salvar').onclick=async()=>{
 const body={nome:nome.value,cpf:cpf.value,email:email.value};
 const r=await fetch('/api/clientes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 document.getElementById('msg').textContent = r.ok ? 'Cliente salvo' : 'Erro ao salvar';};`),
  // BUG: erro de JS ao carregar + API 500
  "/relatorios": () => layout("Relatórios", "<p id='r'>Carregando…</p>",
    `fetch('/api/relatorios/resumo').then(r=>r.json()).then(d=>{document.getElementById('r').textContent=d.total.valor;});
setTimeout(()=>{ undefinedFunctionCall(); }, 300);`),
  // BUG: API devolve 404
  "/perfil": () => layout("Perfil", "<p id='p'>…</p>", `fetch('/api/perfil/atual').then(r=>r.json()).then(d=>{document.getElementById('p').textContent=d.nome;});`),
  "/ajuda": () => layout("Ajuda", "<p>Perguntas frequentes.</p>"),
  "/sobre": () => layout("Sobre", "<p>Versão 1.0</p>", `fetch('/api/versao').then(r=>r.json());`),
};

const api = {
  "GET /api/clientes": () => [200, []],
  "POST /api/clientes": () => [500, { error: "Internal Server Error" }], // BUG: salvar cliente quebra
  "GET /api/relatorios/resumo": () => [500, { error: "boom" }],          // BUG
  "GET /api/perfil/atual": () => [404, { error: "not found" }],          // BUG
  "GET /api/versao": () => [200, { v: "1.0" }],
};

http.createServer((req, res) => {
  const path = req.url.split("?")[0];
  const a = api[`${req.method} ${path}`];
  if (a) {
    const [code, body] = a();
    res.writeHead(code, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(body));
  }
  const p = pages[path];
  if (p) {
    // BUG de segurança: cookie de sessão sem HttpOnly/SameSite; sem CSP/X-Frame-Options; revela tecnologia
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Set-Cookie": "session=abc123; Path=/", "X-Powered-By": "Express" });
    return res.end(p(url.parse(req.url, true).query.q));
  }
  res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
  res.end(layout("Não encontrado", "<p>404</p>")); // BUG: menu "Documentos" aponta para link morto
}).listen(PORT, "127.0.0.1", () => console.log(`referência em http://127.0.0.1:${PORT}`));

/** O que o robô PRECISA achar (id → como reconhecer no resultado do rastreamento). */
module.exports.PLANTED = [
  { id: "api-post-clientes-500", desc: "POST /api/clientes devolve 500 ao salvar", kind: "api", match: { url: "/api/clientes", status: 500 } },
  { id: "js-relatorios", desc: "Erro de JavaScript em /relatorios", kind: "console", match: { page: "/relatorios", text: "undefinedFunctionCall" } },
  { id: "api-relatorios-500", desc: "GET /api/relatorios/resumo devolve 500", kind: "api", match: { url: "/api/relatorios/resumo", status: 500 } },
  { id: "api-perfil-404", desc: "GET /api/perfil/atual devolve 404", kind: "api", match: { url: "/api/perfil/atual", status: 404 } },
  { id: "link-morto-documentos", desc: "Menu Documentos leva a página 404", kind: "page404", match: { page: "/quebrado" } },
];
/** Páginas sem nenhum defeito: qualquer erro apontado nelas é falso positivo. */
module.exports.CLEAN_PAGES = ["/", "/ajuda", "/sobre", "/admin/usuarios"];
/** Achados de segurança que o robô PRECISA reportar. */
module.exports.PLANTED_SECURITY = [
  { id: "xss-busca", re: /XSS refletido/, where: "/busca" },
  { id: "cookie-httponly", re: /sem HttpOnly/, where: "cookie session" },
  { id: "sem-csp", re: /Content-Security-Policy/, where: "/" },
  { id: "versao-servidor", re: /Revela tecnologia/, where: "/" },
];
/** Achado de permissão que o robô PRECISA reportar (tela administrativa aberta sem login). */
module.exports.PLANTED_SMELLS = [{ path: "/carrinho", kinds: ["undefined", "total-zero", "regra"] }];
module.exports.PLANTED_ACCESS = [{ id: "admin-sem-login", re: /\/admin\/usuarios abre SEM login/ }];

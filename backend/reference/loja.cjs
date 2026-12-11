/**
 * Sistema de referência 2: loja com LOGIN e PERFIS (admin / comum), tabelas com ordenação, busca e paginação, e uma SPA.
 * Uso: node reference/loja.cjs [porta]
 * Contas: admin@ref.com e comum@ref.com, senha @Senha123.
 */
const http = require("http");
const url = require("url");
const PORT = Number(process.argv[2] || process.env.PORT || 4700);
const USERS = { "admin@ref.com": "admin", "comum@ref.com": "comum" };
const PASS = "@Senha123";

const layout = (title, body, script = "", role = "") => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title}</title></head><body>
<nav><a href="/painel">Painel</a> <a href="/pedidos">Pedidos</a> <a href="/produtos">Produtos</a> <a href="/clientes">Clientes</a> <a href="/app">Aplicativo</a>${role === "admin" ? ' <a href="/admin/usuarios">Usuários</a> <a href="/admin/config">Configurações</a>' : ""}</nav>
<main><h1>${title}</h1>${body}</main><script>${script}</script></body></html>`;

// ---- tabela cliente: ordena, busca e pagina em JavaScript ----
const ROWS = Array.from({ length: 25 }, (_, i) => ({
  id: i + 1,
  nome: ["Camiseta", "Calça", "Tênis", "Boné", "Jaqueta", "Meia", "Relógio", "Mochila", "Cinto", "Óculos"][i % 10] + " " + (i + 1),
  categoria: ["Roupas", "Calçados", "Acessórios"][i % 3],
  valor: [9.9, 129.9, 59.9, 19.9, 249.9, 7.5, 99.9, 89.9, 15, 310][i % 10],
}));
const tableHtml = (id) => `<input id="busca" type="search" placeholder="Buscar produto"><table id="${id}"><thead><tr><th><button type="button" data-k="nome">Nome</button></th><th><button type="button" data-k="categoria">Categoria</button></th><th><button type="button" data-k="valor">Valor</button></th></tr></thead><tbody></tbody></table>
<div><button type="button" id="ant">Anterior</button> <span id="pg">Página 1</span> <button type="button" id="prox">Próxima</button></div>`;
const tableJs = (bugs) => `
const ROWS=${JSON.stringify(ROWS)};let sortK=null,dir=1,page=0,q='';const SIZE=10;
const fmt=v=>'R$ '+v.toFixed(2).replace('.',',');
function view(){let r=ROWS.filter(x=>(x.nome+' '+x.categoria).toLowerCase().includes(q.toLowerCase()));
 ${bugs.filter ? "if(q){const extra=ROWS.find(x=>!(x.nome+' '+x.categoria).toLowerCase().includes(q.toLowerCase()));if(extra)r=r.concat([extra]);}" : ""}
 if(sortK){r=r.slice().sort((a,b)=>{let x=a[sortK],y=b[sortK];
  ${bugs.sort ? "if(sortK==='valor'){x=String(x);y=String(y);}" : ""}
  return (x>y?1:x<y?-1:0)*dir;});}
 return r;}
function render(){const r=view();const start=page*SIZE;let pageRows=r.slice(start,start+SIZE);
 ${bugs.page ? "if(page>0&&r.length>start-1)pageRows=r.slice(start-1,start-1+SIZE);" : ""}
 document.querySelector('tbody').innerHTML=pageRows.map(x=>'<tr><td>'+x.nome+'</td><td>'+x.categoria+'</td><td>'+fmt(x.valor)+'</td></tr>').join('');
 document.getElementById('pg').textContent='Página '+(page+1);}
document.querySelectorAll('th button').forEach(b=>b.onclick=()=>{const k=b.dataset.k;if(sortK===k)dir=-dir;else{sortK=k;dir=1;}page=0;render();});
document.getElementById('busca').oninput=e=>{q=e.target.value;page=0;render();};
document.getElementById('prox').onclick=()=>{if((page+1)*SIZE<view().length){page++;render();}};
document.getElementById('ant').onclick=()=>{if(page>0){page--;render();}};
render();`;

const spaShell = (role) => layout("Aplicativo", `<div id="menu"><button type="button" data-v="resumo">Resumo</button> <button type="button" data-v="estoque">Estoque</button> <button type="button" data-v="ajuda">Ajuda</button></div><section id="view"></section>`,
`const views={resumo:'<p>Vendas do mês: R$ 12.500,00</p>',estoque:'<p id="e">Carregando estoque…</p>',ajuda:'<p>Fale com o suporte.</p>'};
function show(v,push){document.getElementById('view').innerHTML=views[v]||views.resumo;if(push)history.pushState({},'', '/app/'+v);
 if(v==='estoque'){fetch('/api/estoque').then(r=>r.json()).then(d=>{document.getElementById('e').textContent=d.itens.length+' itens';});}}
document.querySelectorAll('#menu button').forEach(b=>b.onclick=()=>show(b.dataset.v,true));
show(location.pathname.split('/')[2]||'resumo',false);`, role);

const sessionOf = (req) => { const m = (req.headers.cookie || "").match(/sid=(admin|comum)/); return m ? m[1] : null; };

http.createServer((req, res) => {
  const path = url.parse(req.url).pathname;
  const role = sessionOf(req);
  const html = (code, body) => { res.writeHead(code, { "Content-Type": "text/html; charset=utf-8" }); res.end(body); };
  const json = (code, o, h = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...h }); res.end(JSON.stringify(o)); };

  if (path === "/login" && req.method === "GET") {
    return html(200, layout("Entrar", `<form onsubmit="return false"><label for="email">E-mail</label><input id="email" name="email" type="email"><label for="senha">Senha</label><input id="senha" name="senha" type="password"><button id="entrar" type="button">Entrar</button></form><p id="erro" role="alert"></p>`,
      `document.getElementById('entrar').onclick=async()=>{const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:email.value,senha:senha.value})});if(r.ok){location.href='/painel';}else{document.getElementById('erro').textContent='E-mail ou senha inválidos';}};`));
  }
  if (path === "/api/login" && req.method === "POST") {
    let raw = ""; req.on("data", (c) => (raw += c));
    return req.on("end", () => {
      let b = {}; try { b = JSON.parse(raw); } catch {}
      const r = USERS[String(b.email || "").toLowerCase()];
      if (r && b.senha === PASS) return json(200, { ok: true }, { "Set-Cookie": `sid=${r}; Path=/; HttpOnly; SameSite=Lax` });
      json(401, { error: "inválido" });
    });
  }
  if (path === "/api/estoque") return role ? json(500, { error: "Internal Server Error" }) : json(401, {}); // BUG: estoque quebra
  if (path === "/api/versao") return json(200, { v: "2.0" });

  const needLogin = ["/painel", "/pedidos", "/produtos", "/clientes", "/admin/usuarios", "/admin/config"].includes(path) || path.startsWith("/app");
  if (needLogin && !role) { res.writeHead(302, { Location: "/login" }); return res.end(); }

  if (path === "/") { res.writeHead(302, { Location: "/painel" }); return res.end(); }
  if (path === "/painel") return html(200, layout("Painel", `<p>Bem-vindo, ${role === "admin" ? "administrador" : "usuário"}.</p>`, "", role));
  // tabela CORRETA (controle: nenhum achado esperado)
  if (path === "/pedidos") return html(200, layout("Pedidos", tableHtml("t"), tableJs({}), role));
  // tabela com BUGS: ordena valor como texto, filtro traz linha que não bate, página 2 repete item da página 1
  if (path === "/produtos") return html(200, layout("Produtos", tableHtml("t"), tableJs({ sort: true, filter: true, page: true }), role));
  if (path === "/clientes") return html(200, layout("Clientes", "<p>Lista de clientes.</p>", "", role));
  // BUG de permissão: usuário comum abre a tela de administração
  if (path === "/admin/usuarios") return html(200, layout("Usuários", "<p>Gerenciar usuários do sistema.</p>", "", role));
  // controle: bloqueia corretamente o perfil comum
  if (path === "/admin/config") return role === "admin" ? html(200, layout("Configurações", "<p>Parâmetros do sistema.</p>", "", role)) : html(403, layout("Acesso negado", "<p>Acesso negado: você não tem permissão.</p>", "", role));
  if (path === "/app" || path.startsWith("/app/")) return html(200, spaShell(role));
  html(404, layout("Não encontrado", "<p>404</p>", "", role));
}).listen(PORT, "127.0.0.1", () => console.log(`loja em http://127.0.0.1:${PORT}`));

module.exports.CREDS = { admin: { email: "admin@ref.com", senha: PASS }, comum: { email: "comum@ref.com", senha: PASS } };
module.exports.PLANTED_TABLE = [
  { id: "ordenacao-valor", re: /"Valor"/, path: "/produtos" },
  { id: "filtro-extra", re: /não contêm o termo/, path: "/produtos" },
  { id: "pagina-repetida", re: /repetido/, path: "/produtos" },
];
module.exports.CLEAN_TABLE_PAGES = ["/pedidos"];
module.exports.PLANTED_SPA = { id: "spa-estoque-500", url: "/api/estoque", status: 500 };
module.exports.PLANTED_ACCESS = { id: "comum-abre-admin", re: /comum.*\/admin\/usuarios/ };

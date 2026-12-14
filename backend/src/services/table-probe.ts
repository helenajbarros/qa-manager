/**
 * Testa tabelas de verdade: ordenação, filtro/busca e paginação. O código roda DENTRO da página (navegador) e devolve
 * uma lista de problemas; o mesmo código é usado pelo rastreador e pelo teste de regressão gerado.
 * Só interage com cabeçalhos de coluna, campo de busca e botões Próxima/Anterior — não altera dados do sistema.
 */
export interface TableIssue {
  kind: "ordenacao" | "filtro" | "paginacao";
  message: string;
}

export const TABLE_PROBE_SRC = `(async () => {
  const issues = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const txt = (e) => (e && e.innerText ? e.innerText : '').replace(/\\s+/g, ' ').trim();
  const visible = (e) => !!e && e.offsetParent !== null;
  const tableAt = (i) => document.querySelectorAll('table')[i];
  const rowsOf = (t) => (t ? Array.from(t.querySelectorAll('tbody tr')).filter(visible) : []);
  const headsOf = (t) => Array.from(t.querySelectorAll('thead th'));
  const cellsOf = (r) => Array.from(r.children).map(txt);
  const toNum = (s) => {
    const c = s.replace(/R\\$|%|\\s/g, '');
    if (/^-?\\d{1,3}(\\.\\d{3})*(,\\d+)?$/.test(c) && c.indexOf(',') >= 0) return Number(c.replace(/\\./g, '').replace(',', '.'));
    if (/^-?\\d+(\\.\\d+)?$/.test(c)) return Number(c);
    const d = s.match(/^(\\d{2})\\/(\\d{2})\\/(\\d{4})$/);
    if (d) return Date.UTC(Number(d[3]), Number(d[2]) - 1, Number(d[1]));
    return null;
  };
  const keyed = (vals) => {
    const nums = vals.map(toNum);
    if (nums.every((n) => n !== null)) return { nums, text: null };
    return { nums: null, text: vals.map((v) => v.toLowerCase()) };
  };
  const inOrder = (vals, dir) => {
    const k = keyed(vals);
    const ok = (cmpFn) => {
      for (let i = 1; i < vals.length; i++) {
        const cmp = cmpFn(i);
        if (dir > 0 ? cmp > 0 : cmp < 0) return false;
      }
      return true;
    };
    if (k.nums) return ok((i) => k.nums[i - 1] - k.nums[i]);
    // texto: vale a ordem do idioma (Óculos junto do O) OU a ordem simples de caracteres (Óculos depois do Z)
    return ok((i) => k.text[i - 1].localeCompare(k.text[i], 'pt', { sensitivity: 'base' })) || ok((i) => (k.text[i - 1] > k.text[i] ? 1 : k.text[i - 1] < k.text[i] ? -1 : 0));
  };
  const press = (th) => { const inner = th.querySelector('button, a, [role=button]'); (inner || th).click(); };
  const sortable = (th) => th.getAttribute('aria-sort') !== null || !!th.querySelector('button, a') || window.getComputedStyle(th).cursor === 'pointer' || !!th.onclick;
  const nTables = Math.min(document.querySelectorAll('table').length, 2);
  for (let ti = 0; ti < nTables; ti++) {
    const t0 = tableAt(ti);
    if (!t0 || rowsOf(t0).length < 3) continue;
    const heads = headsOf(t0);
    const initialCount = rowsOf(t0).length;
    // ordenação
    let tested = 0;
    for (let ci = 0; ci < heads.length && tested < 3; ci++) {
      const th = headsOf(tableAt(ti))[ci];
      if (!th || !sortable(th) || txt(th) === '') continue;
      const name = txt(th);
      const colVals = () => rowsOf(tableAt(ti)).map((r) => cellsOf(r)[ci] || '');
      press(th);
      await sleep(450);
      let v1 = colVals();
      if (v1.length < 3) continue;
      tested++;
      const asc1 = inOrder(v1, 1);
      const desc1 = inOrder(v1, -1);
      if (!asc1 && !desc1) {
        issues.push({ kind: 'ordenacao', message: 'Clicar em "' + name + '" não deixa a coluna em ordem (valores: ' + v1.slice(0, 5).join(', ') + ')' });
        continue;
      }
      press(headsOf(tableAt(ti))[ci]);
      await sleep(450);
      const v2 = colVals();
      const asc2 = inOrder(v2, 1);
      const desc2 = inOrder(v2, -1);
      const same = v1.join('|') === v2.join('|');
      if (same || (asc1 && !desc1 && !desc2) || (desc1 && !asc1 && !asc2)) {
        issues.push({ kind: 'ordenacao', message: 'Clicar de novo em "' + name + '" não inverte a ordem' });
      }
    }
    // filtro / busca
    const box = Array.from(document.querySelectorAll('input')).find((i) => visible(i) && (i.type === 'search' || /busc|search|filtr|pesquis/i.test((i.placeholder || '') + ' ' + (i.name || '') + ' ' + (i.id || '') + ' ' + (i.getAttribute('aria-label') || ''))));
    const setVal = (v) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(box, v);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
      box.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    };
    // busca em sistemas reais costuma ser pela API (com atraso/debounce): espera a lista parar de mudar em vez de olhar após um tempo fixo
    const waitStable = async (okFn, max) => {
      let last = '', same = 0, t = 0;
      while (t < max) {
        await sleep(400);
        t += 400;
        const sig = rowsOf(tableAt(ti)).map(txt).join('|');
        if (okFn()) return;
        if (sig === last) same++;
        else { same = 0; last = sig; }
        if (same >= 5 && t >= 2400) return;
      }
    };
    if (box) {
      const sample = rowsOf(tableAt(ti)).map((r) => cellsOf(r)).map((cs) => cs.find((c) => /^[A-Za-zÀ-ÿ]{4,}/.test(c))).find((c) => !!c);
      const term = sample ? sample.split(' ')[0] : '';
      if (term.length >= 4) {
        setVal(term);
        await waitStable(() => { const r = rowsOf(tableAt(ti)); return r.length > 0 && r.every((x) => txt(x).toLowerCase().includes(term.toLowerCase())); }, 9000);
        const after = rowsOf(tableAt(ti));
        if (after.length === 0) {
          issues.push({ kind: 'filtro', message: 'Buscar "' + term + '" (texto que existe na tabela) não encontra nada' });
        } else {
          const bad = after.filter((r) => !txt(r).toLowerCase().includes(term.toLowerCase()));
          if (bad.length) issues.push({ kind: 'filtro', message: 'Buscar "' + term + '" mostra ' + bad.length + ' linha(s) que não contêm o termo (ex.: ' + txt(bad[0]).slice(0, 60) + ')' });
        }
        setVal('');
        await waitStable(() => rowsOf(tableAt(ti)).length >= initialCount, 9000);
        if (rowsOf(tableAt(ti)).length < initialCount) issues.push({ kind: 'filtro', message: 'Limpar a busca não restaura a lista completa' });
      }
    }
    // paginação
    const isBtn = (e) => visible(e) && !e.disabled && e.getAttribute('aria-disabled') !== 'true' && !/disabled/i.test(e.className || '');
    const findBtn = (re) => Array.from(document.querySelectorAll('button, a, [role=button]')).find((e) => (re.test(txt(e)) || re.test(e.getAttribute('aria-label') || '')) && isBtn(e));
    const next = findBtn(/^(pr[óo]xim[ao]|next|›|»|>)$/i) || findBtn(/pr[óo]xim|next/i);
    if (next) {
      const sig = () => rowsOf(tableAt(ti)).map(txt);
      const p1 = sig();
      next.click();
      await sleep(600);
      const p2 = sig();
      if (p2.length && p1.join('|') === p2.join('|')) {
        issues.push({ kind: 'paginacao', message: 'Ir para a próxima página mostra os mesmos itens da primeira' });
      } else {
        const repeated = p2.filter((x) => p1.includes(x));
        if (repeated.length) issues.push({ kind: 'paginacao', message: repeated.length + ' item(ns) repetido(s) entre a página 1 e a 2 (ex.: ' + repeated[0].slice(0, 60) + ')' });
        const prev = findBtn(/^(anterior|prev|previous|‹|«|<)$/i) || findBtn(/anterior|prev/i);
        if (prev) {
          prev.click();
          await sleep(600);
          if (sig().join('|') !== p1.join('|')) issues.push({ kind: 'paginacao', message: 'Voltar para a página anterior não mostra os itens da página 1' });
        }
      }
    }
  }
  return issues;
})()`;

/** Teste de regressão: abre a tela, roda a verificação e exige zero problemas. */
export function tableTestScript(path: string): string {
  return [
    `await page.goto(BASE_URL + ${JSON.stringify(path)}, { waitUntil: 'domcontentloaded' });`,
    "await page.waitForLoadState('networkidle').catch(() => {});",
    `const __achados = await page.evaluate(${JSON.stringify(TABLE_PROBE_SRC)});`,
    "await stepShot('Tabela conferida');",
    "expect(__achados.map((a) => a.message).join(' | ')).toBe('');",
  ].join("\n");
}

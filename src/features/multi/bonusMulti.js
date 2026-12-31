// Só leitura. Procura quadros a cada 100 ms para não perder o primeiro pacote do jogo, que traz os bônus.
export const SCRIPT_BONUS = `(() => {
  if (window.__pmmBonus) return;
  const fila = [];
  const ligar = (quadro) => {
    const w = quadro.contentWindow;
    if (!w || w.__pmmBonus || !w.location.pathname.startsWith('/app')) return;
    w.__pmmBonus = true;
    const n = () => parseInt(quadro.closest('section.mt-vaga')?.querySelector('.mt-nome .mt-num')?.textContent, 10);
    let ajuste = 0;
    const receber = (ev) => {
      if (typeof ev.data !== 'string') return;
      let p;
      try { p = JSON.parse(ev.data); } catch { return; }
      const est = p?.estado || p?.payload?.estado || (p?.t === 'estado' ? p : null);
      if (!est) return;
      for (const plat of ['twitch', 'kick']) {
        const oficiais = est[plat]?.oficiais;
        if (Array.isArray(oficiais) && oficiais.length) fila.push({ n: n(), parceiros: { plat, oficiais } });
      }
      if (Number(est.servidorAgora)) ajuste = Number(est.servidorAgora) - Date.now();
      const dados = { completo: p.t === 'welcome' || !!est.cheio };
      for (const plat of ['twitch', 'kick']) {
        const info = est[plat];
        if (!info || typeof info !== 'object') continue;
        dados[plat] = {};
        if ('vinculado' in info) dados[plat].vinculado = info.vinculado === true;
        if ('bonus' in info) {
          dados[plat].fim = {};
          for (const tipo of ['xp', 'captura', 'shiny']) {
            const fim = Number(info.bonus?.[tipo]) || 0;
            if (fim > 0) dados[plat].fim[tipo] = fim - ajuste;
          }
        }
      }
      if (dados.completo || dados.twitch || dados.kick) fila.push({ n: n(), dados });
    };
    const vistos = new WeakSet();
    const observar = (s) => { if (!vistos.has(s)) { vistos.add(s); s.addEventListener('message', receber); } };
    const WS = w.WebSocket;
    const enviar = WS.prototype.send;
    WS.prototype.send = function (...a) { observar(this); return enviar.apply(this, a); };
    w.WebSocket = new Proxy(WS, { construct(alvo, args) { const s = new alvo(...args); observar(s); return s; } });
    fila.push({ n: n(), novo: true });
  };
  setInterval(() => {
    for (const q of document.querySelectorAll('section.mt-vaga iframe')) { try { ligar(q); } catch { /* quadro carregando */ } }
  }, 100);
  window.__pmmBonus = { ler: () => fila.splice(0).filter((e) => e.n || e.parceiros) };
})()`;

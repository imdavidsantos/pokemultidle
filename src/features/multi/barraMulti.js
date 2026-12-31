// Script injetado na página do Multi: esconde a barra do jogo (header.mt-barra)
// e permite acionar os botões dela a partir do topbar do app.
export const SCRIPT_BARRA = `(() => {
  if (window.__pmm) return;
  const css = document.createElement('style');
  // barras das contas com o mesmo visual do modo Contas
  css.textContent = [
    'header.mt-barra { display: none !important; }',
    // mesmo espaçamento da grade do modo Contas
    ':has(> section.mt-vaga) { gap: 4px !important; padding: 4px !important; margin: 0 !important; }',
    'body.pagina-multi { background: #000 !important; }',
    'section.mt-vaga { background: #0a0a0d !important; border: 1px solid #2e2547 !important; border-radius: 2px !important; box-shadow: none !important; }',
    'header.mt-cabeca { background: #14121a !important; border: 0 !important; border-bottom: 1px solid #2e2547 !important; border-radius: 0 !important; box-shadow: none !important; min-height: 30px !important; height: 30px !important; padding: 0 6px !important; gap: 6px !important; }',
    'header.mt-cabeca, header.mt-cabeca * { color: #ece8f6 !important; text-shadow: none !important; }',
    'header.mt-cabeca button { background: transparent !important; border: 0 !important; box-shadow: none !important; }',
    'header.mt-cabeca button.mt-mini { width: 26px !important; height: 24px !important; border-radius: 4px !important; }',
    'header.mt-cabeca button.mt-mini:hover { background: #2e2547 !important; }',
    'header.mt-cabeca .mt-estrela[aria-pressed="true"], header.mt-cabeca .mt-estrela[aria-pressed="true"] * { color: #facc15 !important; }',
  ].join(' ');
  document.head.appendChild(css);

  const um = (sel) => document.querySelector('header.mt-barra ' + sel);
  const todos = (sel) => [...document.querySelectorAll('header.mt-barra ' + sel)];
  // o jogo some com alguns controles conforme o arranjo
  const visivel = (el) => !!el && !el.hidden && getComputedStyle(el).display !== 'none';
  const marcado = (el) => el.matches('[aria-pressed="true"], [aria-selected="true"]');
  const arranjos = () => todos('.mt-arranjos button');
  const abas = () => (visivel(um('#mt-abas')) ? todos('#mt-abas button').filter(visivel) : []);
  // botão ativo: o marcado, ou o único com classe diferente dos demais
  const ativo = (grupo) => {
    const i = grupo.findIndex(marcado);
    if (i >= 0 || grupo.length < 3) return i;
    return grupo.findIndex((b) => grupo.filter((o) => o.className === b.className).length === 1);
  };

  // copiar ficha, economia do jogo, Twitch e Kick em cada barra de conta
  const pedidos = [];
  const ACOES = [
    ['ficha', '📋', 'Copiar ficha do pokémon'],
    ['raio', '⚡', 'Modo economia (jogo)'],
    ['twitch', '💜', 'Pontos da Twitch'],
    ['kick', '💚', 'Pontos da Kick'],
  ];
  const numero = (h) => parseInt(h.querySelector('.mt-nome')?.textContent, 10);
  const botaoDe = (n, acao) => [...document.querySelectorAll('header.mt-cabeca')]
    .find((h) => numero(h) === n)?.querySelector('[data-pmm="' + acao + '"]');
  const porAcoes = () => {
    for (const h of document.querySelectorAll('header.mt-cabeca')) {
      if (h.querySelector('[data-pmm]')) continue;
      const antes = h.querySelector('.mt-mini');
      for (const [acao, icone, titulo] of ACOES) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mt-mini';
        b.dataset.pmm = acao;
        b.title = titulo;
        b.textContent = icone;
        b.onclick = (e) => { e.stopPropagation(); pedidos.push({ acao, n: numero(h) }); };
        h.insertBefore(b, antes);
      }
    }
  };

  window.__pmm = {
    pedidos: () => pedidos.splice(0),
    boost(n, itens) {
      const h = [...document.querySelectorAll('header.mt-cabeca')].find((x) => numero(x) === n);
      if (!h) return;
      let caixa = h.querySelector('[data-pmmboost]');
      if (!caixa) {
        caixa = document.createElement('span');
        caixa.dataset.pmmboost = '';
        caixa.style.cssText = 'display:inline-flex;gap:6px;font-size:11px;white-space:nowrap;flex:none';
        h.insertBefore(caixa, h.querySelector('.mt-mini'));
      }
      caixa.replaceChildren(...itens.map((i) => {
        const s = document.createElement('span');
        s.textContent = i.texto;
        s.title = i.titulo;
        return s;
      }));
    },
    avisar(n, acao, ok) {
      const b = botaoDe(n, acao);
      if (!b) return;
      const icone = ACOES.find((a) => a[0] === acao)[1];
      b.textContent = ok ? '✓' : '⚠';
      setTimeout(() => { b.textContent = icone; }, 2000);
    },
    estado() {
      porAcoes();
      if (!document.querySelector('header.mt-barra')) return null;
      const contas = abas();
      const atual = ativo(contas);
      const eco = um('.mt-economia');
      return {
        layout: ativo(arranjos()),
        economia: visivel(eco),
        ecoLigada: visivel(eco) && marcado(eco),
        // contas abertas nos quadros (usadas pelo RMT e pelos popups de pontos)
        quadros: [...document.querySelectorAll('section.mt-vaga')]
          .filter((s) => s.querySelector('iframe'))
          .map((s) => {
            return {
              n: parseInt(s.querySelector('.mt-nome .mt-num')?.textContent, 10),
              nome: (s.querySelector('.mt-nick')?.textContent || '').trim(),
            };
          })
          .filter((q) => q.n),
        abas: contas.map((b, i) => ({
          nome: b.textContent.trim().replace(/^[0-9]\\s*/, ''),
          ativa: i === atual,
        })),
      };
    },
    clicar(id) {
      let el;
      if (typeof id === 'number') el = arranjos()[id];
      else if (id === 'economia') el = um('.mt-economia');
      else if (id === 'ajuda') el = um('#mt-ajuda');
      else el = abas()[Number(id.slice(3))];
      el?.click();
    },
  };
})()`;

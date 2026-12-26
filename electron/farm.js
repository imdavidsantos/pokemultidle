// Modo "Sem jogo": sem webviews, o processo principal fala direto com o jogo (captura + reabastecimento).

const URL_JOGO = 'wss://pokeidle.io';
const GRUPOS = ['pokebola', 'revive', 'potion'];
const num = (v) => String(v).replace(/^[bi]/, '');

function criarConta({ slot, sessao, dispositivo, restock, agente, avisar, sniperCfg, aoSniper = () => {}, comSniper = true, WS = globalThis.WebSocket }) {
  const sniper = comSniper ? require('./sniperSemJogo').criarSniper(aoSniper) : null;
  if (sniperCfg) sniper?.configurar(sniperCfg);
  let canal = null; // envia pelo leitor do sniper
  let ws = null, vivo = true, timers = [], ultimaMsg = 0, ultimaBola = 0;
  const est = { items: {}, balls: {}, auto: {}, mobs: new Map(), praca: null, pronto: false };
  const lancados = new Set();
  // contagem por duas fontes (evento de batalha e campo/lista de Pokémon); vale a maior, sem somar em dobro
  const vistos = { abateEvento: 0, abateCampo: 0, capturaEvento: 0, capturaLista: 0 };
  const meusIds = new Set();
  let maiorId = 0;
  const compra = {}; // grupo -> { em, antes, falhas }
  const quedas = {};
  const status = { slot, estado: 'conectando', hunt: '', tipos: {}, eventos: {}, campos: 0, abates: 0, capturas: 0, arremessos: 0, pokebolas: null, pocoes: null, ouro: null, compras: 0, aviso: '' };
  const soma = (obj, ids) => ids.reduce((t, id) => t + (obj[id] || 0), 0);
  function publicar(patch) {
    Object.assign(status, patch);
    status.abates = Math.max(vistos.abateEvento, vistos.abateCampo);
    status.capturas = Math.max(vistos.capturaEvento, vistos.capturaLista);
    if (est.pronto) {
      status.pokebolas = soma(est.balls, Object.keys(est.balls));
      status.pocoes = est.auto.potionIds ? soma(est.items, est.auto.potionIds.map(num)) : null;
    }
    avisar({ ...status });
  }
  const enviar = (m) => { if (ws && ws.readyState === 1) canal.send(JSON.stringify(m)); };

  function mesclar(alvo, novo) {
    for (const [k, v] of Object.entries(novo || {})) {
      const id = num(k), q = Number(v);
      if (!Number.isFinite(q)) continue;
      if (q < alvo[id]) quedas[id] = (quedas[id] || 0) + alvo[id] - q;
      alvo[id] = q;
    }
  }

  function campo(m) {
    if (m.t === 'campo.init') { est.mobs.clear(); lancados.clear(); est.praca = m.sl ?? (m.centro || m.casa ? true : null); }
    for (const b of m.mobs || []) {
      if (b.s == null) continue;
      const mob = { ...est.mobs.get(b.s) };
      const estavaMorto = mob.morto;
      if (b.x !== undefined) mob.morto = !!b.x;
      if (b.tr !== undefined) mob.treinador = !!b.tr;
      if (b.bn !== undefined) mob.boneco = !!b.bn;
      // o que já chega morto no campo.init não conta como abate
      if (m.t === 'campo' && mob.morto && !estavaMorto && !mob.boneco) vistos.abateCampo++;
      if (!mob.morto) lancados.delete(b.s);
      est.mobs.set(b.s, mob);
    }
    for (const s of m.fora || []) { est.mobs.delete(s); lancados.delete(s); }
    status.campos++;
    publicar();
    capturar();
  }

  // Uma bola por Pokémon caído, no máximo uma a cada 1,2 s.
  function capturar() {
    if (!est.pronto || est.praca != null || Date.now() - ultimaBola < 1200) return;
    const alvo = [...est.mobs].find(([s, m]) => m.morto && !m.treinador && !m.boneco && !lancados.has(s));
    if (!alvo) return;
    const preferida = num(restock?.pokebola?.itemId || '');
    const bola = est.balls[preferida] > 0 ? preferida
      : Object.keys(est.balls).sort((a, b) => a - b).find((id) => est.balls[id] > 0);
    if (!bola) return publicar({ aviso: 'Sem Pokébolas.' });
    lancados.add(alvo[0]);
    ultimaBola = Date.now();
    enviar({ t: 'ball.throw', ballId: Number(bola), slot: alvo[0] });
    publicar({ arremessos: status.arremessos + 1 });
  }

  function reabastecer() {
    if (!est.pronto) return;
    for (const g of GRUPOS) {
      const c = restock?.[g];
      if (!c?.ativo || !(c.limite > 0) || !(c.compra > 0)) continue;
      const estoque = g === 'pokebola' ? est.balls : est.items;
      const ids = g === 'pokebola' ? Object.keys(est.balls) : (est.auto[`${g}Ids`] || []).map(num);
      const id = c.itemId ? num(c.itemId)
        : [...ids].sort((a, b) => (quedas[b] || 0) - (quedas[a] || 0) || (estoque[b] || 0) - (estoque[a] || 0))[0];
      if (!id) { publicar({ aviso: `Escolha o item de ${g} no reabastecimento.` }); continue; }
      const qtd = estoque[id] || 0; // item zerado pode sumir do pacote: conta como 0
      const h = compra[g] || (compra[g] = { em: 0, antes: null, falhas: 0 });
      if (Date.now() - h.em < 20000) continue;
      if (h.antes !== null) { h.falhas = qtd > h.antes ? 0 : h.falhas + 1; h.antes = null; }
      if (h.falhas >= 3) { publicar({ aviso: `Compra de ${g} falhou 3 vezes; parei para proteger o ouro.` }); continue; }
      if (qtd >= c.limite) continue;
      h.em = Date.now(); h.antes = qtd;
      enviar({ t: 'shop.buy', kind: g === 'pokebola' ? 'ball' : 'item', id: Number(id), qty: Math.floor(c.compra) });
      publicar({ compras: status.compras + 1 });
    }
  }

  // O servidor manda os eventos de combate em `ev`, com o nome em `k` (ou `t`).
  function batalha(m) {
    for (const ev of Array.isArray(m.ev) ? m.ev : []) {
      const tipo = String(ev?.k || ev?.t || '');
      if (!tipo) continue;
      status.eventos[tipo] = (status.eventos[tipo] || 0) + 1;
      if (tipo === 'morte' && ev.quem !== 'jogador') vistos.abateEvento++;
      if (/^(capturado|captura|capturou|capture|caught)$/i.test(tipo)) vistos.capturaEvento++;
    }
    publicar();
  }

  // Pokémon novo na conta (id maior que todos os do welcome) = captura.
  function pokemons(obj, inicial, prof = 0) {
    if (!obj || typeof obj !== 'object' || prof > 5) return;
    const id = Number(obj.id);
    if (id > 0 && obj.speciesId != null && obj.ivs && typeof obj.ivs === 'object') {
      if (!inicial && maiorId && id > maiorId && !meusIds.has(id)) vistos.capturaLista++;
      meusIds.add(id);
      return;
    }
    for (const v of Object.values(obj)) pokemons(v, inicial, prof + 1);
  }

  function receber(texto) {
    ultimaMsg = Date.now();
    let m; try { m = JSON.parse(texto); } catch { return; }
    // diagnóstico: quantas mensagens de cada tipo o servidor mandou
    if (m.t) status.tipos[m.t] = (status.tipos[m.t] || 0) + 1;
    if (m.t === 'campo' || m.t === 'campo.init') return campo(m);
    if (m.t === 'batalha') return batalha(m);
    // só o que é da própria conta: chat e mercado trazem Pokémon de outros jogadores
    if (m.t === 'welcome') { pokemons(m, true); maiorId = [...meusIds].reduce((a, b) => Math.max(a, b), 0); }
    else if (m.estado) pokemons(m.estado, false);
    const e = m.estado;
    if (!e) return publicar();
    if (Number.isFinite(Number(e.gold ?? NaN))) status.ouro = Number(e.gold);
    if (e.huntSlug !== undefined) est.hunt = e.huntSlug;
    if (e.noCentro !== undefined) est.centro = !!e.noCentro;
    if (e.cheio || m.t === 'welcome') { est.items = {}; est.balls = {}; }
    mesclar(est.items, e.items);
    mesclar(est.balls, e.balls);
    Object.assign(est.auto, e.automation);
    if (m.t === 'welcome' || e.cheio) { est.pronto = true; publicar({ estado: 'farmando', aviso: '' }); }
    if (m.t === 'welcome') pedirCampo();
    publicar();
  }

  // Só depois do welcome o servidor aceita os pedidos. Reescolher a mesma caçada faz ele mandar o campo.
  function pedirCampo() {
    enviar({ t: 'cliente.economia', ativo: false });
    if (est.centro) return publicar({ hunt: '', aviso: 'A conta está no Centro: escolha uma caçada no jogo.' });
    if (!est.hunt) return publicar({ aviso: 'O servidor não informou a caçada atual.' });
    enviar({ t: 'hunt.select', slug: est.hunt });
    publicar({ hunt: est.hunt });
  }

  function limpar() { timers.forEach(clearInterval); timers = []; }

  function conectar() {
    if (!vivo) return;
    est.pronto = false; est.mobs.clear(); lancados.clear(); est.praca = null;
    publicar({ estado: 'conectando' });
    const s = new WS(URL_JOGO, { headers: { Origin: 'https://pokeidle.io', 'User-Agent': agente } });
    ws = s;
    canal = sniper ? sniper.ligar(s) : s;
    s.addEventListener('open', () => {
      ultimaMsg = Date.now();
      enviar({ t: 'hello', nick: sessao.nick, token: sessao.token, delta: 1, dispositivo });
      timers = [
        setInterval(() => enviar({ t: 'ping' }), 10000),
        setInterval(() => { capturar(); reabastecer(); }, 1500),
        setInterval(() => { if (Date.now() - ultimaMsg > 35000) s.close(4000); }, 5000),
      ];
    });
    s.addEventListener('message', (ev) => { if (s === ws) receber(String(ev.data)); });
    s.addEventListener('error', () => {});
    s.addEventListener('close', (ev) => {
      if (s !== ws || !vivo) return;
      limpar();
      const outra = ev.code === 4001;
      publicar({ estado: outra ? 'conta aberta em outro lugar' : 'reconectando' });
      timers = [setTimeout(() => { limpar(); conectar(); }, outra ? 300000 : 15000)];
    });
  }

  return { conectar, status, configurar: (c) => sniper?.configurar(c), app: (d) => sniper?.app(d), definirRestock: (r) => { restock = r; }, parar() { vivo = false; sniper?.parar(); limpar(); try { ws?.close(1000); } catch { } } };
}

// O Windows corta a dica do ícone em 127 letras: usa o formato mais completo que couber.
function textoBandeja(lista) {
  const n = (v) => (v == null ? '?' : v >= 10000 ? `${Math.floor(v / 1000)}k` : String(v));
  const estado = (s) => (s.estado === 'conta aberta em outro lugar' ? 'em outro local' : s.estado);
  const formatos = [
    (s) => `Conta ${s.slot}: ${estado(s)} (${n(s.pokebolas)} bolas, ${n(s.pocoes)} poções)`,
    (s) => `Conta ${s.slot}: ${estado(s)} (${n(s.pokebolas)}b, ${n(s.pocoes)}p)`,
    (s) => `Conta ${s.slot}: ${estado(s)} (${n(s.pokebolas)}, ${n(s.pocoes)})`,
    (s) => `C${s.slot}: ${estado(s)} (${n(s.pokebolas)}b, ${n(s.pocoes)}p)`,
  ];
  const textos = formatos.map((f) => lista.map(f).join('\n'));
  return textos.find((t) => t.length <= 127) || textos.at(-1).slice(0, 127);
}

function setupFarm({ app, ipcMain, obterJanela, log, iconPath }) {
  // carregado só aqui: o processo do "Farm mínimo" usa este arquivo sem o Electron
  const { session, webContents, Tray, Menu, nativeImage } = require('electron');
  let lote = [];
  let contas = [];
  let tray = null;
  const cfgsSniper = {};
  const janela = () => { const j = obterJanela(); return j && !j.isDestroyed() ? j : null; };
  const telas = () => webContents.getAllWebContents().filter((wc) => !wc.isDestroyed() && wc.getType() === 'webview');
  const avisar = (s) => janela()?.webContents.send('farm:status', s);
  let relogio = null;
  const semTray = () => { clearInterval(relogio); tray?.destroy(); tray = null; };
  const parar = () => { contas.forEach((c) => c.parar()); contas = []; semTray(); };
  const restaurar = () => { semTray(); janela()?.show(); janela()?.focus(); }; // o farm continua
  const meu = (e) => e.sender === janela()?.webContents;
  let preparadas = [];

  // 1º: com os jogos ainda abertos, lê a sessão de cada conta (fica só em memória).
  ipcMain.handle('farm:preparar', async (e, restock) => {
    if (!meu(e)) return { ok: false };
    parar(); preparadas = [];
    for (const slot of Object.keys(restock || {})) {
      const particao = session.fromPartition(`persist:pokemultidle-slot-${Number(slot)}`);
      const wc = telas().find((w) => w.session === particao);
      if (!wc) continue;
      try {
        const [bruta, dispositivo] = await wc.executeJavaScript("[localStorage.getItem('sessao'), localStorage.getItem('id-dispositivo')]");
        const sessao = JSON.parse(bruta || 'null');
        if (sessao?.token && sessao?.nick) preparadas.push({ slot, sessao, dispositivo, restock: restock[slot], agente: wc.getUserAgent() });
      } catch (err) { log.warn(`farm: não li a sessão da conta ${slot}:`, err.message); }
    }
    return preparadas.length ? { ok: true, contas: preparadas.length } : { ok: false, erro: 'Nenhuma conta logada.' };
  });

  // 2º: a interface já tirou os webviews; espera sumirem para não haver duas sessões da mesma conta.
  ipcMain.handle('farm:conectar', async (e) => {
    if (!meu(e)) return { ok: false };
    lote = preparadas; preparadas = [];
    for (let i = 0; i < 25 && telas().length; i++) await new Promise((r) => setTimeout(r, 200));
    if (telas().length) return { ok: false, erro: 'Ainda há um jogo aberto (feche o Hunt e tente de novo).' };
    contas = lote.map((c) => criarConta({
      ...c, avisar, sniperCfg: cfgsSniper[c.slot],
      aoSniper: (ev) => janela()?.webContents.send('farm:sniper', { slot: c.slot, ev }),
    }));
    contas.forEach((c) => c.conectar());
    return { ok: true };
  });

  ipcMain.handle('farm:sniper', (e, slot, cfg) => {
    if (!meu(e)) return;
    cfgsSniper[slot] = cfg;
    contas.find((c) => String(c.status.slot) === String(slot))?.configurar(cfg);
  });

  const conta = (slot) => contas.find((c) => String(c.status.slot) === String(slot));
  // pedidos da loja e do mercado (RMT, venda automática): o mesmo leitor do jogo aberto atende
  ipcMain.handle('farm:jogo', (e, slot, d) => { if (meu(e) && ['loja', 'mercado'].includes(d?.tipo)) conta(slot)?.app(d); });
  ipcMain.handle('farm:restock', (e, slot, r) => { if (meu(e)) conta(slot)?.definirRestock(r); });

  // vale tanto saindo do jogo aberto (preparadas) quanto do Sem jogo (lote já conectado)
  ipcMain.handle('farm:minimo', async (e) => {
    if (!meu(e)) return { ok: false };
    const sessoes = preparadas.length ? preparadas : lote;
    if (!sessoes.length) return { ok: false, erro: 'Nenhuma conta logada.' };
    try {
      parar();
      await require('./farmMinimo').iniciar(app, sessoes);
    } catch (err) { log.warn('gasto mínimo:', err.message); return { ok: false, erro: 'Não consegui iniciar o processo.' }; }
    app.quit();
    return { ok: true };
  });

  ipcMain.handle('farm:bandeja', (e) => {
    if (!meu(e) || tray) return { ok: false };
    const icone = nativeImage.createFromPath(iconPath);
    if (icone.isEmpty()) { janela().minimize(); return { ok: true }; } // sem ícone não esconde: não daria para voltar
    tray = new Tray(icone.resize({ width: 16, height: 16 }));
    const dica = () => tray?.setToolTip(textoBandeja(contas.map((c) => c.status)) || 'Pokemultidle: Sem jogo');
    dica();
    relogio = setInterval(dica, 2000);
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Abrir o Pokemultidle', click: restaurar }]));
    tray.on('click', restaurar);
    janela().hide();
    return { ok: true };
  });

  ipcMain.handle('farm:parar', (e) => { if (meu(e)) parar(); return { ok: true }; });
  app.on('before-quit', parar);
}

module.exports = { setupFarm, criarConta, textoBandeja };

// Modo "Sem jogo": sem webviews, o processo principal fala direto com o jogo (captura + reabastecimento).

const URL_JOGO = 'wss://pokeidle.io';
const num = (v) => String(v).replace(/^[bi]/, '');

function criarConta({ slot, sessao, dispositivo, restock: _restock, agente, avisar, sniperCfg, aoSniper = () => {}, comSniper = true, WS = globalThis.WebSocket }) {
  const sniper = comSniper ? require('./sniperSemJogo').criarSniper(aoSniper) : null;
  if (sniperCfg) sniper?.configurar(sniperCfg);
  let canal = null; // envia pelo leitor do sniper
  let ws = null, vivo = true, timers = [], ultimaMsg = 0;
  const est = { items: {}, balls: {}, auto: {}, mobs: new Map(), praca: null, pronto: false };
  const lancados = new Set();
  // contagem por duas fontes (evento de batalha e campo/lista de Pokémon); vale a maior, sem somar em dobro
  const vistos = { abateEvento: 0, abateCampo: 0, capturaEvento: 0, capturaLista: 0 };
  const meusIds = new Set();
  let maiorId = 0;
  // contadores desde a entrada no Sem jogo, tirados da variação do inventário
  const total = { arremessos: 0, pocoesUsadas: 0 };
  const drops = {};
  const nomes = {};
  const shinys = new Set();
  const nomesBolas = {};
  const mons = new Map();
  const treinador = {};
  let ativoId = null, ouroInicial = null;
  let ajusteRelogio = 0; // relógio do servidor menos o do PC
  const status = { slot, nome: sessao.nick, xpH: null, xpTreinadorH: null, diag: { estado: [], eventos: {} }, estado: 'conectando', hunt: '', tipos: {}, eventos: {}, campos: 0, abates: 0, capturas: 0, arremessos: 0, pokebolas: null, pocoes: null, ouro: null, compras: 0, gemas: null, diamonds: null, abatesH: null, capturasH: null, shiny: 0, drops: [], bonus: {}, aviso: '' };
  const soma = (obj, ids) => ids.reduce((t, id) => t + (obj[id] || 0), 0);
  function publicar(patch) {
    Object.assign(status, patch);
    status.abates = Math.max(vistos.abateEvento, vistos.abateCampo);
    status.capturas = Math.max(vistos.capturaEvento, vistos.capturaLista);
    const ms = xp.desde ? Date.now() - xp.desde : 0;
    const porHora = (v) => (ms > 30000 ? Math.round(v * 3600000 / ms) : null);
    status.abatesH = porHora(status.abates);
    status.capturasH = porHora(status.capturas);
    status.shiny = shinys.size;
    status.drops = Object.entries(drops).sort((a, b) => b[1] - a[1]).map(([id, qtd]) => ({ nome: nomes[id] || `Item #${id}`, qtd }));
    if (est.pronto) {
      status.pokebolas = soma(est.balls, Object.keys(est.balls));
      status.pocoes = est.auto.potionIds ? soma(est.items, est.auto.potionIds.map(num)) : null;
    }
    avisar({ ...status });
  }
  const enviar = (m) => { if (ws && ws.readyState === 1) canal.send(JSON.stringify(m)); };

  function mesclar(alvo, novo, tipo, contar) {
    const pocoes = new Set((est.auto.potionIds || []).map(num));
    for (const [k, v] of Object.entries(novo || {})) {
      const id = num(k), q = Number(v);
      if (!Number.isFinite(q)) continue;
      const dif = q - (alvo[id] || 0);
      alvo[id] = q;
      // o inventário completo (welcome/cheio) é só a base: não conta como drop nem como uso
      if (!contar || !dif) continue;
      const pocao = tipo === 'item' && pocoes.has(id);
      if (tipo === 'bola') { if (dif < 0) total.arremessos -= dif; }
      else if (pocao) { if (dif < 0) total.pocoesUsadas -= dif; }
      else if (dif > 0) drops[id] = (drops[id] || 0) + dif;
    }
  }

  function aprenderNomes(lista) {
    for (const it of Object.values(lista || {})) {
      const nome = it?.nome || it?.name;
      if (it?.id != null && nome) nomes[num(it.id)] = String(nome);
    }
  }

  // Pede o PvP como a tela do jogo faz; sem resposta em 6 s, segue sem esses dados.
  let esperaPvp = null;
  function pedirPvp() {
    if (!ws || ws.readyState !== 1) return Promise.resolve(null);
    return new Promise((ok) => {
      esperaPvp?.(null);
      const limite = setTimeout(() => esperaPvp?.(null), 6000);
      esperaPvp = (r) => { clearTimeout(limite); esperaPvp = null; ok(r); };
      enviar({ t: 'pvp.info' });
    });
  }

  function resumirPvp(m) {
    const formacoes = m.formacoes || [];
    const mesmas = (f) => String(f.ids) === String(m.time) && Object.entries(f.casas || {}).every(([id, casa]) => m.casas?.[id] === casa);
    const emUso = m.rodizio?.on ? formacoes.find((f) => f.slot === m.rodizio.slot) : formacoes.find(mesmas);
    const historico = (m.historico || []).map((h) => ({ oponente: String(h.oponente), venci: !!h.venci, delta: Number(h.delta) || 0 }));
    return {
      rank: m.rank,
      historico,
      formacao: emUso ? { nome: emUso.nome, v: emUso.v, d: emUso.d } : null,
      rodizio: m.rodizio?.on ? String(m.rodizio.modo || 'ligado') : null,
    };
  }

  // Histórico do mercado da própria conta (os mesmos pedidos das telas de vendas e de compras do jogo). Só leitura.
  let esperaHist = null, filaHist = Promise.resolve(), seqHist = 100;
  function lerHistorico(m, tipoPedido) {
    const linhas = (Array.isArray(m.linhas) ? m.linhas : []).map((l) => {
      const compra = tipoPedido === 'compras';
      return {
        id: l.id, compra, descricao: String(l.descricao || ''), moeda: String(l.moeda || ''),
        bruto: Number(l.bruto) || 0, valor: Number(l.valor) || 0, em: Number(l.em) || 0,
        outro: String((compra ? l.vendedor : l.comprador) ?? ''),
      };
    });
    // diagnóstico: só nomes de campos e tipos, sem dados das linhas
    status.diag[tipoPedido === 'compras' ? 'historicoCompras' : 'historico'] = {
      campos: [...new Set((m.linhas || []).flatMap((l) => Object.keys(l)))],
      tipos: [...new Set((m.linhas || []).map((l) => String(l.tipo || '')))],
    };
    return { linhas, pagina: Number(m.pagina) || 0, porPagina: Number(m.porPagina) || 0, total: Number(m.total) || 0 };
  }

  // um pedido por vez; devolve null se o jogo não responder em 8 s
  function historico(pagina = 0, tipo = 'vendas') {
    const compras = tipo === 'compras';
    const n = Math.max(0, Math.floor(Number(pagina)) || 0);
    const pedir = () => new Promise((ok) => {
      if (!ws || ws.readyState !== 1) return ok(null);
      const fim = (r) => { clearTimeout(limite); esperaHist = null; ok(r); };
      const limite = setTimeout(() => fim(null), 8000);
      esperaHist = (m) => {
        const aba = String(m.aba || '');
        const certa = compras ? /compras/i.test(aba) : aba === 'historico';
        if (certa && (Number(m.pagina) || 0) === n) fim(lerHistorico(m, tipo));
      };
      enviar({ t: compras ? 'market.historicoCompras' : 'market.historico', pagina: n, seq: ++seqHist });
    });
    const resposta = filaHist.then(pedir);
    filaHist = resposta.catch(() => null);
    return resposta;
  }

  // Só é chamado no clique em "Detalhes": é aí que o PvP é pedido ao servidor.
  async function detalhes(comPvp = true) {
    const pvpInfo = comPvp ? await pedirPvp() : null;
    const inventario = Object.entries(est.items).filter(([, qtd]) => qtd > 0)
      .map(([id, qtd]) => ({ nome: nomes[id] || `Item #${id}`, qtd }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const bolas = Object.entries(est.balls).filter(([, qtd]) => qtd > 0)
      .map(([id, qtd]) => ({ nome: nomesBolas[id] || `Bola #${id}`, qtd }));
    const ativo = mons.get(ativoId);
    const sessaoAtual = {
      xpPokemon: xp.pokemon, xpTreinador: xp.treinador,
      ouro: ouroInicial == null || status.ouro == null ? null : status.ouro - ouroInicial,
    };
    const niveis = {
      treinador: progresso(treinador, status.xpTreinadorH),
      pokemon: ativo ? { nome: ativo.nome || '', shiny: !!ativo.shiny, ...progresso(ativo, status.xpH) } : null,
    };
    return { bolas, niveis, sessao: sessaoAtual, arremessos: total.arremessos, pocoesUsadas: total.pocoesUsadas, abates: status.abates, capturas: status.capturas, ouro: status.ouro, gemas: status.gemas, diamonds: status.diamonds, drops: status.drops, inventario, pvp: pvpInfo?.rank || status.pvp || null, pvpInfo };
  }

  // Bônus das lives: o jogo manda em estado.twitch / estado.kick se a conta está vinculada e quando
  // cada bônus acaba (hora do servidor). Guardamos já no relógio do PC.
  function lerBonus(e, completo) {
    if (Number(e.servidorAgora)) ajusteRelogio = Number(e.servidorAgora) - Date.now();
    const bonus = completo ? {} : { ...status.bonus };
    for (const p of ['twitch', 'kick']) {
      const info = e[p];
      if (!info || typeof info !== 'object') continue;
      const atual = { ...bonus[p] };
      if ('vinculado' in info) atual.vinculado = info.vinculado === true;
      if (Array.isArray(info.oficiais)) {
        atual.canais = info.oficiais.filter((o) => o && o.ativo !== false && (o.slug || o.login))
          .map((o) => { const slug = String(o.slug || o.login).toLowerCase(); return { slug, nome: String(o.nome || slug), aoVivo: !!o.aoVivo }; });
      }
      if ('pct' in info) atual.pct = Number(info.pct) || null;
      if ('bonus' in info) {
        atual.fim = {};
        for (const tipo of ['xp', 'captura', 'shiny']) {
          const fim = Number(info.bonus?.[tipo]) || 0;
          if (fim > 0) atual.fim[tipo] = fim - ajusteRelogio;
        }
      }
      bonus[p] = atual;
    }
    status.bonus = bonus;
  }

  // Nível do treinador e Pokémon em campo: o jogo manda a lista inteira em `pokemons`
  // e depois só o que mudou (`pkMud`) ou saiu (`pkFora`).
  function lerProgresso(e, completo) {
    for (const k of ['level', 'xp', 'xpNivel', 'xpProximo']) if (Number.isFinite(Number(e[k] ?? NaN))) treinador[k] = Number(e[k]);
    if (completo || Array.isArray(e.pokemons)) mons.clear();
    for (const lista of [e.pokemons, e.pkMud]) for (const p of Array.isArray(lista) ? lista : []) if (p?.id != null) mons.set(p.id, p);
    for (const id of Array.isArray(e.pkFora) ? e.pkFora : []) mons.delete(id);
    if ('activeId' in e) ativoId = e.activeId;
  }

  // Quanto falta para o próximo nível, no ritmo de XP atual.
  function progresso(p, xpH) {
    const xpAtual = Number(p?.xp), ini = Number(p?.xpNivel), prox = Number(p?.xpProximo);
    const ok = prox > ini && xpAtual >= ini;
    return {
      nivel: p?.level ?? null,
      pct: ok ? Math.min(100, Math.floor(((xpAtual - ini) * 100) / (prox - ini))) : null,
      horas: ok && xpH ? Math.max(0, prox - xpAtual) / xpH : null,
    };
  }

  // O welcome nem sempre traz o nome de tudo (ex.: itens 205 e 206): completa com a lista do jogo.
  async function carregarNomes() {
    if (WS !== globalThis.WebSocket) return;
    try {
      const r = await fetch('https://pokeidle.io/assets/items.json', { headers: { 'User-Agent': agente }, signal: AbortSignal.timeout(10000) });
      const { items } = await r.json();
      for (const it of Object.values(items || {})) {
        const nome = it?.name || it?.nome;
        if (it?.id != null && nome) nomes[num(it.id)] ??= String(nome);
      }
    } catch { /* fica "Item #id" */ }
  }
  carregarNomes();

  function campo(m) {
    if (m.t === 'campo.init') { est.mobs.clear(); lancados.clear(); est.praca = m.sl ?? (m.centro || m.casa ? true : null); }
    for (const b of m.mobs || []) {
      if (b.s == null) continue;
      const mob = { ...est.mobs.get(b.s) };
      const estavaMorto = mob.morto;
      if (b.x !== undefined) mob.morto = !!b.x;
      if (b.tr !== undefined) mob.treinador = !!b.tr;
      if (b.bn !== undefined) mob.boneco = !!b.bn;
      if (b.sh || b.shiny) shinys.add(b.s);
      status.diag.mob = [...new Set([...(status.diag.mob || []), ...Object.keys(b)])]; // só nomes de campos
      // o que já chega morto no campo.init não conta como abate
      if (m.t === 'campo' && mob.morto && !estavaMorto && !mob.boneco) vistos.abateCampo++;
      if (!mob.morto) lancados.delete(b.s);
      est.mobs.set(b.s, mob);
    }
    for (const s of m.fora || []) { est.mobs.delete(s); lancados.delete(s); }
    status.campos++;
    publicar();
  }

  // O servidor manda os eventos de combate em `ev`, com o nome em `k` (ou `t`).
  // XP/h: só os eventos "morte" contam (o "xpshare" é XP de outros Pokémon e inflaria o número)
  const xp = { desde: null, pokemon: 0, treinador: 0 };
  function medirXp(ev) {
    xp.desde ??= Date.now();
    status.desde = xp.desde; // início do farm, para o tempo no console
    if (ev && (ev.k || ev.t) === 'morte') {
      xp.pokemon += Math.max(0, Number(ev.xpPokemon ?? ev.xp) || 0);
      xp.treinador += Math.max(0, Number(ev.xpTreinador) || 0);
    }
    const ms = Date.now() - xp.desde;
    const porHora = (total) => (total && ms > 30000 ? Math.round(total * 3600000 / ms) : null);
    status.xpH = porHora(xp.pokemon);
    status.xpTreinadorH = porHora(xp.treinador);
  }

  function batalha(m) {
    for (const ev of Array.isArray(m.ev) ? m.ev : []) {
      const tipo = String(ev?.k || ev?.t || '');
      if (!tipo) continue;
      medirXp(ev);
      status.diag.eventos[tipo] = Object.keys(ev); // só nomes de campos, para diagnóstico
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

  // amostra do PvP para o diagnóstico: listas cortadas em 2 itens e campos sensíveis de fora
  function amostra(v, prof = 0) {
    if (typeof v === 'string') return v.slice(0, 40);
    if (!v || typeof v !== 'object') return v;
    if (prof > 5) return '…';
    if (Array.isArray(v)) return [`${v.length} itens`, ...v.slice(0, 2).map((x) => amostra(x, prof + 1))];
    return Object.fromEntries(Object.entries(v).filter(([k]) => !/token|senha|email|kyc|cpf/i.test(k)).slice(0, 40).map(([k, x]) => [k, amostra(x, prof + 1)]));
  }

  function receber(texto) {
    ultimaMsg = Date.now();
    let m; try { m = JSON.parse(texto); } catch { return; }
    // diagnóstico: quantas mensagens de cada tipo o servidor mandou
    if (m.t) status.tipos[m.t] = (status.tipos[m.t] || 0) + 1;
    if (m.t === 'campo' || m.t === 'campo.init') return campo(m);
    if (m.t === 'batalha') return batalha(m);
    if (m.t === 'pvp') status.diag.pvp = { ...status.diag.pvp, [String(m.aba || m.acao || m.k || 'msg')]: amostra(m) };
    if (m.estado?.pvp) status.pvp = { ...status.pvp, ...m.estado.pvp };
    if (m.estado?.pvp) status.diag.pvpConta = amostra(m.estado.pvp);
    if (m.t === 'welcome') { status.diag.welcome = Object.keys(m); } // só nomes de campos (para achar o PvP)
    if (m.t === 'welcome') { aprenderNomes(m.itensNossos); aprenderNomes(m.mercado?.catalogo); }
    for (const b of Array.isArray(m.catalogoBolas) ? m.catalogoBolas : []) if (b?.id != null) nomesBolas[num(b.id)] = String(b.nome || b.name);
    if (m.t === 'pvp' && m.rank && m.historico) esperaPvp?.(resumirPvp(m));
    if (m.t === 'market') esperaHist?.(m);
    // só o que é da própria conta: chat e mercado trazem Pokémon de outros jogadores
    if (m.t === 'welcome') { pokemons(m, true); maiorId = [...meusIds].reduce((a, b) => Math.max(a, b), 0); }
    else if (m.estado) pokemons(m.estado, false);
    const e = m.estado;
    if (!e) return publicar();
    status.diag.estado = [...new Set([...status.diag.estado, ...Object.keys(e)])];
    lerBonus(e, m.t === 'welcome' || !!e.cheio);
    lerProgresso(e, m.t === 'welcome' || !!e.cheio);
    medirXp();
    const gemas = e.gemas ?? e.orbs ?? e.eu?.gemas ?? e.eu?.orbs;
    if (Number.isFinite(Number(gemas ?? NaN))) status.gemas = Number(gemas);
    if (Number.isFinite(Number(e.diamonds ?? NaN))) status.diamonds = Number(e.diamonds);
    if (Number.isFinite(Number(e.gold ?? NaN))) status.ouro = Number(e.gold);
    ouroInicial ??= status.ouro;
    if (e.huntSlug !== undefined) est.hunt = e.huntSlug;
    if (e.noCentro !== undefined) est.centro = !!e.noCentro;
    if (e.cheio || m.t === 'welcome') { est.items = {}; est.balls = {}; }
    const contar = est.pronto && !e.cheio && m.t !== 'welcome';
    Object.assign(est.auto, e.automation);
    mesclar(est.items, e.items, 'item', contar);
    mesclar(est.balls, e.balls, 'bola', contar);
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

  // "reconnect" do modo Node: derruba a conexão atual e abre outra. O ws vira null antes do
  // close, para o evento da conexão velha não agendar uma segunda reconexão.
  function reconectar() {
    if (!vivo || status.estado === 'conectando' && !ws) return false; // ainda nem conectou, ou já está reconectando
    limpar();
    const velho = ws;
    ws = null;
    try { velho?.close(1000); } catch { }
    est.pronto = false;
    publicar({ estado: 'conectando', aviso: '' });
    timers = [setTimeout(conectar, 1000)]; // tempo para o servidor soltar a sessão antiga
    return true;
  }

  function zerar() {
    if (xp.desde) xp.desde = Date.now();
    status.desde = xp.desde;
    xp.pokemon = xp.treinador = 0;
    status.xpH = status.xpTreinadorH = null;
    for (const k of Object.keys(vistos)) vistos[k] = 0;
    for (const k of Object.keys(total)) total[k] = 0;
    for (const k of Object.keys(drops)) delete drops[k];
    shinys.clear();
    ouroInicial = status.ouro;
    publicar();
  }

  return { conectar, reconectar, zerar, status, detalhes, historico, configurar: (c) => sniper?.configurar(c), app: (d) => sniper?.app(d), definirRestock: (r) => { _restock = r; }, parar() { vivo = false; sniper?.parar(); limpar(); try { ws?.close(1000); } catch { } } };
}

// Dica do ícone na bandeja: "Pokemultidle", uma linha por conta e o consumo embaixo.
// O Windows corta em 127 caracteres: os nomes encurtam para o consumo sempre aparecer.
function textoBandeja(lista, uso) {
  const ram = uso && `RAM ${uso.mb >= 1000 ? `${(uso.mb / 1000).toFixed(1).replace('.', ',')} GB` : `${uso.mb} MB`}${uso.cpu == null ? '' : ` · CPU ${uso.cpu}%`}`;
  const montar = (max) => ['⚡Pokemultidle', ...lista.map((s) => {
    const bola = s.estado === 'farmando' ? '🟢' : /conectando/.test(s.estado) ? '🟡' : '🔴';
    const estado = s.estado === 'conta aberta em outro lugar' ? 'em outro PC' : s.estado;
    return `${bola} ${String(s.nome || s.slot).slice(0, max)} | ${estado}`;
  }), ...(ram ? [ram] : [])].join('\n');
  let max = 12;
  while (max > 4 && montar(max).length > 127) max--;
  return montar(max).slice(0, 127);
}

module.exports = { criarConta, textoBandeja };

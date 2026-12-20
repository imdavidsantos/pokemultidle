// Roda DENTRO de cada conta (webview), antes do jogo carregar, a cada página/navegação.
// 1) Leitor do WebSocket do jogo + compra automática (sniper)
// 2) Controle de volume para WebAudio e <audio>/<video>

const { ipcRenderer, webFrame } = require('electron');

// ====================== SNIPER (leitor do jogo + compra automática) ======================
function dentroDaPagina() {
  const WS = window.WebSocket;
  const originalSend = WS.prototype.send;
  const emitir = (tipo, dados) => window.postMessage({ source: 'PM_TAP', tipo, dados }, '*');

  // MODO DESCOBERTA: manda ao app o que o PRÓPRIO jogo envia ao servidor.
  const CAPTURA = false;   // ativar para ativar o modo descoberta.
  const tiposCapturados = {};
  let ultimaSaidaEm = 0;   // última mensagem enviada pelo jogo que não seja ping (abre uma janela para logar as respostas)
  const resumir = (bruto) => {
    if (typeof bruto === 'string') return bruto;
    try {
      if (bruto instanceof ArrayBuffer || ArrayBuffer.isView(bruto)) {
        const u8 = bruto instanceof ArrayBuffer ? new Uint8Array(bruto) : new Uint8Array(bruto.buffer, bruto.byteOffset, bruto.byteLength);
        return `[binário ${u8.length} bytes] ` + Array.from(u8.slice(0, 120)).map((b) => b.toString(16).padStart(2, '0')).join(' ');
      }
      if (typeof Blob !== 'undefined' && bruto instanceof Blob) return `[blob ${bruto.size} bytes]`;
    } catch (_) { /* ignora */ }
    return `[${typeof bruto}]`;
  };
  const capturar = (dir, bruto) => {
    if (!CAPTURA) return;
    const msg = resumir(bruto);
    if (dir === 'saida' && !/^\s*\{\s*"t"\s*:\s*"ping"/.test(msg)) ultimaSaidaEm = Date.now();
    emitir('captura', { dir, t: Date.now(), msg: msg.slice(0, 6000) });
  };
  // o pedido também pode ir por HTTP (fetch / XMLHttpRequest), que o hook do WebSocket não vê
  if (CAPTURA) {
    try {
      const fetchOriginal = window.fetch;
      window.fetch = function (entrada, opcoes) {
        try { capturar('http', `fetch ${(opcoes && opcoes.method) || 'GET'} ${typeof entrada === 'string' ? entrada : (entrada && entrada.url)} ${opcoes && typeof opcoes.body === 'string' ? opcoes.body.slice(0, 2000) : ''}`); } catch (_) { /* ignora */ }
        return fetchOriginal.apply(this, arguments);
      };
      const xhrAbrir = XMLHttpRequest.prototype.open;
      const xhrEnviar = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (metodo, url) { this.__pmReq = `${metodo} ${url}`; return xhrAbrir.apply(this, arguments); };
      XMLHttpRequest.prototype.send = function (corpo) { try { capturar('http', `xhr ${this.__pmReq} ${typeof corpo === 'string' ? corpo.slice(0, 2000) : ''}`); } catch (_) { /* ignora */ } return xhrEnviar.apply(this, arguments); };
    } catch (_) { /* segue sem o hook HTTP */ }
  }

  let cfg = { enabled: false, dryRun: true, rules: [], global: {} };
  let jogoWs = null;
  const saldo = { gold: -1, gemas: -1, diamonds: -1 };
  const doPacote = { gold: false, gemas: false, diamonds: false };   // o pacote já trouxe este saldo? (senão lê da tela)
  let desvio = 0;                       // Date.now() - servidorAgora
  const agoraSrv = () => Date.now() - desvio;
  const catalogo = {};                  // itemId -> { id, name, cat, neg } (aprendido do jogo)
  const bloqueado = {};                 // idOferta -> ignorar até (ms)
  const timers = {};                    // idOferta -> [timeouts]
  const confirmada = {};                // idOferta -> true (o servidor confirmou a compra)
  const compras = {};                   // idOferta -> compra do sniper em andamento: { id, qtd, chave, dados, enviadoEm, veredito }
  const reservado = {};                 // chave da regra -> unidades de compras em andamento (só viram "usado" quando o servidor CONFIRMA)
  const usado = {};                     // chave da regra -> unidades realmente compradas (confirmadas)
  const zerouEm = {};                   // chave da regra -> último carimbo "zerarEm" aplicado
  let ultimoSaldo = '';
  let ultimoSaldoEm = 0;
  let ultimoParceiros = '';             // resumo da última lista de canais parceiros (Kick) enviada ao app
  let ultimoParceirosTwitch = '';       // idem para os canais parceiros da Twitch

  const ehOuro = (m) => ['gold', 'coins', 'coin'].includes(m);
  const ehGema = (m) => ['orb', 'orbs', 'gemas', 'gema', 'gems'].includes(m);
  const log = (status, dados) => emitir('log', Object.assign({ t: Date.now(), status }, dados));

  // Fila dos pedidos de leitura do mercado enviados ao jogo. O jogo responde com pacotes "market" sem dizer a qual pedido
  // pertencem, então guardamos QUEM pediu ('sniper' ou 'rmt') e casamos cada resposta com o pedido mais antigo do mesmo tipo.
  // Assim a resposta do sniper não vai para a aba RMT e a resposta do RMT não vai para o sniper.
  const TIPO_PEDIDO_MERCADO = { 'market.itens': 'itens', 'market.item': 'item', 'market.especies': 'especies', 'market.listar': 'listar', 'market.historicoGlobal': 'historico' };
  const VALIDADE_PEDIDO = 6000;           // pedido sem resposta depois disso é descartado (resposta perdida não desalinha a fila)
  const VALIDADE_PEDIDO_RMT = 20000;      // o painel RMT pede uma página por vez e o servidor demora: espera mais pela resposta
  const pedidosMercado = [];              // { tipo, origem, itemId, t }

  function enviar(obj, origem) {
    if (!jogoWs || jogoWs.readyState !== 1) return false;
    try {
      originalSend.call(jogoWs, JSON.stringify(obj));
      const tipo = obj && TIPO_PEDIDO_MERCADO[obj.t];
      if (tipo) {
        pedidosMercado.push({ tipo, origem: origem || 'sniper', itemId: Number(obj.itemId) || 0, moeda: String(obj.moeda == null ? '' : obj.moeda), pagina: Number(obj.pagina) || 0, t: Date.now() });
        if (pedidosMercado.length > 60) pedidosMercado.splice(0, pedidosMercado.length - 60);
      }
      return true;
    } catch (_) { return false; }
  }

  // ---------- limite de mensagens ("Devagar aí") ----------
  // Quando o jogo reclama de mensagens demais, ele passa a ignorar pedidos, inclusive as COMPRAS do sniper.
  // Então, ao ver o aviso, as VARREDURAS (market.itens / listar / item) pausam e deixam a conexão livre; compras nunca são seguradas.
  // A pausa começa curta e dobra se o aviso voltar logo, e zera sozinha depois de um tempo sem aviso.
  const PAUSA_INICIAL = 5000;
  const PAUSA_MAX = 30000;
  const REINICIO_PAUSA = 60000;
  let pausaAte = 0;                    // varreduras pausadas até (ms)
  let pausaMs = 0;
  let ultimoAviso = 0;
  const varrendo = () => Date.now() >= pausaAte;
  function limiteAtingido(texto) {
    const agora = Date.now();
    if (agora < pausaAte) return;      // o mesmo aviso costuma chegar em mais de um pacote: conta uma vez só
    pausaMs = agora - ultimoAviso < REINICIO_PAUSA ? Math.min(pausaMs * 2, PAUSA_MAX) : PAUSA_INICIAL;
    ultimoAviso = agora;
    pausaAte = agora + pausaMs;
    log('DEVAGAR', { detalhe: 'o jogo pediu para ir mais devagar: varreduras pausadas por ' + Math.round(pausaMs / 1000) + ' s (as compras continuam)', aviso: String(texto).slice(0, 120) });
  }

  // ---------- Meus anúncios (painel RMT) ----------
  // O pedido que lista os anúncios da PRÓPRIA conta é o que o jogo manda ao abrir a aba "Meus anúncios".
  // Em vez de adivinhar o formato, aprendemos: quando o jogo manda uma mensagem do mercado com `meus`, guardamos uma cópia
  // e o painel passa a repeti-la (só leitura). Enquanto não aprendeu, o painel pede para abrir "Meus anúncios" no jogo uma vez.
  let pedidoMeus = { t: 'market.meus' };   // pedido que o jogo manda ao abrir "Meus anúncios" (visto no captura): fixo, não precisa aprender
  let buscouMeus = false;       // já pediu a lista pelo menos uma vez nesta sessão do jogo?
  let timerMeus = 0;
  const enviosJogo = [];        // últimos pedidos do mercado que o PRÓPRIO jogo mandou: { o, t } (não inclui os do app)
  const aceitarPedidoMeus = (o) => !!o && typeof o === 'object' && typeof o.t === 'string' && o.t.indexOf('market.') === 0 && o.t !== 'market.comprar'
    && (o.aba === 'meus' || /meus/i.test(o.t));
  // Pedidos do mercado que só LEEM (não mudam meus anúncios); qualquer outro `market.*` que o jogo mandar (anunciar, cancelar, editar…) conta como mudança
  const SO_LEITURA = /(fav|hist|especies|itens?\b|listar|comprar|meus|cancelado|catalogo)/i;
  function agendarMeus(ms) {   // junta vários gatilhos seguidos num pedido só
    clearTimeout(timerMeus);
    timerMeus = setTimeout(() => { if (varrendo()) pedirMeus(); }, ms);
  }
  function aprenderPedidoMeus(bruto) {
    if (typeof bruto !== 'string' || bruto.length > 6000 || bruto.indexOf('"market.') < 0) return;
    let o;
    try { o = JSON.parse(bruto); } catch (_) { return; }
    if (!o || typeof o.t !== 'string' || o.t.indexOf('market.') !== 0) return;
    if (o.t !== 'market.comprar') { enviosJogo.push({ o, t: Date.now() }); if (enviosJogo.length > 8) enviosJogo.shift(); }
    if (aceitarPedidoMeus(o)) {
      const novo = JSON.stringify(o);
      if (!pedidoMeus || JSON.stringify(pedidoMeus) !== novo) { pedidoMeus = o; emitir('mercadoMeusPedido', { aprendido: true, pedido: o }); }
      return;
    }
    if (!SO_LEITURA.test(o.t)) { agendarMeus(1500); }   // o jogo anunciou/cancelou/editou algo: relê meus anúncios logo depois
  }
  // Plano B, sem depender do nome do pedido: a resposta com aba 'meus' chegou, então o último pedido do mercado que o jogo
  // mandou um instante antes é o que lista os meus anúncios.
  function aprenderPelaResposta() {
    if (pedidoMeus) return;
    const agora = Date.now();
    for (let i = enviosJogo.length - 1; i >= 0; i--) {
      if (agora - enviosJogo[i].t > 6000) break;
      pedidoMeus = enviosJogo[i].o;
      emitir('mercadoMeusPedido', { aprendido: true, pedido: pedidoMeus });
      return;
    }
  }
  // O app guarda o pedido aprendido (vale para todas as contas e para as próximas aberturas) e entrega aqui
  function definirPedidoMeus(o) {
    if (pedidoMeus || !aceitarPedidoMeus(o)) return;
    pedidoMeus = o;
    emitir('mercadoMeusPedido', { aprendido: true });
    if (!buscouMeus) agendarMeus(1500);
  }
  // Repete o pedido aprendido. Não passa pela fila do sniper/RMT (a resposta tem aba 'meus' e vai direto ao painel).
  function pedirMeus(daqui) {
    if (!pedidoMeus && aceitarPedidoMeus(daqui)) definirPedidoMeus(daqui);
    if (!jogoWs || jogoWs.readyState !== 1) return emitir('mercadoMeusPedido', { aprendido: !!pedidoMeus, erro: 'Sem conexão com o jogo.' });
    if (!pedidoMeus) return emitir('mercadoMeusPedido', { aprendido: false });
    buscouMeus = true;
    try { originalSend.call(jogoWs, JSON.stringify(pedidoMeus)); } catch (_) { /* socket fechou */ }
  }
  function encaminharMeus(p) {
    const bruto = [].concat(Array.isArray(p.anuncios) ? p.anuncios : [], Array.isArray(p.linhas) ? p.linhas : [], Array.isArray(p.meus) ? p.meus : [], Array.isArray(p.itens) ? p.itens : []);
    emitir('mercadoMeus', {
      total: Number(p.total) || bruto.length, pagina: Number(p.pagina) || 0, porPagina: Number(p.porPagina) || 0,
      linhas: bruto.slice(0, 200).map((l) => ({
        id: l.id, vendedor: l.vendedor, preco: l.preco, moeda: l.moeda, qtd: l.qtd, estado: l.estado, compravelEm: l.compravelEm,
        criadoEm: l.criadoEm || l.em || l.criado || null, expiraEm: l.expiraEm || l.expira || null,
        campos: achatar(l, '', 0, {}),
      })),
    });
  }

  // ---------- Histórico de vendas da PRÓPRIA conta (painel RMT, vista "Vendas") ----------
  // Pedido que o jogo manda ao abrir a aba Histórico (visto no captura): { t: 'market.historico', pagina, seq }.
  // A resposta vem com aba 'historico': { total, pagina, porPagina, linhas: [{ id, descricao, moeda, valor (líquido), bruto, comprador, em, tipo, ficha }] }.
  // Não passa pela fila do sniper/RMT: a resposta é identificada pela aba e vai direto ao painel (só leitura).
  let seqVendas = 100;
  function pedirVendas(pagina) {
    if (!jogoWs || jogoWs.readyState !== 1) return emitir('mercadoVendas', { erro: 'Sem conexão com o jogo.', linhas: [], pagina: 0 });
    if (!varrendo()) return;   // o jogo pediu "Devagar aí": não soma pedidos agora
    try { originalSend.call(jogoWs, JSON.stringify({ t: 'market.historico', pagina: Math.max(0, Math.floor(Number(pagina)) || 0), seq: ++seqVendas })); } catch (_) { /* socket fechou */ }
  }
  function encaminharVendas(p) {
    emitir('mercadoVendas', {
      total: Number(p.total) || 0, pagina: Number(p.pagina) || 0, porPagina: Number(p.porPagina) || 0,
      linhas: (Array.isArray(p.linhas) ? p.linhas : []).slice(0, 100).map((l) => ({
        id: l.id, descricao: String(l.descricao || ''), moeda: String(l.moeda || ''), valor: Number(l.valor) || 0, bruto: Number(l.bruto) || 0,
        comprador: l.comprador, em: Number(l.em) || 0, tipo: String(l.tipo || ''),
        ficha: l.ficha ? { nome: l.ficha.nome, level: l.ficha.level, nota: l.ficha.nota, potencia: l.ficha.potencia, shiny: !!l.ficha.shiny, ivTotal: l.ficha.ivTotal } : null,
      })),
    });
  }

  // ---------- Meus Pokémon (aba Pokémon do Anunciar) ----------
  // O jogo já manda os Pokémon da conta em algum pacote (welcome/estado/tela da box). Em vez de depender do nome do pacote,
  // procura em qualquer pacote (menos market e batalha, que trazem Pokémon de OUTROS) uma lista de objetos com cara de Pokémon:
  // { id, speciesId, ivs, nota|level… } (a mesma "ficha" que o mercado mostra). Junta por id e avisa o app quando muda.
  const meusPokes = new Map();   // id -> Pokémon enxuto
  let timerPokes = 0;
  let querPokes = false;   // o app só quer a lista enquanto a aba "Anunciar Pokémon" está aberta (a lista segue sendo mantida aqui)
  let sujoPokes = false;   // a lista mudou desde o último envio ao app
  const ehPoke = (o) => !!o && typeof o === 'object' && !Array.isArray(o) && Number(o.id) > 0 && o.speciesId != null && !!o.ivs && typeof o.ivs === 'object' && (o.nota != null || o.level != null || o.nivel != null);
  function acharListasPokemon(obj, prof, saida) {
    if (!obj || typeof obj !== 'object' || prof > 4) return;
    if (Array.isArray(obj)) {
      const a = obj[0];
      if (!a || typeof a !== 'object') return;
      if (ehPoke(a)) { saida.push(obj); return; }
      if (ehPoke(a.ficha)) { saida.push(obj.map((x) => x && x.ficha)); return; }
      if (ehPoke(a.pokemon)) { saida.push(obj.map((x) => x && x.pokemon)); return; }
      return;
    }
    let primeiro;   // mapa id -> Pokémon: olha só o primeiro valor, sem copiar o objeto inteiro
    for (const k in obj) { primeiro = obj[k]; break; }
    if (primeiro !== undefined && ehPoke(primeiro)) { saida.push(Object.values(obj)); return; }
    for (const k of Object.keys(obj)) acharListasPokemon(obj[k], prof + 1, saida);
  }
  const enxutoPoke = (o) => ({
    id: Number(o.id), speciesId: Number(o.speciesId), nome: String(o.nome || o.name || '?'), apelido: o.apelido || null,
    level: Number(o.level != null ? o.level : o.nivel) || 0, nota: o.nota == null ? null : Number(o.nota),
    potencia: Number(o.potencia) || 1, shiny: !!o.shiny, ivTotal: Number(o.ivTotal) || 0, quality: o.quality == null ? null : Number(o.quality),
    tipos: Array.isArray(o.tipos) ? o.tipos.slice(0, 2) : [],
    noTime: Number(o.slot) > 0,   // no time: o jogo manda `slot` (1..6) só nos Pokémon do time
  });
  // igual = nada que o painel mostra mudou (hp/xp não entram no enxutoPoke, então não contam)
  const pokeIgual = (a, b) => a.nome === b.nome && a.apelido === b.apelido && a.level === b.level && a.nota === b.nota
    && a.potencia === b.potencia && a.shiny === b.shiny && a.ivTotal === b.ivTotal && a.quality === b.quality
    && a.noTime === b.noTime && a.speciesId === b.speciesId;
  // Só manda a lista inteira ao app quando alguém quer (aba aberta) E ela mudou de verdade.
  function avisarPokemons() {
    if (!querPokes || !sujoPokes) return;
    clearTimeout(timerPokes);
    timerPokes = setTimeout(() => {
      sujoPokes = false;
      emitir('mercadoMeusPokemons', { lista: Array.from(meusPokes.values()) });
    }, 400);
  }
  function detectarPokemons(p) {
    if (!p || p.t === 'market' || p.t === 'batalha') return;
    const listas = [];
    acharListasPokemon(p, 0, listas);
    if (!listas.length) return;
    const est = p.estado || (p.payload && p.payload.estado) || null;
    if (p.t === 'welcome' || (est && est.cheio)) { if (meusPokes.size) sujoPokes = true; meusPokes.clear(); }   // pacote completo: recomeça a lista
    for (const lista of listas) {
      for (const o of lista) {
        if (!ehPoke(o)) continue;
        const novo = enxutoPoke(o);
        const ant = meusPokes.get(novo.id);
        if (!ant || !pokeIgual(ant, novo)) { meusPokes.set(novo.id, novo); sujoPokes = true; }
      }
    }
    avisarPokemons();
  }
  // Anunciar Pokémon (capturado no jogo): { t: 'market.criar', tipo: 'pokemon', pokemonId, casaId: null, bicicletaId: null, qtd: 1, preco, moeda, dias: 1, dm: true }
  function anunciarPokemon(d) {
    const reqId = String(d.reqId || '');
    if (!reqId) return;
    const pokemonId = Math.floor(Number(d.pokemonId));
    const preco = Math.floor(Number(d.preco));
    const moeda = d.moeda === 'orb' ? 'orb' : 'gold';
    if (!(pokemonId > 0) || !(preco > 0)) return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'Pokémon ou preço inválidos.' });
    if (!enviar({ t: 'market.criar', tipo: 'pokemon', pokemonId, casaId: null, bicicletaId: null, qtd: 1, preco, moeda, dias: 1, dm: true }, 'rmt')) return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'Sem conexão com o jogo.' });
    responderApp(reqId, { ok: true });
    if (meusPokes.delete(pokemonId)) sujoPokes = true;   // saiu da box: tira da lista já
    avisarPokemons();
    agendarMeus(1500);
  }

  // ---------- leitura do WebSocket ----------
  let totalPacotes = 0;
  const tiposVistos = {};
  let ultimoTrafego = 0;
  // diagnóstico: quantos pacotes chegam e de quais tipos (o app mostra isso no painel)
  function contar(p) {
    totalPacotes++;
    const t = typeof p.t === 'string' ? p.t : '(sem t)';
    if (!tiposVistos[t] && Object.keys(tiposVistos).length < 15) tiposVistos[t] = true;
    const agora = Date.now();
    if (agora - ultimoTrafego > 2000) {
      ultimoTrafego = agora;
      emitir('trafego', { total: totalPacotes, tipos: Object.keys(tiposVistos) });
    }
  }

  function observar(sock) {
    if (sock.__pmTap) return;
    sock.__pmTap = true;
    sock.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string') return;
      if (ev.data.length < 2000 && /devagar/i.test(ev.data)) limiteAtingido(ev.data);   // aviso de mensagens demais (pacote curto)
      let p;
      try { p = JSON.parse(ev.data); } catch (_) { return; }
      if (!p || typeof p !== 'object') return;
      contar(p);
      if (CAPTURA) {
        const tp = typeof p.t === 'string' ? p.t : '(sem t)';
        // para qualquer pacote que cite twitch/kick/parceiro/streamer/canal:
        // const interessa = /twitch|kick|parceir|partner|streamer|live|canal|canais|b[oô]nus|bonus/i.test(tp + ' ' + ev.data.slice(0, 6000))
        //   && !/^market\./.test(tp);
        // para loja:
        // const interessa = /loja|shop|store|inv|bag|compr|buy/i.test(tp) && !/^market\./.test(tp);
        const interessa = false;   // troque por uma das condições comentadas acima para filtrar o que capturar
        // além do 1º pacote de cada tipo: loga TUDO que chega até 1,5 s depois de o jogo mandar algo (menos ping/pong), que é a resposta do pedido
        const resposta = Date.now() - ultimaSaidaEm < 1500 && tp !== 'pong' && tp !== 'ping';
        if (!tiposCapturados[tp] || interessa || resposta) { tiposCapturados[tp] = true; capturar('entrada', ev.data); }
      }
      // o socket do jogo é o que recebe welcome/estado (evita enviar para outro socket da página)
      if (p.t === 'welcome' || p.t === 'estado' || p.estado) {
        if (jogoWs !== sock) {
          jogoWs = sock;
          emitir('conectado', { url: String(sock.url || '') });
        }
      }
      try {
        processar(p);
      } catch (err) {
        emitir('erro', { etapa: 'processar', msg: String((err && err.message) || err) });
      }
    });
  }

  try {
    window.WebSocket = function (...args) {
      const sock = new WS(...args);
      observar(sock);
      return sock;
    };
    window.WebSocket.prototype = WS.prototype;
    Object.assign(window.WebSocket, { CONNECTING: WS.CONNECTING, OPEN: WS.OPEN, CLOSING: WS.CLOSING, CLOSED: WS.CLOSED });
  } catch (_) { /* segue com o hook do send */ }
  // reserva: pega sockets que já existiam antes do hook
  WS.prototype.send = function (...a) { observar(this); capturar('saida', a[0]); aprenderPedidoMeus(a[0]); return originalSend.apply(this, a); };

  // ---------- saldo ----------
  const numero = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : null);
  let huntAtual;
  let saldoPendente = 0;
  function avisarSaldo(huntSlug) {
    if (huntSlug !== undefined) huntAtual = huntSlug;
    const resumo = JSON.stringify([saldo.gold, saldo.gemas, saldo.diamonds, huntAtual]);
    if (resumo === ultimoSaldo) return;
    const espera = 2000 - (Date.now() - ultimoSaldoEm);
    if (espera > 0) {                       // no máximo 1 aviso a cada 2 s; a mudança sai quando a janela fecha
      if (!saldoPendente) saldoPendente = setTimeout(() => { saldoPendente = 0; avisarSaldo(); }, espera + 10);
      return;
    }
    ultimoSaldo = resumo;
    ultimoSaldoEm = Date.now();
    emitir('saldo', { gold: saldo.gold, gemas: saldo.gemas, diamonds: saldo.diamonds, huntSlug: huntAtual });
  }
  function lerTela(id) {
    try {
      const el = document.getElementById(id);
      const limpo = el && el.textContent ? el.textContent.replace(/[^\d]/g, '') : '';
      return limpo ? parseInt(limpo, 10) : null;
    } catch (_) { return null; }
  }
  // se o pacote não trouxe o saldo, lê o número mostrado no topo do jogo
  function atualizarSaldoDaTela() {
    if (!doPacote.gold) { const v = lerTela('tr-gold'); if (v !== null) saldo.gold = v; }
    if (!doPacote.gemas) { const v = lerTela('tr-gemas'); if (v !== null) saldo.gemas = v; }
    if (!doPacote.diamonds) { const v = lerTela('tr-diamantes'); if (v !== null) saldo.diamonds = v; }
    avisarSaldo();
  }

  // ---------- catálogo de itens (nome <-> id) ----------
  let catalogoTimer = 0;
  let baseCarregada = false;
  function agendarCatalogo() {
    clearTimeout(catalogoTimer);
    catalogoTimer = setTimeout(() => {
      emitir('catalogo', { itens: Object.keys(catalogo).map((k) => catalogo[k]) });
    }, 1500);
  }
  // Acha a imagem de um item sem depender do nome do campo: tenta os nomes comuns e,
  // se não achar, pega qualquer texto que termine em .png/.webp/.gif/.svg/.jpg (também 1 nível dentro de objetos).
  const EXT_IMG = /\.(png|webp|gif|svg|jpe?g)(\?.*)?$/i;
  const CAMPOS_IMG = ['ico', 'icon', 'icone', 'ícone', 'img', 'image', 'imagem', 'sprite', 'src', 'url', 'arquivo', 'file'];
  // O jogo escreve o ícone como "img:/img/itens/casa-comum.png" (prefixo "img:"): tira o prefixo antes de resolver.
  const urlAbsoluta = (v) => { try { return new URL(String(v).replace(/^img:/i, ''), location.origin).href; } catch (e) { return null; } };
  function acharIcone(it) {
    for (const k of CAMPOS_IMG) {
      if (typeof it[k] === 'string' && EXT_IMG.test(it[k])) return urlAbsoluta(it[k]);
    }
    for (const k of Object.keys(it)) {
      const v = it[k];
      if (typeof v === 'string' && EXT_IMG.test(v)) return urlAbsoluta(v);   // vale também o "img:..." do jogo
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const k2 of Object.keys(v)) if (typeof v[k2] === 'string' && EXT_IMG.test(v[k2])) return urlAbsoluta(v[k2]);
      }
    }
    return null;
  }
  let exemploLogado = false;
  function aprender(lista, negociavel) {
    if (!Array.isArray(lista)) return;
    let mudou = false;
    if (!exemploLogado && lista.length && lista[0] && typeof lista[0] === 'object') {
      exemploLogado = true;   // 1 exemplo no console (F12) para conferir de onde vem o ícone
      console.log('[sniper] exemplo de item do jogo:', JSON.stringify(lista[0]).slice(0, 400), '=> ícone:', acharIcone(lista[0]));
    }
    for (const it of lista) {
      const id = Number(it && it.id);
      const nome = it && (it.name || it.nome);
      if (!id || !nome || String(nome).indexOf('Item #') === 0) continue;
      const cat = String(it.category || it.categoria || '').toLowerCase();
      if (cat === 'heal' || cat === 'potion') continue;
      const ant = catalogo[id];
      const icone = acharIcone(it) || (ant && ant.icone) || null;
      if (!ant || ant.name !== String(nome) || (negociavel && !ant.neg) || ant.icone !== icone) {
        catalogo[id] = { id, name: String(nome), cat, neg: !!(negociavel || (ant && ant.neg)), icone };
        mudou = true;
      }
    }
    if (mudou) agendarCatalogo();
  }
  // lista completa de itens do jogo (mesmo arquivo que a extensão usa)
  function carregarCatalogoBase() {
    if (baseCarregada || typeof fetch !== 'function') return;
    baseCarregada = true;
    fetch('/assets/items.json').then((r) => r.json()).then((d) => { aprender(d && d.items, false); if (guardarNomes(d && d.items)) agendarInventario(); })
      .catch(() => { baseCarregada = false; });
  }
  function marcarNegociaveis(ids) {
    let mudou = false;
    for (const k of ids) {
      const c = catalogo[k];
      if (c && !c.neg) { c.neg = true; mudou = true; }
    }
    if (mudou) agendarCatalogo();
  }

  // ---------- inventário do treinador (estado.items / estado.balls) ----------
  // O jogo já manda a mochila nos pacotes "estado": o `welcome` traz tudo (estado.cheio) e os pacotes seguintes
  // só o que mudou. Mantemos uma cópia aqui e avisamos o app; assim o reabastecimento lê o estoque em QUALQUER tela,
  // sem abrir o cofre nem o market. Os nomes vêm de `itensNossos` e `catalogoBolas` (welcome); os ids de Revive/Potion
  // vêm de estado.automation (reviveIds / potionIds).
  const inv = { items: {}, balls: {} };
  const nomesItens = {};      // id -> { nome, icone }
  let bolasCat = null;        // catalogoBolas: [{ id, nome, priceGold, compravel, icone }]
  let autoIds = null;         // { revive: [...], potion: [...] }
  let autoStr = '';
  let invTimer = 0;
  function mesclar(alvo, src) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) return false;
    let mudou = false;
    for (const k of Object.keys(src)) {
      const v = Number(src[k]);
      if (isFinite(v) && alvo[k] !== v) { alvo[k] = v; mudou = true; }
    }
    return mudou;
  }
  function agendarInventario() {
    clearTimeout(invTimer);
    invTimer = setTimeout(() => {
      const nomes = {};
      for (const id of Object.keys(inv.items)) if (nomesItens[id]) nomes[id] = nomesItens[id];
      emitir('inventario', { items: inv.items, balls: inv.balls, nomes, bolas: bolasCat, auto: autoIds });
    }, 800);   // junta pacotes seguidos num aviso só
  }
  function lerInventario(est) {
    if (est.cheio === true) { inv.items = {}; inv.balls = {}; }   // pacote completo: substitui em vez de mesclar
    let mudou = mesclar(inv.items, est.items);
    mudou = mesclar(inv.balls, est.balls) || mudou;
    const a = est.automation;
    if (a && typeof a === 'object') {
      const novo = JSON.stringify([a.reviveIds, a.potionIds]);
      if (novo !== autoStr) {
        autoStr = novo;
        autoIds = { revive: Array.isArray(a.reviveIds) ? a.reviveIds : [], potion: Array.isArray(a.potionIds) ? a.potionIds : [] };
        mudou = true;
      }
    }
    if (mudou) agendarInventario();
  }
  // lista de itens do jogo (itensNossos do welcome ou /assets/items.json): guarda nome e ícone de cada um
  function guardarNomes(lista) {
    if (!Array.isArray(lista)) return false;
    let mudou = false;
    for (const it of lista) {
      const id = it && it.id;
      const nome = it && (it.name || it.nome);
      if (!id || !nome || String(nome).indexOf('Item #') === 0) continue;
      const icone = acharIcone(it) || (nomesItens[id] && nomesItens[id].icone) || null;
      const ant = nomesItens[id];
      if (!ant || ant.nome !== String(nome) || ant.icone !== icone) { nomesItens[id] = { nome: String(nome), icone }; mudou = true; }
    }
    return mudou;
  }
  function aprenderNomesInventario(p) {
    let mudou = guardarNomes(p.itensNossos);
    if (Array.isArray(p.catalogoBolas)) {
      bolasCat = p.catalogoBolas
        .filter((b) => b && b.id != null)
        .map((b) => ({ id: b.id, nome: String(b.nome || b.name || 'Ball #' + b.id), priceGold: Number(b.priceGold) || null, compravel: b.compravel === true, icone: b.icone ? urlAbsoluta(b.icone) : null }));
      mudou = true;
    }
    if (mudou) agendarInventario();
  }

  // ---------- painel RMT (leitura do mercado) ----------
  // O app (painel RMT) manda pedidos de LEITURA; aqui só deixamos passar os 3 que o próprio jogo usa para mostrar o mercado.
  // Só as respostas dos pedidos feitos pelo painel RMT seguem para o app (origem 'rmt'); fechou o painel, não há mais pedidos e para sozinho.
  const PEDIDOS_RMT = { 'market.itens': 1, 'market.item': 1, 'market.especies': 1, 'market.listar': 1, 'market.historicoGlobal': 1 };
  // Há pedido de OUTRA origem, igual a este (mesmo tipo, moeda e página), ainda sem resposta? Aí as duas respostas seriam
  // indistinguíveis; quem chega depois espera o outro receber a resposta (no máximo ~3 s) para nunca misturar.
  function colide(msg, origem) {
    if (!TIPO_PEDIDO_MERCADO[msg.t]) return false;
    const agora = Date.now();
    const moeda = String(msg.moeda == null ? '' : msg.moeda);
    const pagina = Number(msg.pagina) || 0;
    return pedidosMercado.some((x) => x.tipo === TIPO_PEDIDO_MERCADO[msg.t] && x.origem !== origem && x.moeda === moeda && x.pagina === pagina
      && (x.tipo === 'item' ? x.itemId === (Number(msg.itemId) || 0) : true) && agora - x.t < 3000);
  }
  function enviarSemColidir(msg, origem, tentativa) {
    if (colide(msg, origem) && (tentativa || 0) < 12) { setTimeout(() => enviarSemColidir(msg, origem, (tentativa || 0) + 1), 250); return; }
    enviar(msg, origem);
  }
  function pedirMercado(msg) {
    if (!msg || typeof msg !== 'object' || !PEDIDOS_RMT[msg.t]) return;
    if (msg.t === 'market.historicoGlobal') {
      // histórico de vendas de um item (a mesma aba "Histórico" do Mercado da Comunidade): monta só os campos que o jogo usa
      const itemId = Math.floor(Number(msg.itemId));
      if (!(itemId > 0)) return;
      const pedido = { t: 'market.historicoGlobal', pagina: Math.max(0, Math.floor(Number(msg.pagina)) || 0), tipo: 'item', itemId };
      if (msg.moeda === 'gold' || msg.moeda === 'orb') pedido.moeda = msg.moeda;   // sem moeda = todas
      enviar(pedido, 'rmt');
      return;
    }
    enviarSemColidir(msg, 'rmt');
  }

  // ---------- compra manual / abrir no jogo (menu de clique do painel RMT) ----------
  // Compra UM anúncio escolhido pelo usuário (mesma mensagem que o sniper usa). Uma por vez; responde ao app com 'mercadoResposta'.
  // Se o servidor não confirmar, descobre o MOTIVO e devolve { ok: false, motivo, erro }:
  //   'liberacao' (ainda não liberado), 'vendido' (outra pessoa comprou / saiu do mercado), 'saldo' ou 'erro'.
  let manualPendente = null;   // { reqId, id, qtd, preco, nome, tipo, itemId, moeda, faltaLiberar, saldoAntes, enviadoEm, erroServidor, timer }
  const responderApp = (reqId, dados) => emitir('mercadoResposta', Object.assign({ reqId }, dados));
  function finalizarManual(m, dados) {
    if (manualPendente !== m) return;
    clearTimeout(m.timer);
    manualPendente = null;
    if (!dados.ok) console.log('[rmt] compra sem confirmação:', dados.motivo, '| tipos de pacote vistos:', Object.keys(m.vistos).join(', '));
    responderApp(m.reqId, dados);
  }
  const falhaManual = (m, motivo, erro) => finalizarManual(m, { ok: false, motivo, erro });
  function confirmarManual(descricao) {
    if (manualPendente) finalizarManual(manualPendente, { ok: true, detalhe: descricao || 'compra confirmada pelo servidor' });
  }

  const fmtTempo = (ms) => {
    const s = Math.max(1, Math.ceil(ms / 1000));
    if (s < 60) return s + ' s';
    return Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '');
  };

  // Guarda erros que o servidor mande enquanto a compra manual espera (mesma detecção da loja) e os tipos de pacote vistos.
  function registrarRespostaManual(p) {
    const m = manualPendente;
    if (!m) return;
    const t = String(p.t || '');
    if (Object.keys(m.vistos).length < 12) m.vistos[t || '(sem t)'] = true;
    const erro = p.ok === false || !!p.erro || !!p.error || /^(erro|error)$/i.test(t) || /\.(erro|error|fail)/i.test(t);
    if (erro && !m.erroServidor) m.erroServidor = String(p.msg || p.mensagem || p.erro || p.error || t);
  }

  // texto de erro do servidor -> motivo
  function classificarErro(txt) {
    const s = norm(txt);
    if (/liber|carenc|carência|aguard|ainda n[aã]o|cooldown|bloquead/.test(s)) return { motivo: 'liberacao', erro: 'Ainda não estava liberado para compra. O jogo respondeu: ' + txt };
    if (/vendid|comprad|outra pessoa|indispon|n[aã]o existe|n[aã]o encontr|cancelad|expirad|sold|j[aá] foi/.test(s)) return { motivo: 'vendido', erro: 'Outra pessoa comprou antes (ou o anúncio saiu do mercado). O jogo respondeu: ' + txt };
    if (/saldo|insuficient|sem ouro|sem gemas|funds/.test(s)) return { motivo: 'saldo', erro: 'Saldo insuficiente. O jogo respondeu: ' + txt };
    return { motivo: 'erro', erro: txt };
  }

  // Relê as ofertas do item e confere se o anúncio ainda está à venda: 'sumiu' | 'aberto' | 'desconhecido'.
  let verificacao = null;   // { id, preco, cb, timer }
  function verificarAnuncio(m, cb) {
    if (m.tipo !== 'item' || !(m.itemId > 0)) return cb('desconhecido');   // anúncios de Pokémon não têm leitura por anúncio
    const v = { id: m.id, preco: m.preco, cb, timer: 0 };
    v.timer = setTimeout(() => { if (verificacao === v) { verificacao = null; cb('desconhecido'); } }, 3000);
    verificacao = v;
    if (!enviar({ t: 'market.item', itemId: m.itemId, moeda: m.moeda }, 'verificar')) {
      clearTimeout(v.timer);
      verificacao = null;
      cb('desconhecido');
    }
  }
  function resolverVerificacao(p) {
    const v = verificacao;
    if (!v || !Array.isArray(p.linhas)) return;
    verificacao = null;
    clearTimeout(v.timer);
    const l = p.linhas.find((x) => x && Number(x.id) === v.id);
    if (l) return v.cb((l.estado && l.estado !== 'aberto') || l.comprador ? 'sumiu' : 'aberto');
    // A lista é das ofertas mais baratas: só vale dizer "sumiu" se o preço do anúncio caberia dentro do que a lista devolveu
    const maior = p.linhas.reduce((mx, x) => Math.max(mx, Number(x && x.preco) || 0), 0);
    v.cb(p.linhas.length === 0 || v.preco < maior ? 'sumiu' : 'desconhecido');
  }

  function diagnosticarManual(m) {
    if (manualPendente !== m) return;
    // 1) ainda em carência quando o pedido saiu (conta pelo relógio do servidor)
    if (m.faltaLiberar > 1500) return falhaManual(m, 'liberacao', 'Ainda não estava liberado para compra (libera em ' + fmtTempo(m.faltaLiberar) + '). Tente de novo depois da liberação.');
    // 2) saldo menor que o total
    const total = m.preco * m.qtd;
    if (m.saldoAntes >= 0 && m.saldoAntes < total) return falhaManual(m, 'saldo', 'Saldo insuficiente: a conta tinha ' + m.saldoAntes.toLocaleString('pt-BR') + ' e a compra custava ' + total.toLocaleString('pt-BR') + '.');
    // 3) o servidor mandou um erro que dá para entender
    const porTexto = m.erroServidor ? classificarErro(m.erroServidor) : null;
    if (porTexto && porTexto.motivo !== 'erro') return falhaManual(m, porTexto.motivo, porTexto.erro);
    // 4) confere no mercado se o anúncio ainda existe
    verificarAnuncio(m, (res) => {
      if (manualPendente !== m) return;   // a confirmação chegou durante a conferência
      if (res === 'sumiu') return falhaManual(m, 'vendido', 'Outra pessoa comprou antes: o anúncio não está mais no mercado (ou o vendedor cancelou).');
      const inicio = m.erroServidor ? 'O jogo respondeu com erro: ' + m.erroServidor + '.' : 'O jogo não confirmou a compra e não explicou o motivo.';
      if (res === 'aberto') return falhaManual(m, 'erro', inicio + ' O anúncio continua à venda, então foi erro ou recusa do jogo. Confira o saldo, o inventário e tente de novo.');
      falhaManual(m, 'erro', inicio + ' Não consegui conferir se o anúncio ainda existe. Confira o saldo e o inventário da conta.');
    });
  }

  function comprarManual(d) {
    const reqId = String(d.reqId || '');
    if (!reqId) return;
    const id = Math.floor(Number(d.id));
    const qtd = Math.floor(Number(d.qtd));
    const preco = Number(d.preco);
    const moedaRaw = String(d.moeda || '').toLowerCase();
    if (!(id > 0) || !(qtd >= 1) || qtd > 1000000 || !(preco > 0)) return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'Anúncio, quantidade ou preço inválidos.' });
    if (!ehOuro(moedaRaw) && !ehGema(moedaRaw)) return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'Moeda inválida.' });
    if (manualPendente) return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'Já existe uma compra em andamento nesta conta.' });
    const moeda = ehOuro(moedaRaw) ? 'gold' : 'orb';
    const compravelEm = Number(d.compravelEm) || 0;
    const m = {
      reqId, id, qtd, preco, moeda,
      nome: norm(d.nome),
      tipo: d.tipoAnuncio === 'pokemon' ? 'pokemon' : 'item',   // (não pode se chamar `tipo`: o spread do pedido sobrescreveria o `tipo: 'mercado'` da mensagem)
      itemId: Math.floor(Number(d.itemId)) || 0,
      faltaLiberar: compravelEm > 0 ? compravelEm - agoraSrv() : 0,
      saldoAntes: moeda === 'gold' ? saldo.gold : saldo.gemas,
      enviadoEm: Date.now(), erroServidor: null, vistos: {}, timer: 0,
    };
    // sem confirmação do jogo em 4 s: descobre por que não comprou
    m.timer = setTimeout(() => diagnosticarManual(m), 4000);
    manualPendente = m;
    if (!enviar({ t: 'market.comprar', id, qtd, preco, moeda: moedaRaw })) falhaManual(m, 'erro', 'Sem conexão com o jogo.');
  }

  // Anunciar item (tela Anunciar do painel RMT).
  // Anunciar item (capturado no jogo): { t: 'market.criar', tipo: 'item', itemId, casaId: null, bicicletaId: null, qtd, preco, moeda, dias: null, dm: true }
  // (moeda: 'gold' | 'orb'). `dm: true` é o valor que o jogo mandou nas capturas (item e Pokémon); `dias` vem null para item.
  const montarPedidoAnunciar = ({ itemId, qtd, preco, moeda }) => ({ t: 'market.criar', tipo: 'item', itemId, casaId: null, bicicletaId: null, qtd, preco, moeda, dias: null, dm: true });
  function anunciarItem(d) {
    const reqId = String(d.reqId || '');
    if (!reqId) return;
    const itemId = Math.floor(Number(d.itemId));
    const qtd = Math.floor(Number(d.qtd));
    const preco = Math.floor(Number(d.preco));
    const moeda = d.moeda === 'orb' ? 'orb' : 'gold';
    if (!(itemId > 0) || !(qtd >= 1) || !(preco > 0)) return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'Item, quantidade ou preço inválidos.' });
    if (typeof montarPedidoAnunciar !== 'function') return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'O pedido de anunciar ainda não foi configurado (falta capturar a mensagem do jogo).' });
    if (!enviar(montarPedidoAnunciar({ itemId, qtd, preco, moeda }), 'rmt')) return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'Sem conexão com o jogo.' });
    responderApp(reqId, { ok: true });
    agendarMeus(1500);   // relê meus anúncios logo depois, para o novo anúncio aparecer na lista
  }

  // Remover / editar um anúncio MEU (popup de "Meus anúncios" do painel RMT).
  // Editar (capturado no jogo): { t: 'market.editar', id, preco, moeda }  (moeda: 'gold' | 'orb'). O jogo não manda quantidade ao editar.
  // Remover (capturado no jogo): { t: 'market.cancelar', id }
  const montarPedidoRemover = ({ id }) => ({ t: 'market.cancelar', id });
  const montarPedidoEditar = ({ id, preco, moeda }) => ({ t: 'market.editar', id, preco, moeda });
  function mudarMeuAnuncio(d, acao) {
    const reqId = String(d.reqId || '');
    if (!reqId) return;
    const id = Math.floor(Number(d.id));
    if (!(id > 0)) return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'Anúncio inválido.' });
    let pedido;
    if (acao === 'remover') {
      if (typeof montarPedidoRemover !== 'function') return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'O pedido de remover ainda não foi configurado (falta capturar a mensagem do jogo).' });
      pedido = montarPedidoRemover({ id });
    } else {
      const preco = Math.floor(Number(d.preco));
      const moeda = d.moeda === 'orb' ? 'orb' : 'gold';
      if (!(preco > 0)) return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'Preço inválido.' });
      if (typeof montarPedidoEditar !== 'function') return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'O pedido de editar ainda não foi configurado (falta capturar a mensagem do jogo).' });
      pedido = montarPedidoEditar({ id, preco, moeda });
    }
    if (!enviar(pedido, 'rmt')) return responderApp(reqId, { ok: false, motivo: 'erro', erro: 'Sem conexão com o jogo.' });
    responderApp(reqId, { ok: true });
    agendarMeus(1500);   // relê meus anúncios logo depois, para a lista refletir a mudança
  }

  // Leva a tela do jogo até o anúncio do tipo escolhido ('item' | 'pokemon' | 'diamante'): abre o market RMT, + Anunciar e escolhe o tipo.
  // Mesmos seletores do script "Vender no market RMT" do menu da conta (src/features/accounts/rmt/config.js).
  async function abrirTelaAnunciar(d) {
    const reqId = String(d.reqId || '');
    if (!reqId) return;
    const tipo = ['item', 'pokemon', 'diamante'].includes(d.tipoAnuncio) ? d.tipoAnuncio : 'pokemon';
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    const visivel = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const esperar = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await espera(50); } return null; };
    const achaAnunciar = () => { const b = document.querySelector('#cm-anunciar'); return visivel(b) ? b : null; };
    const achaOpcao = () => { const b = document.querySelector('.cm-escolha button.cm-grande[data-tipo="' + tipo + '"]'); return visivel(b) ? b : null; };
    try {
      let opcao = achaOpcao();
      if (!opcao) {
        let anunciar = achaAnunciar();
        if (!anunciar) {
          const abrir = document.querySelector('nav.menu-topo button[data-modal="community"]');
          if (!abrir) return responderApp(reqId, { ok: false, erro: 'Botão do market RMT não encontrado no jogo.' });
          abrir.click();
          anunciar = await esperar(achaAnunciar, 3000);
          if (!anunciar) return responderApp(reqId, { ok: false, erro: 'O market RMT não abriu no jogo.' });
        }
        anunciar.click();
        opcao = await esperar(achaOpcao, 3000);
        if (!opcao) return responderApp(reqId, { ok: false, erro: 'A tela de escolha do anúncio não abriu.' });
      }
      opcao.click();
      responderApp(reqId, { ok: true });
    } catch (err) {
      responderApp(reqId, { ok: false, erro: String((err && err.message) || err) });
    }
  }

  // Abre o market da comunidade no jogo, acha o anúncio (card com o botão de favorito data-fav=<id>) e clica em "Ver ficha" dele.
  // Se o card não está na página que o jogo mostra, vai passando as páginas do próprio jogo até achar.
  async function abrirNoJogo(d) {
    const reqId = String(d.reqId || '');
    if (!reqId) return;
    const id = String(Math.floor(Number(d.id)));
    if (!/^\d+$/.test(id)) return responderApp(reqId, { ok: false, erro: 'Anúncio inválido.' });
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    const visivel = (el) => !!el && el.getClientRects().length > 0;
    const textoDe = (el) => String((el && (el.textContent || el.getAttribute('aria-label') || el.title)) || '').replace(/\s+/g, ' ').trim();
    const lista = () => document.querySelector('#cm-lista');
    const achar = () => {
      const fav = document.querySelector('#cm-lista button.cm-fav[data-fav="' + id + '"]') || document.querySelector('button.cm-fav[data-fav="' + id + '"]');
      return fav ? (fav.closest('.cm-card') || fav) : null;
    };
    // raiz do modal do market (para procurar os botões de paginação sem mexer em outras telas do jogo)
    const raizModal = () => {
      const l = lista();
      if (!l) return null;
      return l.closest('[role="dialog"], .modal, [id^="modal"], [class*="modal"]') || (l.parentElement && l.parentElement.parentElement) || l.parentElement;
    };
    const assinatura = () => Array.from(document.querySelectorAll('#cm-lista button.cm-fav')).map((b) => b.getAttribute('data-fav')).join(',');
    // botão "próxima página" do jogo: texto/rótulo típico de paginação, fora dos cards, habilitado e visível
    const proximaPagina = () => {
      const raiz = raizModal();
      if (!raiz) return null;
      const re = /^(›|»|>|>>|→|▶|próxima?|proximo|próximo|next|seguinte|avançar)$/i;
      const cands = Array.from(raiz.querySelectorAll('button, a, [role="button"]')).filter((el) => !el.closest('.cm-card') && visivel(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
      return cands.find((el) => re.test(textoDe(el)))
        || cands.find((el) => /next|prox|pag.*(avan|seg)|seguinte/i.test(`${el.id} ${el.className} ${el.getAttribute('aria-label') || ''} ${el.title || ''}`))
        || null;
    };
    const verFicha = (card) => {
      const botoes = Array.from(card.querySelectorAll('button, a, [role="button"]'));
      return botoes.find((b) => /ver\s*ficha/i.test(textoDe(b))) || botoes.find((b) => /^ver$/i.test(textoDe(b))) || null;
    };
    // DM com o vendedor: clica no botão de DM do próprio jogo (o jogo só abre a conversa pelo clique dele). Procura no card e,
    // se não achar, abre a ficha e procura nela. Se não achar o botão, devolve o que viu para ajustar o seletor.
    const reDm = /(^|[^a-z])(dm|dms|mensagem|mensagens|msg|conversa|conversar|chat|negociar|falar)([^a-z]|$)/i;
    const descrever = (el) => `${textoDe(el).slice(0, 30) || el.tagName.toLowerCase()} [${String(el.className || '').slice(0, 50)}${el.id ? ' #' + el.id : ''}]`;
    const ehDm = (el) => reDm.test(textoDe(el)) || reDm.test(`${el.id} ${el.className} ${el.getAttribute('aria-label') || ''} ${el.title || ''} ${Array.from(el.attributes).map((a) => a.name).join(' ')}`);
    const achaDm = (raiz) => Array.from(raiz.querySelectorAll('button, a, [role="button"]')).find((el) => visivel(el) && !el.disabled && ehDm(el)) || null;
    async function abrirDmDoCard(card) {
      let dm = achaDm(card);
      let ficha = null;
      if (!dm) {
        ficha = verFicha(card);
        (ficha || card.querySelector('.cm-arte') || card).click();
        for (let i = 0; i < 25 && !dm; i++) {
          await espera(100);
          // fora da lista do market: a ficha/modal que acabou de abrir
          dm = Array.from(document.querySelectorAll('button, a, [role="button"]')).find((el) => !el.closest('#cm-lista') && visivel(el) && !el.disabled && ehDm(el)) || null;
        }
      }
      if (!dm) {
        const vistos = Array.from(document.querySelectorAll('button, a, [role="button"]')).filter((el) => visivel(el)).map(descrever).slice(0, 30);
        return responderApp(reqId, { ok: false, erro: 'Não achei o botão de DM no jogo. Botões vistos: ' + (vistos.join(' | ') || 'nenhum') + '.' });
      }
      dm.click();
      responderApp(reqId, { ok: true, detalhe: 'botão de DM clicado: ' + descrever(dm) });
    }
    // campo de busca do market: sobe a partir da lista até achar um input com cara de busca (assim não pega o do chat)
    const campoBusca = () => {
      for (let el = lista() && lista().parentElement; el && el !== document.body; el = el.parentElement) {
        const campo = Array.from(el.querySelectorAll('input')).find((i) => visivel(i) && !i.disabled && /^(text|search)$/.test(i.type) && !i.closest('.cm-card')
          && /busc|procur|pesquis|search|nome/i.test(`${i.type} ${i.id} ${i.className} ${i.name} ${i.placeholder} ${i.getAttribute('aria-label') || ''}`));
        if (campo) return campo;
      }
      return null;
    };
    // digita no campo como o usuário faria e espera a lista do jogo mudar (até 2,5 s)
    const buscar = async (campo, texto) => {
      const antes = assinatura();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, texto);
      campo.dataset.pmBusca = texto;
      campo.dispatchEvent(new Event('input', { bubbles: true }));
      campo.dispatchEvent(new Event('change', { bubbles: true }));
      for (const tipo of ['keydown', 'keyup']) campo.dispatchEvent(new KeyboardEvent(tipo, { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      for (let i = 0; i < 25 && !achar() && assinatura() === antes; i++) await espera(100);
      await espera(200);
    };
    try {
      let card = achar();
      if (!card) {
        if (!visivel(lista())) {
          const abrir = document.querySelector('nav.menu-topo button[data-modal="community"]');
          if (!abrir) return responderApp(reqId, { ok: false, erro: 'Botão do market RMT não encontrado no jogo.' });
          abrir.click();
        }
        for (let i = 0; i < 40 && !card; i++) { await espera(100); card = achar(); if (!card && i >= 5 && visivel(lista()) && lista().querySelector('.cm-card')) break; }
      }
      // passa as páginas do jogo até achar o card (para quando a página não muda mais)
      const percorrer = async () => {
      let paginas = 0;
      while (!card && paginas < 60) {
        const prox = proximaPagina();
        if (!prox) break;
        const antes = assinatura();
        prox.click();
        let mudou = false;
        for (let i = 0; i < 25; i++) { await espera(100); card = achar(); if (card) break; if (assinatura() !== antes) { mudou = true; await espera(150); card = achar(); break; } }
        if (!card && !mudou) break;
        paginas++;
      }
      };
      const nome = d.modo === 'dm' ? String(d.nome || '').trim() : '';
      let campo = campoBusca();
      if (!card && nome && campo) {   // DM: pesquisa o nome primeiro
        await buscar(campo, nome);
        card = achar();
        await percorrer();
      }
      if (!card) {
        // limpa a busca que o app digitou (agora ou antes) e procura na lista inteira
        campo = campoBusca();
        if (campo && campo.value && campo.dataset.pmBusca === campo.value) { await buscar(campo, ''); card = achar(); }
        await percorrer();
      }
      if (!card) {
        const raiz = raizModal();
        const botoes = raiz ? Array.from(raiz.querySelectorAll('button, a, [role="button"]')).filter((el) => !el.closest('.cm-card') && visivel(el)).map(textoDe).filter(Boolean).slice(0, 14) : [];
        return responderApp(reqId, { ok: false, erro: 'Abri o market RMT no jogo, mas não achei esse anúncio nas páginas dele (talvez já foi vendido ou o filtro do jogo esconde). Botões vistos no jogo: ' + (botoes.join(' | ') || 'nenhum') + '.' });
      }
      card.scrollIntoView({ block: 'center' });
      if (d.modo === 'dm') return await abrirDmDoCard(card);
      const btn = verFicha(card);
      (btn || card.querySelector('.cm-arte') || card).click();
      responderApp(reqId, { ok: true, ficha: !!btn });
    } catch (err) {
      responderApp(reqId, { ok: false, erro: String((err && err.message) || err) });
    }
  }

  // Descobre de quem é uma resposta "market": 'rmt', 'sniper' ou 'jogo' (pacote que ninguém pediu, ex.: a própria tela do jogo).
  function origemDaResposta(p) {
    const aba = String(p.aba || '');
    let tipo = null;
    if (aba === 'itens') tipo = 'itens';
    else if (aba === 'item') tipo = 'item';
    else if (aba === 'especies') tipo = 'especies';
    else if (aba === 'historicoGlobal') tipo = 'historico';
    else if (!aba.startsWith('historico') && aba !== 'meus' && aba !== 'cancelado' && (Array.isArray(p.anuncios) || Array.isArray(p.linhas))) tipo = 'listar';
    if (!tipo) return 'jogo';
    const agora = Date.now();
    for (let i = pedidosMercado.length - 1; i >= 0; i--) if (agora - pedidosMercado[i].t > (pedidosMercado[i].origem === 'rmt' ? VALIDADE_PEDIDO_RMT : VALIDADE_PEDIDO)) pedidosMercado.splice(i, 1);
    const itemId = tipo === 'item' ? Number(p.itemId) || 0 : 0;
    // O jogo devolve `moeda` e `pagina` do pedido: com isso a resposta do sniper (ex.: moeda '' ou outra página) nunca é entregue ao RMT
    // (nem o contrário), mesmo que uma resposta tenha se perdido e a fila tenha desalinhado.
    const moedaResp = p.moeda == null ? null : String(p.moeda);
    const paginaResp = p.pagina == null ? null : (Number(p.pagina) || 0);
    const porPagina = tipo === 'listar' || tipo === 'especies';
    const i = pedidosMercado.findIndex((x) => x.tipo === tipo
      && (!itemId || !x.itemId || x.itemId === itemId)
      && (moedaResp === null || x.moeda === moedaResp)
      && (!porPagina || paginaResp === null || x.pagina === paginaResp));
    if (i < 0) return 'jogo';
    return pedidosMercado.splice(i, 1)[0].origem;
  }
  // resumo por espécie: acha a lista (array de objetos com speciesId) em qualquer campo do pacote
  function acharEspecies(p) {
    const candidatos = [p];
    for (const k of Object.keys(p)) if (p[k] && typeof p[k] === 'object' && !Array.isArray(p[k])) candidatos.push(p[k]);
    for (const obj of candidatos) {
      for (const k of Object.keys(obj)) {
        const v = obj[k];
        if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && v[0].speciesId != null) return v;
      }
    }
    return null;
  }
  // Anúncio de Pokémon: achata os campos (ficha.nome, ficha.level…) para o app mostrar sem depender de um formato fixo
  function achatar(obj, prefixo, prof, saida) {
    if (!obj || typeof obj !== 'object') return saida;
    for (const k of Object.keys(obj)) {
      if (Object.keys(saida).length >= 70) break;
      const v = obj[k];
      const chave = prefixo ? prefixo + '.' + k : k;
      if (v === null || v === undefined) continue;
      if (Array.isArray(v)) { if (v.length <= 8 && v.every((x) => x === null || typeof x !== 'object')) saida[chave] = v.join(', '); }
      else if (typeof v === 'object') { if (prof < 2) achatar(v, chave, prof + 1, saida); }
      else saida[chave] = v;
    }
    return saida;
  }
  function encaminharMercado(p) {
    const aba = String(p.aba || '');
    if (aba === 'historicoGlobal') {
      // histórico de vendas: { pagina, porPagina, temMais, linhas: [{ id, descricao, moeda, bruto, vendedor, comprador, em }] }
      emitir('mercadoHistorico', {
        pagina: Number(p.pagina) || 0, porPagina: Number(p.porPagina) || 0, temMais: p.temMais === true,
        linhas: (Array.isArray(p.linhas) ? p.linhas : []).slice(0, 100).map((l) => ({
          id: l.id, descricao: String(l.descricao || ''), moeda: String(l.moeda || ''), bruto: Number(l.bruto) || 0,
          vendedor: l.vendedor, comprador: l.comprador, em: Number(l.em) || 0,
        })),
      });
      return;
    }
    if (aba === 'itens' && p.resumo) {
      emitir('mercadoItens', { resumo: p.resumo });
    } else if (aba === 'item' && Array.isArray(p.linhas)) {
      const linhas = p.linhas.slice(0, 200).map((l) => ({
        id: l.id, vendedor: l.vendedor, qtd: l.qtd, preco: l.preco, moeda: l.moeda, estado: l.estado, compravelEm: l.compravelEm,
        ficha: l.ficha ? { nome: l.ficha.nome, icone: l.ficha.icone, casaId: l.ficha.casaId, numero: l.ficha.numero, casaRaridade: l.ficha.casaRaridade, categoria: l.ficha.categoria } : null,
      }));
      emitir('mercadoOfertas', { itemId: Number(p.itemId) || 0, moeda: String(p.moeda || ''), linhas });
    } else if (aba === 'especies') {
      // lista vazia (filtro sem resultado) também é resposta: sem isso o painel ficava em "Carregando" para sempre
      const lista = acharEspecies(p) || [];
      {
        emitir('mercadoEspecies', {
          moeda: String(p.moeda || ''),
          pagina: Number(p.pagina) || 0, total: Number(p.total) || 0, porPagina: Number(p.porPagina) || 0,
          lista: lista.map((e) => ({
            speciesId: e.speciesId, nome: e.nome, anuncios: e.anuncios, shinys: e.shinys, minGold: e.minGold, minOrb: e.minOrb,
            temP5: !!e.temP5, temTmElemental: !!e.temTmElemental, temTmAoe: !!e.temTmAoe, tipos: Array.isArray(e.tipos) ? e.tipos : [],
          })),
        });
      }
    } else if (!aba.startsWith('historico') && aba !== 'meus' && aba !== 'cancelado') {
      // lista de anúncios de Pokémon (resposta do market.listar)
      const bruto = [].concat(Array.isArray(p.anuncios) ? p.anuncios : [], Array.isArray(p.linhas) ? p.linhas : []);
      if (bruto.length || Array.isArray(p.linhas)) {
        emitir('mercadoPokemons', {
          moeda: String(p.moeda || ''),
          pagina: Number(p.pagina) || 0, total: Number(p.total) || 0, porPagina: Number(p.porPagina) || 0,
          linhas: bruto.slice(0, 150).map((l) => ({
            id: l.id, vendedor: l.vendedor, preco: l.preco, moeda: l.moeda, qtd: l.qtd, compravelEm: l.compravelEm,
            campos: achatar(l, '', 0, {}),
          })),
        });
      }
    }
  }

  function processar(p) {
    try { detectarPokemons(p); } catch (_) { /* só leitura; nunca atrapalha o resto */ }
    if (pedidosLoja.length) tentarResponderLoja(p);
    if (manualPendente) registrarRespostaManual(p);
    if (p.servidorAgora) desvio = Date.now() - Number(p.servidorAgora);
    const est = p.estado || (p.payload && p.payload.estado) || (p.t === 'estado' ? p : null);
    if (est && est.servidorAgora) desvio = Date.now() - Number(est.servidorAgora);

    if (est) lerInventario(est);
    const fonte = est || (typeof p.gold === 'number' ? p : null);
    if (fonte) {
      const ouro = numero(fonte.gold);
      const gemas = numero(fonte.gemas) !== null ? numero(fonte.gemas)
        : numero(fonte.orbs) !== null ? numero(fonte.orbs)
        : (fonte.eu ? (numero(fonte.eu.gemas) !== null ? numero(fonte.eu.gemas) : numero(fonte.eu.orbs)) : null);
      const diamantes = numero(fonte.diamonds);
      if (ouro !== null) { saldo.gold = ouro; doPacote.gold = true; }
      if (gemas !== null) { saldo.gemas = gemas; doPacote.gemas = true; }
      if (diamantes !== null) { saldo.diamonds = diamantes; doPacote.diamonds = true; }
      avisarSaldo(fonte.huntSlug);
    }

    // canais parceiros da Kick: vêm no estado do jogo (estado.kick.oficiais). Só avisa o app quando a lista muda.
    const kk = est && est.kick;
    if (kk && Array.isArray(kk.oficiais) && kk.oficiais.length) {
      const oficiais = kk.oficiais
        .filter((o) => o && typeof o.slug === 'string' && o.slug)
        .map((o) => ({ slug: o.slug, nome: String(o.nome || o.slug), ativo: o.ativo !== false, aoVivo: !!o.aoVivo }));
      const resumo = JSON.stringify(oficiais.map((o) => [o.slug, o.ativo]));
      if (resumo !== ultimoParceiros) {
        ultimoParceiros = resumo;
        emitir('kickParceiros', { oficiais });
      }
    }

    // canais parceiros da Twitch: vêm no estado do jogo (estado.twitch.oficiais, com `login`). Só avisa o app quando a lista muda.
    // Manda `slug` (= login) para o app tratar igual à Kick.
    const tw = est && est.twitch;
    if (tw && Array.isArray(tw.oficiais) && tw.oficiais.length) {
      const oficiais = tw.oficiais
        .filter((o) => o && typeof o.login === 'string' && o.login)
        .map((o) => ({ slug: o.login, nome: String(o.nome || o.login), ativo: o.ativo !== false, aoVivo: !!o.aoVivo }));
      const resumo = JSON.stringify(oficiais.map((o) => [o.slug, o.ativo]));
      if (resumo !== ultimoParceirosTwitch) {
        ultimoParceirosTwitch = resumo;
        emitir('twitchParceiros', { oficiais });
      }
    }

    if (p.t === 'welcome') {
      buscouMeus = false;
      agendarMeus(3000);   // entrou no jogo: lê meus anúncios (se o pedido já foi aprendido)
      aprenderNomesInventario(p);
      if (p.mercado && Array.isArray(p.mercado.catalogo)) {   // catálogo do mercado (nome, ícone, categoria) para o painel RMT
        emitir('mercadoCatalogo', {
          itens: p.mercado.catalogo
            .filter((i) => i && i.id != null && (i.nome || i.name))
            .map((i) => ({ id: i.id, nome: String(i.nome || i.name), icone: i.icone ? urlAbsoluta(i.icone) : null, categoria: String(i.categoria || '') })),
        });
      }
      aprender(p.itensNossos, false);
      aprender(p.mercado && p.mercado.catalogo, false);
      carregarCatalogoBase();
      setTimeout(atualizarSaldoDaTela, 1500);
    }

    if (p.t === 'batalha' && Array.isArray(p.ev)) {
      for (const e of p.ev) {
        if (e && String(e.k || e.t || '') === 'marketComprado') tratarConfirmacao(e);
      }
    }

    if (p.t === 'market' && String(p.aba || '') === 'historico') encaminharVendas(p);   // vendas da própria conta: só leitura, vai ao painel RMT

    if (p.t === 'market' && String(p.aba || '') === 'meus') { aprenderPelaResposta(); encaminharMeus(p); }   // lista dos meus anúncios: só leitura, vai ao painel RMT

    if (p.t === 'market') {
      const origem = origemDaResposta(p);
      if (origem === 'rmt') encaminharMercado(p);   // resposta de um pedido da aba RMT: só o painel usa
      else if (origem === 'verificar') resolverVerificacao(p);   // conferência de uma compra manual que não confirmou
      else tratarMercado(p);                        // resposta do sniper (ou pacote do próprio jogo): só o sniper usa
    }
  }

  // ---------- mercado ----------
  function tratarMercado(p) {
    const aba = String(p.aba || '');
    if (aba.startsWith('historico') || aba === 'meus' || aba === 'cancelado' || aba === 'especies' || p.cancelado) return;

    if (aba === 'itens' && p.resumo) { decidirItens(p.resumo); return; }

    if (aba === 'item' && Array.isArray(p.linhas)) {
      const itemId = Number(p.itemId || 0);
      const moeda = String(p.moeda || 'gold');
      const fichaItem = (p.linhas.find((l) => l && l.ficha && l.ficha.nome) || {}).ficha;
      if (itemId && fichaItem) aprender([{ id: itemId, name: fichaItem.nome, category: fichaItem.categoria }], true);
      avaliar(p.linhas.map((l) => Object.assign({}, l, { itemId, moeda: l.moeda || moeda })));
      return;
    }

    let lista = [];
    if (Array.isArray(p.anuncios)) lista = lista.concat(p.anuncios);
    if (Array.isArray(p.itens)) lista = lista.concat(p.itens);
    if (Array.isArray(p.linhas)) lista = lista.concat(p.linhas);
    if (p.anuncio && typeof p.anuncio === 'object') lista.push(p.anuncio);
    if (lista.length) {
      emitir('varredura', { regra: 'pokemon', t: Date.now(), anuncios: lista.length });
      avaliar(lista);
    }
  }

  const limiteDe = (regra) => (Number(regra.maxQtd) > 0 ? Number(regra.maxQtd) : 1);
  // o que ainda pode ser agendado: limite - comprado de verdade - já reservado por compras em andamento
  const restante = (regra, chave) => limiteDe(regra) - (usado[chave] || 0) - (reservado[chave] || 0);

  // só nome EXATO (sem diferenciar maiúsculas): nome parcial poderia comprar o item errado
  function idPorNome(nome) {
    const n = String(nome || '').toLowerCase().trim();
    if (!n) return 0;
    for (const id of Object.keys(catalogo)) if (String(catalogo[id].name).toLowerCase().trim() === n) return Number(id);
    return 0;
  }
  const idDoAlvo = (r) => Number(r.alvoId) || idPorNome(r.alvoNome);

  // resposta de market.itens: só pede os vendedores se o menor preço já cabe no teto.
  // A cada varredura avisa o app o que viu (para o painel mostrar por que comprou ou não).
  function decidirItens(resumo) {
    marcarNegociaveis(Object.keys(resumo));
    if (Object.keys(resumo).some((k) => !catalogo[k])) carregarCatalogoBase();
    for (const r of cfg.rules) {
      if (!r.active || r.tipo !== 'item') continue;
      const info = { regra: String(r.id), t: Date.now() };
      const id = idDoAlvo(r);
      if (!id) { emitir('varredura', Object.assign(info, { situacao: 'sem-id' })); continue; }
      info.itemId = id;
      if (restante(r, String(r.id)) <= 0) {
        // 'limite': já comprou tudo. 'aguardando': o resto da quantidade está em compras agendadas, ainda sem confirmação
        const esgotou = limiteDe(r) - (usado[String(r.id)] || 0) <= 0;
        emitir('varredura', Object.assign(info, { situacao: esgotou ? 'limite' : 'aguardando' }));
        continue;
      }
      const lin = resumo[id] || resumo[String(id)];
      if (!lin) { emitir('varredura', Object.assign(info, { situacao: 'fora-do-mercado' })); continue; }
      info.minOuro = Number(lin.minGold || 0);
      info.minGemas = Number(lin.minOrb || 0);
      // cada moeda cujo menor preço cabe no teto vira um pedido de vendedores (se as duas cabem, pede as duas:
      // antes só pedia o ouro e as ofertas em gemas nunca eram avaliadas)
      const moedas = [];
      if (r.maxOuro > 0 && info.minOuro > 0 && info.minOuro <= r.maxOuro) moedas.push('gold');
      if (r.maxGemas > 0 && info.minGemas > 0 && info.minGemas <= r.maxGemas) moedas.push('orb');
      if (!(r.maxOuro > 0) && !(r.maxGemas > 0)) info.situacao = 'sem-teto';
      else if (moedas.length) {
        // pula a moeda em que o saldo conhecido não paga nem a oferta mais barata: a compra seria recusada de qualquer jeito
        const pagaveis = moedas.filter((m) => {
          const saldoMoeda = m === 'gold' ? saldo.gold : saldo.gemas;
          const minimo = m === 'gold' ? info.minOuro : info.minGemas;
          return !(saldoMoeda >= 0 && saldoMoeda < minimo);
        });
        if (!pagaveis.length) info.situacao = 'sem-saldo';
        else {
          info.situacao = 'dentro';
          if (varrendo()) for (const m of pagaveis) enviar({ t: 'market.item', itemId: id, moeda: m });
        }
      }
      else info.situacao = 'acima';
      emitir('varredura', info);
    }
  }

  function casar(an, ficha, itemId, ehPokemon, moeda, preco) {
    const teto = (r) => (moeda === 'gold' ? Number(r.maxOuro || 0) : Number(r.maxGemas || 0));
    const cabe = (r) => teto(r) > 0 && preco <= teto(r);
    const nomePoke = String(an.pokemonNome || (ficha && ficha.nome) || an.nome || '');

    for (const r of cfg.rules) {
      if (!r.active) continue;
      const chave = String(r.id);
      const rest = restante(r, chave);
      if (rest <= 0) continue;

      if (r.tipo === 'item' && itemId && idDoAlvo(r) === itemId && cabe(r)) {
        return { chave, restante: rest, nome: (catalogo[itemId] && catalogo[itemId].name) || r.alvoNome || ('Item #' + itemId), desc: 'Regra: ' + (r.alvoNome || itemId) };
      }
      if (r.tipo === 'pokemon' && ehPokemon) {
        // regra agendada para UM anúncio (popup do RMT): vale só para aquele id, nunca por espécie
        if (r.anuncioId) {
          if (Number(r.anuncioId) === Number(an.id) && cabe(r)) return { chave, restante: rest, nome: nomePoke, desc: 'Agendado: anúncio ' + r.anuncioId };
          continue;
        }
        const nomeRegra = String(r.alvoNome || '').toLowerCase().trim();
        const porId = r.alvoId && ficha && Number(ficha.speciesId) === Number(r.alvoId);
        const porNome = nomeRegra && nomePoke.toLowerCase().includes(nomeRegra);
        if ((porId || porNome) && cabe(r)) return { chave, restante: rest, nome: nomePoke, desc: 'Regra: ' + (r.alvoNome || r.alvoId) };
      }
    }

    if (ehPokemon) {
      const g = cfg.global || {};
      const shiny = !!(an.shiny || an.isShiny || (ficha && (ficha.shiny || ficha.isShiny)) || /shiny/i.test(nomePoke));
      const pot = Number(an.potencia || (ficha && ficha.potencia) || 1);
      const nota = Number((ficha && ficha.nota) || an.nota || 0);
      const tentar = (chave, conf, desc) => {
        if (!conf) return null;
        const rest = restante(conf, chave);
        if (rest <= 0 || !cabe(conf)) return null;
        return { chave, restante: rest, nome: nomePoke, desc };
      };
      return (shiny && tentar('g:shiny', g.shiny, 'Shiny'))
        || (pot >= 5 && tentar('g:p5', g.p5, 'P5'))
        || (g.nota && Number(g.nota.min) > 0 && nota >= Number(g.nota.min) && tentar('g:nota', g.nota, 'Nota ' + nota))
        || null;
    }
    return null;
  }

  function avaliar(lista) {
    const agora = Date.now();
    for (const an of lista) {
      if (!an) continue;
      const id = Number(an.id);
      if (!id || confirmada[id] || compras[id] || timers[id] || (bloqueado[id] && bloqueado[id] > agora)) continue;
      if (an.estado && an.estado !== 'aberto') continue;
      if (an.comprador) continue;
      if (an.tipo === 'diamante' || Number(an.itemId) === 999999) continue;

      const preco = Number(an.preco) || 0;
      if (!(preco > 0)) continue;
      const moedaRaw = String(an.moeda || 'gold').toLowerCase();
      const moeda = ehOuro(moedaRaw) ? 'gold' : (ehGema(moedaRaw) ? 'orb' : null);
      if (!moeda) continue;

      const ficha = an.ficha || null;
      const itemId = Number(an.itemId || (ficha && ficha.itemId) || 0);
      const ehPokemon = !itemId && !!(an.pokemonNome || (ficha && ficha.speciesId) || an.tipo === 'pokemon');
      const alvo = casar(an, ficha, itemId, ehPokemon, moeda, preco);
      if (alvo) agendar(an, id, moedaRaw, moeda, preco, alvo);
    }
  }

  // ---------- compra ----------
  function agendar(an, id, moedaRaw, moeda, preco, alvo) {
    if (!cfg.enabled) return;
    const disponivel = moeda === 'gold' ? saldo.gold : saldo.gemas;
    if (disponivel < 0) return;                                   // saldo desconhecido: tenta no próximo ciclo
    const dados = { id, nome: alvo.nome, preco, moeda: moedaRaw, detalhe: alvo.desc };
    if (disponivel < preco) {
      bloqueado[id] = Date.now() + 20000;
      log('SALDO_INSUFICIENTE', Object.assign(dados, { detalhe: 'saldo ' + disponivel + ' < preço ' + preco }));
      return;
    }
    const qtd = Math.min(Math.max(1, Number(an.qtd) || 1), alvo.restante, Math.floor(disponivel / preco));
    if (qtd <= 0) return;
    dados.qtd = qtd;

    if (cfg.dryRun) {
      bloqueado[id] = Date.now() + 300000;
      log('SIMULADO', dados);                                     // nada é enviado
      return;
    }

    bloqueado[id] = Date.now() + 20000;
    // Agendar NÃO é comprar: só reserva a quantidade. Ela passa a contar como comprada quando o servidor confirmar
    // (e a reserva é devolvida se a compra for perdida ou cancelada).
    reservado[alvo.chave] = (reservado[alvo.chave] || 0) + qtd;
    const compra = { id, qtd, chave: alvo.chave, dados, enviadoEm: 0, veredito: 0 };
    compras[id] = compra;

    // anúncio em carência: só dispara depois da liberação (relógio do servidor)
    const compravelEm = Number(an.compravelEm || an.compravelEmMs || 0);
    const espera = compravelEm - agoraSrv();
    const base = espera > 50 ? espera + 100 : 0;
    log('AGENDADO', Object.assign({}, dados, { detalhe: base ? 'libera em ' + Math.ceil(espera / 1000) + 's' : 'comprando agora' }));

    const agendados = [];
    if (base === 0) disparar(id, qtd, preco, moedaRaw, dados, false);   // já liberado: sai na hora
    else agendados.push(setTimeout(() => disparar(id, qtd, preco, moedaRaw, dados, false), base));
    agendados.push(setTimeout(() => disparar(id, qtd, preco, moedaRaw, dados, true), base + 600));
    agendados.push(setTimeout(() => {
      disparar(id, qtd, preco, moedaRaw, dados, true);
      delete timers[id];
    }, base + 1400));
    timers[id] = agendados;
    // veredito: passou a última tentativa + folga e o servidor não confirmou ESTA compra
    compra.veredito = setTimeout(() => perderCompra(compra), base + 3400);
  }

  function disparar(id, qtd, preco, moedaRaw, dados, reforco) {
    const c = compras[id];
    if (!c || !cfg.enabled || cfg.dryRun) return;   // sem compra em andamento (já confirmada, perdida ou cancelada): não envia
    const ok = enviar({ t: 'market.comprar', id, qtd, preco, moeda: moedaRaw });
    if (ok && !c.enviadoEm) c.enviadoEm = Date.now();
    if (!ok && !reforco) log('SEM_CONEXAO', dados);   // DISPARADO/REFORCO não vão mais para o registro
  }

  // encerra a compra em andamento (qualquer desfecho): para os timers e devolve a reserva
  function liberarCompra(c) {
    clearTimeout(c.veredito);
    (timers[c.id] || []).forEach(clearTimeout);
    delete timers[c.id];
    if (compras[c.id] === c) delete compras[c.id];
    reservado[c.chave] = Math.max(0, (reservado[c.chave] || 0) - c.qtd);
  }

  function perderCompra(c) {
    if (compras[c.id] !== c) return;   // já foi confirmada ou cancelada
    const enviou = !!c.enviadoEm;
    liberarCompra(c);
    bloqueado[c.id] = Date.now() + 20000;
    if (enviou) log('PERDIDO', Object.assign({}, c.dados, { detalhe: 'outra pessoa levou ou a compra não foi confirmada' }));
  }

  function confirmarCompra(c, descricao) {
    liberarCompra(c);
    confirmada[c.id] = true;
    usado[c.chave] = (usado[c.chave] || 0) + c.qtd;       // só agora conta como comprada
    emitir('comprada', { chave: c.chave, qtd: c.qtd });
    log('CONFIRMADO', Object.assign({}, c.dados, { id: c.id, detalhe: descricao || 'compra confirmada pelo servidor' }));
  }

  // ---------- quem é o dono de uma confirmação ----------
  // O jogo avisa a compra com { k: 'marketComprado', descricao: '3× Bronze Boss Token' } e não diz de QUAL pedido foi.
  // Antes a confirmação ia para "a última compra disparada", então uma compra manual (ou de outra conta/anúncio)
  // marcava o agendamento errado como confirmado e o certo aparecia como PERDIDO. Agora só pode receber a confirmação
  // quem JÁ ENVIOU o pedido ao servidor e bate com a descrição (nome e quantidade); se mais de um bate, vale o que foi
  // enviado primeiro (o servidor atende na ordem). Agendado que ainda espera a liberação nunca recebe confirmação.
  const norm = (t) => String(t == null ? '' : t).toLowerCase().replace(/\s+/g, ' ').trim();
  const mesmoNome = (a, b) => !!a && !!b && (a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0);
  function lerDescricao(desc) {
    const t = String(desc == null ? '' : desc).trim();
    const m = t.match(/^([\d.,]+)\s*[×xX]\s*(.+)$/);
    if (m) return { qtd: parseInt(m[1].replace(/[.,]/g, ''), 10) || 0, nome: norm(m[2]) };
    return { qtd: 0, nome: norm(t) };
  }
  let eventoLogado = false;
  function tratarConfirmacao(e) {
    if (!eventoLogado) { eventoLogado = true; console.log('[sniper] exemplo de marketComprado:', JSON.stringify(e).slice(0, 400)); }
    const desc = e && e.descricao;
    const d = lerDescricao(desc);
    const cands = [];
    for (const id of Object.keys(compras)) {
      const c = compras[id];
      if (!c.enviadoEm) continue;
      if ((!d.nome || mesmoNome(norm(c.dados.nome), d.nome)) && (!d.qtd || d.qtd === c.qtd)) cands.push({ quando: c.enviadoEm, compra: c });
    }
    const m = manualPendente;
    if (m && (!m.nome || !d.nome || mesmoNome(m.nome, d.nome)) && (!d.qtd || d.qtd === m.qtd)) cands.push({ quando: m.enviadoEm, manual: true });
    if (!cands.length && m && m.tipo === 'pokemon') cands.push({ quando: m.enviadoEm, manual: true });   // a descrição de Pokémon pode não trazer o nome
    if (!cands.length) return;                     // compra feita fora do sniper e do painel RMT (ex.: direto no jogo)
    if (!d.nome && cands.length > 1) return;       // descrição vazia e vários candidatos: não dá para saber de quem é
    cands.sort((a, b) => a.quando - b.quando);
    const dono = cands[0];
    if (dono.manual) confirmarManual(desc);
    else confirmarCompra(dono.compra, desc);
  }

  // ---------- loja: compra direta pelo socket ----------
  // Mensagem do jogo: {"t":"shop.buy","kind":"ball"|"item","id":N,"qty":N}
  const QTD_MAX_LOJA = 1000000;
  const ESPERA_RESPOSTA_LOJA = 1500;    // quanto esperar uma resposta reconhecida antes de devolver "enviado, sem confirmação"
  const pedidosLoja = [];               // pedidos esperando resposta, na ordem de envio: { reqId, timer }

  function responderLoja(pedido, dados) {
    clearTimeout(pedido.timer);
    const i = pedidosLoja.indexOf(pedido);
    if (i >= 0) pedidosLoja.splice(i, 1);
    emitir('loja', Object.assign({ reqId: pedido.reqId }, dados));
  }

  function comprarLoja(d) {
    const reqId = String(d.reqId || '');
    if (!reqId) return;
    const kind = d.kind;
    const id = Math.floor(Number(d.id));
    const qty = Math.floor(Number(d.qty));
    const falha = (erro) => emitir('loja', { reqId, ok: false, erro });
    if (kind !== 'ball' && kind !== 'item') return falha('Tipo de item inválido.');
    if (!(id > 0) || !(qty > 0) || qty > QTD_MAX_LOJA) return falha('Id ou quantidade inválidos.');

    const pedido = { reqId, timer: 0, vistos: {} };
    // sem resposta reconhecida: considera enviado (o app confere relendo o estoque) e devolve os tipos de
    // pacote que chegaram nesse intervalo, para descobrir qual é a resposta real do jogo
    pedido.timer = setTimeout(
      () => responderLoja(pedido, { ok: true, semResposta: true, vistos: Object.keys(pedido.vistos) }),
      ESPERA_RESPOSTA_LOJA,
    );
    pedidosLoja.push(pedido);
    if (!enviar({ t: 'shop.buy', kind, id, qty })) responderLoja(pedido, { ok: false, erro: 'Sem conexão com o jogo.' });
  }

  // resposta do servidor: qualquer pacote "shop.*"/"loja.*" (ou de erro) enquanto há pedido pendente.
  // Se a resposta real do jogo for outra, ajuste aqui (veja o que a CAPTURA mostra para o shop.buy).
  function tentarResponderLoja(p) {
    const t = String(p.t || '');
    for (const pd of pedidosLoja) if (Object.keys(pd.vistos).length < 12) pd.vistos[t || '(sem t)'] = true;
    const erro = p.ok === false || !!p.erro || !!p.error || /^(erro|error)$/i.test(t) || /\.(erro|error|fail)/i.test(t);
    if (!erro && !/^(shop|loja|store)\./i.test(t)) return;
    const pedido = pedidosLoja[0];
    if (!pedido) return;
    responderLoja(pedido, erro
      ? { ok: false, erro: String(p.msg || p.mensagem || p.erro || p.error || 'O jogo recusou a compra.') }
      : { ok: true, resposta: t });
  }

  // ---------- config vinda do app ----------
  function aplicarConfig(c) {
    cfg = {
      enabled: c && c.enabled === true,
      dryRun: !c || c.dryRun !== false,                           // só vira compra real com dryRun:false explícito
      rules: c && Array.isArray(c.rules) ? c.rules : [],
      global: (c && c.global) || {},
    };
    // contador de unidades: normalmente só sobe; um carimbo `zerarEm` mais novo (botão "zerar") o reinicia
    const sincronizar = (chave, item) => {
      const zerar = Number(item.zerarEm) || 0;
      if (zerar > (zerouEm[chave] || 0)) {
        zerouEm[chave] = zerar;
        usado[chave] = Number(item.comprados) || 0;
      } else {
        usado[chave] = Math.max(usado[chave] || 0, Number(item.comprados) || 0);
      }
    };
    for (const r of cfg.rules) sincronizar(String(r.id), r);
    for (const k of ['shiny', 'p5', 'nota']) if (cfg.global[k]) sincronizar('g:' + k, cfg.global[k]);
    if (!cfg.enabled) {
      Object.keys(timers).forEach((id) => { timers[id].forEach(clearTimeout); delete timers[id]; });
      // o que ainda nem foi enviado ao servidor é descartado (devolve a reserva); o que já saiu segue até o veredito
      for (const id of Object.keys(compras)) if (!compras[id].enviadoEm) liberarCompra(compras[id]);
    }
    emitir('pronto', { enabled: cfg.enabled, dryRun: cfg.dryRun, socket: !!jogoWs });
  }

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (d && d.source === 'PM_APP' && d.tipo === 'config') aplicarConfig(d.cfg);
    if (d && d.source === 'PM_APP' && d.tipo === 'loja') comprarLoja(d);
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'pedir') pedirMercado(d.msg);
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'comprar') comprarManual(d);
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'abrir') abrirNoJogo(d);
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'anunciar') anunciarItem(d);
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'anunciarPokemon') anunciarPokemon(d);
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'querPokemons') {   // a aba "Anunciar Pokémon" abriu/fechou
      querPokes = !!d.ligar;
      if (querPokes && meusPokes.size) { sujoPokes = true; avisarPokemons(); }   // abriu: manda o que já se sabe
    }
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'abrirAnunciar') abrirTelaAnunciar(d);
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'removerAnuncio') mudarMeuAnuncio(d, 'remover');
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'editarAnuncio') mudarMeuAnuncio(d, 'editar');
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'vendas') pedirVendas(d.pagina);
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'meus') pedirMeus(d.pedido);
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'definirMeus') definirPedidoMeus(d.pedido);
  });

  // ---------- ícones vistos na tela do jogo ----------
  // As linhas do jogo trazem o id do item e a imagem real: <button data-item="70040"><span class="cmi-ico"><img src="/img/itens/casa-comum.png">.
  // Lê isso a cada 2 s (só avisa o app quando aparece ícone novo ou muda um).
  const iconesVistos = {};
  setInterval(() => {
    try {
      const novos = [];
      for (const el of document.querySelectorAll('[data-item]')) {
        const id = Number(el.getAttribute('data-item'));
        if (!id) continue;
        const img = el.querySelector('img');
        const src = img && (img.getAttribute('src') || '');
        const doAttr = (el.querySelector('[data-ico]') || {}).getAttribute ? el.querySelector('[data-ico]').getAttribute('data-ico') : '';
        const bruto = src || (/^img:/i.test(doAttr || '') ? doAttr : '');
        if (!bruto) continue;
        const url = urlAbsoluta(bruto);
        if (url && iconesVistos[id] !== url) { iconesVistos[id] = url; novos.push({ id, icone: url }); }
      }
      if (novos.length) emitir('icones', { itens: novos });
    } catch (e) { /* ignora */ }
  }, 2000);

  // ---------- varredura do mercado ----------
  // Todo anúncio novo (e todo preço editado) entra em cooldown, e a compra é agendada para o instante da liberação (ver agendar/disparar).
  // Então a varredura só precisa DESCOBRIR o anúncio durante o cooldown: não há por que pedir tudo a cada 3 s.
  //   itens: lista resumida de itens | recentes: Pokémon por "adicionados recentemente" (acha os anúncios novos) | preco: Pokémon por menor preço (ouro e gemas)
  // Pode ser trocado em cfg.intervalos = { itens, recentes, preco } (em ms; mínimo 3000).
  const intervalos = () => {
    const c = cfg.intervalos || {};
    const ms = (v, padrao) => Math.max(3000, Number(v) || padrao);
    return { itens: ms(c.itens, 10000), recentes: ms(c.recentes, 10000), preco: ms(c.preco, 30000) };
  };
  const ultimaVarredura = { itens: 0, recentes: 0, ouro: 0, gemas: 0 };
  const venceu = (chave, ms) => {
    const agora = Date.now();
    if (agora - ultimaVarredura[chave] < ms - 400) return false;
    ultimaVarredura[chave] = agora;
    return true;
  };
  // Qual moeda as regras de Pokémon/globais usam: a lista da moeda que ninguém usa nunca resulta em compra, então não é pedida.
  const tetosPokemon = () => {
    const g = cfg.global || {};
    const confs = cfg.rules.filter((r) => r.active && r.tipo === 'pokemon').concat([g.shiny, g.p5, g.nota].filter(Boolean));
    return { ouro: confs.some((c) => Number(c.maxOuro) > 0), gemas: confs.some((c) => Number(c.maxGemas) > 0) };
  };
  let tique = 0;
  setInterval(() => {
    tique++;
    if (tique % 3 === 0) atualizarSaldoDaTela();   // o saldo continua sendo lido a cada 3 s
    if (!cfg.enabled || !jogoWs) return;
    if (!varrendo()) return;   // o jogo pediu calma: sem varredura agora (ver "limite de mensagens")
    const iv = intervalos();
    const ativas = cfg.rules.filter((r) => r.active);
    const g = cfg.global || {};
    if (ativas.some((r) => r.tipo === 'item') && venceu('itens', iv.itens)) enviar({ t: 'market.itens' });
    if (ativas.some((r) => r.tipo === 'pokemon') || g.shiny || g.p5 || g.nota) {
      const teto = tetosPokemon();
      const fila = [];
      if ((teto.ouro || teto.gemas) && venceu('recentes', iv.recentes)) fila.push({ t: 'market.listar', tipo: 'pokemon', ordem: 'recentes', moeda: '', busca: '', criterios: [], elemento: '' });
      if (teto.ouro && venceu('ouro', iv.preco)) fila.push({ t: 'market.listar', tipo: 'pokemon', ordem: 'menor_preco', moeda: 'gold', busca: '', criterios: [], elemento: '' });
      if (teto.gemas && venceu('gemas', iv.preco)) fila.push({ t: 'market.listar', tipo: 'pokemon', ordem: 'menor_preco', moeda: 'orb', busca: '', criterios: [], elemento: '' });
      // um pedido por vez, espaçados, sem colidir com o pedido de itens
      fila.forEach((msg, n) => setTimeout(() => {
        if (!cfg.enabled || !varrendo()) return;
        enviarSemColidir(msg, 'sniper');
      }, 700 * (n + 1)));
    }
  }, 1000);

  emitir('instalado', {});
}

// Roda no preload do webview.
function instalarGameTap() {
  const avisarApp = (tipo, dados) => ipcRenderer.sendToHost('pm-tap', { tipo, dados: dados || {} });

  // 1) escuta primeiro: assim nada que a página mandar ao ser injetada se perde
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (d && d.source === 'PM_TAP') avisarApp(d.tipo, d.dados);   // página -> app React
  });
  ipcRenderer.on('pm-sniper-config', (_e, cfg) => {               // app React -> página
    window.postMessage({ source: 'PM_APP', tipo: 'config', cfg }, '*');
  });
  ipcRenderer.on('pm-loja', (_e, pedido) => {                     // app React -> página: compra na loja
    window.postMessage({ source: 'PM_APP', tipo: 'loja', ...pedido }, '*');
  });
  ipcRenderer.on('pm-mercado', (_e, pedido) => {                  // app React -> página: leitura do mercado (painel RMT)
    window.postMessage({ source: 'PM_APP', tipo: 'mercado', ...pedido }, '*');
  });

  // 2) avisa o app que o preload carregou (o app responde mandando a config)
  avisarApp('preload');

  // 3) injeta o leitor no mundo principal, antes do jogo abrir o WebSocket
  try {
    Promise.resolve(webFrame.executeJavaScript(`(${dentroDaPagina.toString()})()`))
      .catch((err) => avisarApp('erro', { etapa: 'injetar', msg: String((err && err.message) || err) }));
  } catch (err) {
    avisarApp('erro', { etapa: 'injetar', msg: String((err && err.message) || err) });
  }
}

try {
  instalarGameTap();
} catch (err) {
  ipcRenderer.sendToHost('pm-tap', {
    tipo: 'erro',
    dados: { etapa: 'instalar', msg: String((err && err.message) || err) },
  });
}

// ====================== VOLUME ======================
const PATCH = `(() => {
  if (window.__pmInstalled) return;
  window.__pmInstalled = true;
  let master = 1;

  // WebAudio: redireciona o destination para um GainNode mestre
  const Base = window.BaseAudioContext;
  let applyWebAudio = () => {};
  if (Base) {
    const desc = Object.getOwnPropertyDescriptor(Base.prototype, 'destination');
    const masters = new Set();   // WeakRef de GainNode: não segura contextos de áudio que o jogo já descartou
    const byCtx = new WeakMap();
    Object.defineProperty(Base.prototype, 'destination', {
      configurable: true,
      get() {
        let g = byCtx.get(this);
        if (!g) {
          const real = desc.get.call(this);
          g = this.createGain();
          g.gain.value = master;
          g.connect(real);
          byCtx.set(this, g);
          masters.add(new WeakRef(g));
        }
        return g;
      },
    });
    applyWebAudio = () => masters.forEach((ref) => {
      const g = ref.deref();
      if (!g) { masters.delete(ref); return; }
      g.gain.value = master;
    });
  }

  // <audio>/<video>: volume final = volume do jogo x volume mestre
  const vol = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
  const bases = new WeakMap();
  const medias = new Set();   // WeakRef de <audio>/<video>: antes era Set de elementos e cada efeito sonoro ficava preso na memória para sempre
  const vistos = new WeakSet();
  const lembrar = (el) => { if (vistos.has(el)) return; vistos.add(el); medias.add(new WeakRef(el)); };
  const clamp = (n) => Math.max(0, Math.min(1, n));
  if (vol) {
    Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
      configurable: true,
      get() { return bases.has(this) ? bases.get(this) : vol.get.call(this); },
      set(v) {
        bases.set(this, v);
        lembrar(this);
        vol.set.call(this, clamp(v * master));
      },
    });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      lembrar(this);
      if (!bases.has(this)) bases.set(this, vol.get.call(this));
      vol.set.call(this, clamp(bases.get(this) * master));
      return play.apply(this, arguments);
    };
  }

  window.__pmSetVolume = (v) => {
    master = clamp(Number(v));
    applyWebAudio();
    medias.forEach((ref) => {
      const el = ref.deref();
      if (!el) { medias.delete(ref); return; }   // já foi coletado: tira a entrada
      const base = bases.has(el) ? bases.get(el) : 1;
      vol.set.call(el, clamp(base * master));
    });
    document.querySelectorAll('audio,video').forEach((el) => {
      if (!bases.has(el)) bases.set(el, vol.get.call(el));
      lembrar(el);
      vol.set.call(el, clamp(bases.get(el) * master));
    });
  };
})();`;

// Injeta direto no mundo principal da página (funciona com ou sem contextIsolation e ignora CSP)
try {
  webFrame.executeJavaScript(PATCH);
} catch (e) {
  /* ignora */
}

// O app envia o volume por IPC: webview.send('pm-volume', 0.5)
ipcRenderer.on('pm-volume', (_event, v) => {
  webFrame
    .executeJavaScript(`window.__pmSetVolume && window.__pmSetVolume(${Number(v)})`)
    .catch(() => {});
});
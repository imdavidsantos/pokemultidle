// Roda DENTRO de cada conta (webview), antes do jogo carregar, a cada página/navegação.
// 1) Leitor do WebSocket do jogo: consulta do mercado (RMT, sem comprar nem anunciar) e canais parceiros
// 2) Controle de volume para WebAudio e <audio>/<video>

const { ipcRenderer, webFrame } = require('electron');

// ====================== LEITOR DO JOGO ======================
function dentroDaPagina() {
  const WS = window.WebSocket;
  const originalSend = WS.prototype.send;
  const emitir = (tipo, dados) => window.postMessage({ source: 'PM_TAP', tipo, dados }, '*');

  // MODO DESCOBERTA: manda ao app o que o PRÓPRIO jogo envia ao servidor.
  const CAPTURA = false;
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

  let jogoWs = null;
  const saldo = { gold: -1, gemas: -1, diamonds: -1 };
  const doPacote = { gold: false, gemas: false, diamonds: false };   // o pacote já trouxe este saldo? (senão lê da tela)
  const catalogo = {};                  // itemId -> { id, name, cat, neg } (aprendido do jogo)
  let ultimoSaldo = '';
  let nivelTreinador = 0;               // estado.level do jogo (usado pela ficha do painel RMT)
  let ultimoSaldoEm = 0;
  // Fila dos pedidos de leitura do mercado enviados ao jogo. O jogo responde com pacotes "market" sem dizer a qual pedido
  // pertencem, então guardamos QUEM pediu ('rmt' ou outra) e casamos cada resposta com o pedido mais antigo do mesmo tipo.
  // Assim uma resposta nunca é entregue a quem não pediu.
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
        pedidosMercado.push({ tipo, origem: origem || 'app', itemId: Number(obj.itemId) || 0, moeda: String(obj.moeda == null ? '' : obj.moeda), pagina: Number(obj.pagina) || 0, t: Date.now() });
        if (pedidosMercado.length > 60) pedidosMercado.splice(0, pedidosMercado.length - 60);
      }
      return true;
    } catch (_) { return false; }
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
    timerMeus = setTimeout(() => { pedirMeus(); }, ms);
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
      let p;
      try { p = JSON.parse(ev.data); } catch (_) { return; }
      if (!p || typeof p !== 'object') return;
      contar(p);
      if (CAPTURA) {
        const tp = typeof p.t === 'string' ? p.t : '(sem t)';
        const interessa = false;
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
  // o socket do jogo também é reconhecido pelo que ele envia (ex.: ping), sem esperar chegar um pacote "estado"
  function adotar(sock, dado) {
    if (jogoWs && jogoWs.readyState === 1) return;
    if (typeof dado !== 'string' || dado.indexOf('{"t":') !== 0 || String(sock.url || '').indexOf('pokeidle.io') < 0) return;
    jogoWs = sock;
    emitir('conectado', { url: String(sock.url) });
  }
  WS.prototype.send = function (...a) { observar(this); adotar(this, a[0]); capturar('saida', a[0]); aprenderPedidoMeus(a[0]); return originalSend.apply(this, a); };

  // ---------- saldo ----------
  const numero = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : null);
  let huntAtual;
  let saldoPendente = 0;
  function avisarSaldo(huntSlug) {
    if (huntSlug !== undefined) huntAtual = huntSlug;
    const resumo = JSON.stringify([saldo.gold, saldo.gemas, saldo.diamonds, huntAtual, nivelTreinador]);
    if (resumo === ultimoSaldo) return;
    const espera = 2000 - (Date.now() - ultimoSaldoEm);
    if (espera > 0) {                       // no máximo 1 aviso a cada 2 s; a mudança sai quando a janela fecha
      if (!saldoPendente) saldoPendente = setTimeout(() => { saldoPendente = 0; avisarSaldo(); }, espera + 10);
      return;
    }
    ultimoSaldo = resumo;
    ultimoSaldoEm = Date.now();
    emitir('saldo', { gold: saldo.gold, gemas: saldo.gemas, diamonds: saldo.diamonds, huntSlug: huntAtual, nivelTreinador });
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

  // o jogo manda o fim dos bônus na hora do servidor: converte para o relógio do PC
  let ajusteRelogio = 0;
  function lerBonus(est, completo) {
    if (Number(est.servidorAgora)) ajusteRelogio = Number(est.servidorAgora) - Date.now();
    const dados = { completo };
    for (const p of ['twitch', 'kick']) {
      const info = est[p];
      if (!info || typeof info !== 'object') continue;
      dados[p] = {};
      if ('vinculado' in info) dados[p].vinculado = info.vinculado === true;
      if ('bonus' in info) {
        dados[p].fim = {};
        for (const tipo of ['xp', 'captura', 'shiny']) {
          const fim = Number(info.bonus && info.bonus[tipo]) || 0;
          if (fim > 0) dados[p].fim[tipo] = fim - ajusteRelogio;
        }
      }
    }
    if (completo || dados.twitch || dados.kick) emitir('bonus', dados);
  }

  // Canais parceiros: o jogo manda a lista em estado.kick.oficiais e estado.twitch.oficiais
  function lerParceiros(est) {
    for (const p of ['twitch', 'kick']) {
      const oficiais = est[p] && est[p].oficiais;
      if (Array.isArray(oficiais) && oficiais.length) emitir(p + 'Parceiros', { oficiais });
    }
  }

  function processar(p) {
    const est = p.estado || (p.payload && p.payload.estado) || (p.t === 'estado' ? p : null);

    if (est) { lerInventario(est); lerParceiros(est); lerBonus(est, p.t === 'welcome' || !!est.cheio); }
    const fonte = est || (typeof p.gold === 'number' ? p : null);
    if (fonte) {
      if (numero(fonte.level) > 0) nivelTreinador = fonte.level;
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


    if (p.t === 'market' && String(p.aba || '') === 'historico') encaminharVendas(p);   // vendas da própria conta: só leitura, vai ao painel RMT

    if (p.t === 'market' && String(p.aba || '') === 'meus') { aprenderPelaResposta(); encaminharMeus(p); }   // lista dos meus anúncios: só leitura, vai ao painel RMT

    if (p.t === 'market') {
      const origem = origemDaResposta(p);
      if (origem === 'rmt') encaminharMercado(p);   // resposta de um pedido da aba RMT: só o painel usa
      else aprenderItemDoMercado(p);                // pacote da própria tela do jogo: só guarda o nome do item
    }
  }

  function aprenderItemDoMercado(p) {
    if (String(p.aba || '') !== 'item' || !Array.isArray(p.linhas)) return;
    const itemId = Number(p.itemId || 0);
    const ficha = (p.linhas.find((l) => l && l.ficha && l.ficha.nome) || {}).ficha;
    if (itemId && ficha) aprender([{ id: itemId, name: ficha.nome, category: ficha.categoria }], true);
  }

  // ---------- pedidos vindos do app (sempre disparados por um clique) ----------
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (d && d.source === 'PM_APP' && d.tipo === 'mercado' && d.acao === 'pedir') pedirMercado(d.msg);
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

  // o saldo continua sendo lido a cada 3 s
  setInterval(atualizarSaldoDaTela, 3000);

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
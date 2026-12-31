// Comandos do console do modo Node. Cada console aberto tem a sua sessão (por causa da confirmação do "sair").

const num = (v) => (v == null ? '-' : Number(v).toLocaleString('pt-BR'));
const curto = (v) => (v == null ? '-' : new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 2 }).format(v));
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tempo = (ms) => { const m = Math.ceil(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
const campo = (rotulo, valor) => `  ${rotulo.padEnd(28)} ${valor}`;
const titulo = (texto) => `\n  -- ${texto} --`;
const lista = (itens, vazio = 'Nenhum') => (itens.length ? itens.map((d) => campo(d.nome, num(d.qtd))) : [`  ${vazio}`]);

const AJUDA = [
  ['status', 'resumo de todas as contas'],
  ['detalhes [conta]', 'tudo de uma vez'],
  ['conta [conta]', 'ouro, gemas e diamantes'],
  ['boost [conta] [ativos|desligados]', 'bônus da Twitch e da Kick e o tempo que falta. Ex: boost ativos'],
  ['progresso [conta]', 'hunt, níveis e XP por hora'],
  ['sessao [conta]', 'o que foi feito desde que o farm começou'],
  ['pvp [conta]', 'ranking, formação e últimas partidas'],
  ['historico [conta]', 'as últimas 12 vendas e compras juntas'],
  ['vendas [conta] [pN]', 'vendas no mercado. Ex: vendas 1 p2'],
  ['compras [conta] [pN]', 'compras no mercado. Ex: compras 1 p2'],
  ['bolas [conta]', 'pokébolas no inventário'],
  ['drops [conta]', 'itens que caíram'],
  ['itens [conta]', 'inventário completo'],
  ['buscar <item> [contas]', 'procura um item. Ex: buscar stone 1 3 (sem conta, procura em todas)'],
  ['total', 'ouro, gemas e diamantes somados'],
  ['canais', 'canais parceiros e quem está ao vivo'],
  ['pontos [conta] [twitch|kick]', 'seus pontos em cada canal (sem a plataforma, mostra as duas)'],
  ['recompensas <conta> <twitch|kick> <canal>', 'lista o que dá para resgatar'],
  ['resgatar <conta> <twitch|kick> <canal> <nº> [texto] [quantidade]', 'resgata (pede confirmação; sem quantidade, resgata 1)'],
  ['connect <conta>', 'força a conta a reconectar (ou: rc, reconnect, reconectar)'],
  ['reset [conta]', 'zera tempo, XP, kills, capturas, shiny, drops e gastos (ou: rr, zerar, resetar)'],
  ['miners', 'lives da Twitch e da Kick farmando'],
  ['miner <parar|ligar> <conta> <twitch|kick>', 'para ou religa um miner'],
  ['memoria', 'consumo deste processo'],
  ['limpar', 'volta ao painel e religa a atualização automática (ou: clear, painel)'],
  ['fechar', 'fecha só esta janela (o farm continua)'],
  ['jogar', 'volta para o jogo (pede confirmação)'],
  ['sair', 'para de farmar e encerra tudo (pede confirmação)'],
  ['help', 'mostra esta ajuda'],
];

const SECOES = {
  conta: (s) => [titulo('Conta'), campo('Ouro', num(s.ouro)), campo('Gemas', num(s.gemas)), campo('Diamantes', num(s.diamonds))],

  boost: (s, d, filtro) => {
    const linhas = ['twitch', 'kick'].flatMap((p) => {
    const nome = p === 'kick' ? 'Kick' : 'Twitch';
    const info = s.bonus?.[p];
    if (!info) return [campo(nome, 'aguardando o jogo')];
    const tipos = [['xp', 'XP'], ['captura', 'Captura'], ['shiny', 'Shiny']].map(([id, n]) => [n, (info.fim?.[id] || 0) - Date.now()]);
    if (info.vinculado === false && !tipos.some(([, r]) => r > 0)) return filtro === 'ativos' ? [] : [campo(nome, 'conta não vinculada')];
    return tipos.filter(([, r]) => !filtro || (r > 0) === (filtro === 'ativos'))
      .map(([n, r]) => campo(`${nome} ${n}`, r > 0 ? `falta ${tempo(r)}` : 'desativado'));
    });
    const sufixo = filtro ? ` (só ${filtro})` : '';
    return [titulo(`Bônus da Twitch e da Kick${sufixo}`), ...(linhas.length ? linhas : [`  Nenhum bônus ${filtro === 'ativos' ? 'ativo' : 'desligado'}`])];
  },

  progresso: (s, d) => {
    const nivel = (n) => (n?.nivel == null ? '-' : `${num(n.nivel)}${n.pct == null ? '' : ` (${n.pct}%)`}`);
    const falta = (h) => (h == null ? '-' : h > 999 ? 'mais de 999 h' : tempo(Math.max(1, h * 3600000)));
    const { treinador, pokemon } = d.niveis;
    return [
      titulo('Progresso'),
      campo('Hunt', s.hunt ? s.hunt.replace(/_/g, ' ') : '-'),
      campo('Nível do treinador', nivel(treinador)),
      campo('Próximo nível do treinador', falta(treinador.horas)),
      ...(pokemon ? [
        campo('Pokémon em campo', `${pokemon.nome}${pokemon.shiny ? ' (shiny)' : ''}`),
        campo('Nível do Pokémon', nivel(pokemon)),
        campo('Próximo nível do Pokémon', falta(pokemon.horas)),
      ] : []),
      campo('XP/h do Pokémon', curto(s.xpH)),
      campo('XP/h do treinador', curto(s.xpTreinadorH)),
      campo('Kills/h', num(s.abatesH)),
      campo('Capturas/h', num(s.capturasH)),
    ];
  },

  sessao: (s, d) => [
    titulo('Desde o início do farm ou do último reset'),
    campo('XP do Pokémon', curto(d.sessao.xpPokemon)), campo('XP do treinador', curto(d.sessao.xpTreinador)),
    campo('Saldo de ouro', num(d.sessao.ouro)), campo('Kills', num(d.abates)), campo('Capturas', num(d.capturas)),
    campo('Shiny vistos', num(s.shiny)), campo('Pokébolas jogadas', num(d.arremessos)), campo('Poções usadas', num(d.pocoesUsadas)),
  ],

  pvp: (s, d) => {
    const out = [titulo('PvP')];
    if (!d.pvpInfo) out.push('  O servidor não respondeu ao pedido de histórico e formação.');
    if (!d.pvp) return [...out, '  Sem dados de ranking.'];
    const r = d.pvp;
    out.push(campo('Ranking', `#${num(r.posicao)}`), campo('Liga', `${r.tierId ?? '-'} ${r.divisaoNum ?? ''}`),
      campo('Pontos', num(r.pontos)), campo('Recorde de pontos', num(r.pico)),
      campo('Vitórias / Derrotas', `${num(r.vitorias)} / ${num(r.derrotas)}`), campo('Partidas', num(r.partidas)));
    if (d.pvpInfo) {
      const f = d.pvpInfo.formacao;
      out.push(campo('Formação em uso', f ? `${f.nome} (${num(f.v)}V / ${num(f.d)}D)` : 'não está salva como formação'));
      out.push(titulo(`Últimas ${d.pvpInfo.historico.length} partidas`),
        ...d.pvpInfo.historico.map((h) => campo(`${h.venci ? 'Vitória' : 'Derrota'} - ${h.oponente}`, h.delta > 0 ? `+${h.delta}` : h.delta)));
    }
    return out;
  },

  bolas: (s, d) => [titulo('Pokébolas'), ...lista(d.bolas, 'Nenhuma')],
  drops: (s, d) => [titulo('Drops'), ...lista(d.drops, 'Nenhum ainda')],
  itens: (s, d) => [titulo('Itens no inventário'), ...lista(d.inventario, 'Nenhum item')],
};
const NOMES = { twitch: 'Twitch', kick: 'Kick' };
const MAX_RESGATES = 100; // trava contra um número digitado errado gastar todos os pontos
const PAUSA_RESGATE = 1500; // ms entre um resgate e outro
const FILTROS_BOOST = { ativos: 'ativos', ativo: 'ativos', ligados: 'ativos', desligados: 'desligados', desligado: 'desligados', desativados: 'desligados' };
const APELIDOS = { bonus: 'boost', mercado: 'historico', ajuda: 'help', inventario: 'itens', voltar: 'jogar', reconnect: 'connect', reconectar: 'connect', rc: 'connect', rr: 'reset', zerar: 'reset', resetar: 'reset', cls: 'limpar', clear: 'limpar', painel: 'limpar' };
// o que o Tab completa em cada posição depois do comando
const ARGUMENTOS = {
  ...Object.fromEntries([...Object.keys(SECOES), 'detalhes', 'historico', 'vendas', 'compras', 'connect', 'reset'].map((c) => [c, ['conta']])),
  boost: ['conta', 'filtro'],
  pontos: ['conta', 'plataforma'],
  recompensas: ['conta', 'plataforma', 'canal'],
  resgatar: ['conta', 'plataforma', 'canal'],
  miner: ['acao', 'conta', 'plataforma'],
};

function criarComandos({ contas, miners, avisos, jogar, sair, lojas, controle, slotDe, token, aviso = () => null }) {
  // aceita o nick (ou o começo dele) e o número da conta na ordem do "status"
  function escolher(alvo) {
    if (!alvo) return contas;
    const t = semAcento(alvo);
    if (/^\d+$/.test(t) && contas[t - 1]) return [contas[t - 1]];
    const exata = contas.filter((c) => semAcento(c.status.nome) === t);
    return exata.length ? exata : contas.filter((c) => semAcento(c.status.nome).startsWith(t));
  }
  const cabecalho = ({ status: s }) => `\n=== ${s.nome || s.slot} (${s.estado}) ===${s.aviso ? `\n  ${s.aviso}` : ''}`;

  // uma linha por conta; só quebra (entre os campos) quando não cabe na largura da janela
  function ajustar(partes, largura) {
    const linhas = [];
    let atual = `  ${partes[0]}`;
    for (const parte of partes.slice(1)) {
      if (largura > 0 && atual.length + parte.length + 3 >= largura) { linhas.push(atual); atual = `    ${parte}`; }
      else atual += ` | ${parte}`;
    }
    return [...linhas, atual];
  }

  const linhasFarm = (largura) => contas.flatMap(({ status: s }) => [
    ...ajustar([
      `${s.nome || s.slot}: ${s.estado}`,
      s.hunt || 'sem hunt',
      `XP/h ${curto(s.xpH)}`,
      `Kills/h ${num(s.abatesH)}`,
      `Catch/h ${num(s.capturasH)}`,
      `Shiny vistos ${num(s.shiny)}`,
      s.desde ? tempo(Date.now() - s.desde) : '-',
    ], largura),
    ...(s.aviso ? [`    ${s.aviso}`] : []),
  ]);

  const resumo = (largura) => [
    ...linhasFarm(largura),
    ...[...avisos].map(([nome, msg]) => `  ${nome}: ${msg}`),
  ];

  async function secoes(nomes, alvo, filtro) {
    const escolhidas = escolher(alvo);
    if (!escolhidas.length) return `  Não achei a conta "${alvo}". Use "status" para ver as contas.`;
    const blocos = await Promise.all(escolhidas.map(async (c) => {
      // o PvP só é pedido ao servidor quando o comando mostra PvP
      const d = await c.detalhes(nomes.includes('pvp'));
      return [cabecalho(c), ...nomes.flatMap((n) => SECOES[n](c.status, d, filtro))].join('\n');
    }));
    return blocos.join('\n');
  }

  // na busca, só vale como conta o número, o nick ou um começo de nick com 3+ letras,
  // para palavras curtas do item (como "de") não virarem conta
  const ehConta = (palavra) => {
    const t = semAcento(palavra);
    if (/^\d+$/.test(t) && contas[t - 1]) return true;
    return contas.some((c) => { const nome = semAcento(c.status.nome); return nome === t || (t.length >= 3 && nome.startsWith(t)); });
  };

  // "fire stone 1 deivao" -> item "fire stone" nas contas 1 e deivao (as contas vêm no fim)
  async function buscar(args) {
    const palavras = args.join(' ').split(/[\s,]+/).filter(Boolean);
    let i = palavras.length;
    while (i > 1 && ehConta(palavras[i - 1])) i--;
    const texto = palavras.slice(0, i).join(' ');
    const alvos = palavras.slice(i);
    if (!texto) return '  Exemplos: buscar fire stone | buscar fire stone deivao 2';
    const escolhidas = alvos.length ? [...new Set(alvos.flatMap(escolher))] : contas;
    const soma = new Map();
    const blocos = await Promise.all(escolhidas.map(async (c) => {
      const achados = (await c.detalhes(false)).inventario.filter((item) => semAcento(item.nome).includes(semAcento(texto)));
      achados.forEach((a) => soma.set(a.nome, (soma.get(a.nome) || 0) + a.qtd));
      return [cabecalho(c), ...lista(achados, 'Nada encontrado')].join('\n');
    }));
    if (escolhidas.length > 1 && soma.size) blocos.push([titulo('Total'), ...lista([...soma].map(([nome, qtd]) => ({ nome, qtd })))].join('\n'));
    return blocos.join('\n');
  }

  const linhaMercado = (l) => {
    const moeda = /^(orbs?|gemas?|gems)$/i.test(l.moeda) ? 'gemas' : 'ouro';
    const quando = l.em ? new Date(l.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-';
    const quanto = l.compra ? `pagou ${num(l.bruto || l.valor)} ${moeda}` : `recebeu ${num(l.valor)} ${moeda} (taxa ${num(Math.max(0, l.bruto - l.valor))})`;
    return `  ${quando}  ${l.compra ? 'COMPRA' : 'VENDA '}  ${l.descricao} - ${quanto}${l.outro ? ` - ${l.compra ? 'de' : 'para'} ${l.outro}` : ''}`;
  };

  // \"vendas\", \"vendas 1\", \"vendas 1 p2\" (a página vem no fim)
  async function mercado(args, tipo = 'vendas') {
    const marca = /^p(\d+)$/i.exec(args.at(-1) ?? '');
    const pagina = marca ? Math.max(1, Number(marca[1])) : 1;
    const alvo = (marca ? args.slice(0, -1) : args).join(' ');
    const escolhidas = escolher(alvo);
    if (!escolhidas.length) return `  Não achei a conta "${alvo}". Use "status" para ver as contas.`;
    const blocos = await Promise.all(escolhidas.map(async (c) => {
      const h = await c.historico(pagina - 1, tipo);
      if (!h) return [cabecalho(c), '  O jogo não respondeu ao pedido do histórico.'].join('\n');
      const paginas = h.porPagina ? Math.max(1, Math.ceil(h.total / h.porPagina)) : 1;
      return [cabecalho(c), titulo(`${tipo === 'compras' ? 'Compras' : 'Vendas'} no mercado, página ${pagina} de ${paginas}`), ...(h.linhas.length ? h.linhas.map(linhaMercado) : ['  Nada nesta página.'])].join('\n');
    }));
    return blocos.join('\n');
  }

  const ULTIMAS = 12;
  // junta páginas até ter as últimas 12 de um tipo (ou acabar); null se o jogo não responder
  async function ultimas(c, tipo) {
    const linhas = [];
    for (let pagina = 0; linhas.length < ULTIMAS; pagina++) {
      const h = await c.historico(pagina, tipo);
      if (!h) return null;
      linhas.push(...h.linhas);
      if (!h.linhas.length || !h.porPagina || (pagina + 1) * h.porPagina >= h.total) break;
    }
    return linhas;
  }

  // "historico": vendas e compras juntas, as 12 mais recentes, da mais antiga para a mais nova
  async function historico(args) {
    const alvo = args.join(' ');
    const escolhidas = escolher(alvo);
    if (!escolhidas.length) return `  Não achei a conta "${alvo}". Use "status" para ver as contas.`;
    const blocos = await Promise.all(escolhidas.map(async (c) => {
      const [vendas, compras] = await Promise.all([ultimas(c, 'vendas'), ultimas(c, 'compras')]);
      if (!vendas || !compras) return [cabecalho(c), '  O jogo não respondeu ao pedido do histórico.'].join('\n');
      const linhas = [...vendas, ...compras].sort((a, b) => b.em - a.em).slice(0, ULTIMAS).reverse();
      const nCompras = linhas.filter((l) => l.compra).length;
      const resumoTipos = `${linhas.length - nCompras} vendas, ${nCompras} compras`;
      return [cabecalho(c), titulo(`Últimas ${linhas.length} no mercado (${resumoTipos})`), ...(linhas.length ? linhas.map(linhaMercado) : ['  Nada no histórico.'])].join('\n');
    }));
    return blocos.join('\n');
  }

  const total = () => [
    titulo(`Total de ${contas.length} conta(s)`),
    ...[['Ouro', 'ouro'], ['Gemas', 'gemas'], ['Diamantes', 'diamonds']].map(([n, k]) => campo(n, num(contas.reduce((t, c) => t + (c.status[k] || 0), 0)))),
  ].join('\n');

  // a lista de parceiros é a que o próprio jogo manda para as contas
  function parceiros(plataforma) {
    const mapa = new Map();
    contas.forEach((c) => (c.status.bonus?.[plataforma]?.canais || []).forEach((p) => mapa.set(p.slug, p)));
    return [...mapa.values()].sort((a, b) => Number(b.aoVivo) - Number(a.aoVivo) || a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  const canais = () => Object.keys(NOMES).flatMap((p) => {
    const achados = parceiros(p);
    return [titulo(NOMES[p]), ...(achados.length ? achados.map((x) => campo(x.slug, x.aoVivo ? 'AO VIVO' : 'offline')) : ['  O jogo ainda não mandou a lista.'])];
  }).join('\n');

  async function pontos(args) {
    // a plataforma é opcional e vem no fim: "pontos kick", "pontos 1 twitch"
    const ultima = semAcento(args.at(-1));
    const filtrada = Object.hasOwn(NOMES, ultima);
    const plataformas = filtrada ? [ultima] : Object.keys(NOMES);
    const alvo = (filtrada ? args.slice(0, -1) : args).join(' ');
    const escolhidas = escolher(alvo);
    if (!escolhidas.length) return `  Não achei a conta "${alvo}".`;
    const out = [];
    // uma conta por vez, para a Twitch/Kick não limitar os pedidos
    for (const c of escolhidas) {
      out.push(cabecalho(c));
      for (const p of plataformas) {
        out.push(titulo(NOMES[p]));
        const t = token(p, c);
        if (!t) { out.push('  Sem token salvo para esta conta (cole no painel do app).'); continue; }
        const slugs = parceiros(p).map((x) => x.slug);
        if (!slugs.length) { out.push('  O jogo ainda não mandou a lista de canais.'); continue; }
        const r = await lojas[p].pontos({ token: t }, slugs);
        const saldos = Object.entries(r.saldos || {}).sort((a, b) => b[1].pontos - a[1].pontos);
        out.push(...(saldos.length ? saldos.map(([canal, v]) => campo(canal, `${num(v.pontos)} pts`)) : [`  ${r.mensagem || 'Nenhum saldo.'}`]));
      }
    }
    return out.join('\n');
  }

  // valida "<conta> <twitch|kick> <canal>"; resgate gasta pontos, então a conta tem que ser uma só
  function alvoDaLive([alvo, plat, canal]) {
    const plataforma = semAcento(plat);
    if (!alvo || !Object.hasOwn(NOMES, plataforma) || !canal) return { erro: '  Use: recompensas <conta> <twitch|kick> <canal>' };
    const achadas = escolher(alvo);
    if (achadas.length !== 1) return { erro: achadas.length ? `  "${alvo}" serve para mais de uma conta. Use o número da conta.` : `  Não achei a conta "${alvo}".` };
    const conta = achadas[0];
    const t = token(plataforma, conta);
    if (!t) return { erro: `  Sem token da ${NOMES[plataforma]} salvo para esta conta (cole no painel do app).` };
    const slug = parceiros(plataforma).find((x) => semAcento(x.slug) === semAcento(canal) || semAcento(x.nome) === semAcento(canal))?.slug || canal.toLowerCase();
    return { conta, plataforma, slug, cfg: { token: t }, chave: `${conta.status.slot}:${plataforma}:${slug}` };
  }

  async function miner([acao, alvo, plat]) {
    const plataforma = semAcento(plat);
    const achadas = alvo ? escolher(alvo) : [];
    if (!['parar', 'ligar'].includes(semAcento(acao)) || !Object.hasOwn(NOMES, plataforma) || achadas.length !== 1) return '  Use: miner <parar|ligar> <conta> <twitch|kick>';
    const slot = slotDe(achadas[0]);
    const ligado = controle.ligados().some((m) => m.plataforma === plataforma && String(m.slot) === slot);
    if (semAcento(acao) === 'parar') {
      if (!ligado) return '  Esse miner já está parado.';
      controle.parar(plataforma, slot);
      return `  Miner da ${NOMES[plataforma]} parado.`;
    }
    if (ligado) return '  Esse miner já está ligado.';
    const r = await controle.ligar(plataforma, slot);
    return `  ${r?.mensagem || (r?.ok ? 'Miner ligado.' : 'Não consegui ligar.')}`;
  }

  // o topo do console: mostrado ao abrir, no "limpar" e a cada atualização automática
  const painel = (largura) => [
    ...(aviso() ? [`  AVISO: ${aviso()}`] : []),
    ...linhasFarm(largura),
    '',
    `  Miners: ${miners().map((m) => `${NOMES[m.plataforma]} ${m.slot}`).join(', ') || 'nenhum'}`,
    ...[...avisos].map(([nome, msg]) => `  ${nome}: ${msg}`),
    `  Memória: ${Math.round(process.memoryUsage().rss / 1048576)} MB (sem contar o Python dos miners)`,
  ];

  function reconectar(alvo) {
    const achadas = alvo ? escolher(alvo) : [];
    if (!alvo) return '  Use: connect <conta>';
    if (achadas.length !== 1) return achadas.length ? `  "${alvo}" serve para mais de uma conta. Use o número da conta.` : `  Não achei a conta "${alvo}". Use "status" para ver as contas.`;
    const [conta] = achadas;
    const nome = conta.status.nome || conta.status.slot;
    return conta.reconectar() ? `  Reconectando ${nome}... use "limpar" para acompanhar.` : `  ${nome} ainda está conectando, aguarde.`;
  }

  function zerar(alvo) {
    const escolhidas = escolher(alvo);
    if (!escolhidas.length) return `  Não achei a conta "${alvo}". Use "status" para ver as contas.`;
    escolhidas.forEach((c) => c.zerar());
    return `  Contadores zerados: ${escolhidas.map((c) => c.status.nome || c.status.slot).join(', ')}.`;
  }

  // sugestões para a palavra que está sendo digitada; "continua" diz se ainda vem outra depois dela
  function completar(linha) {
    const palavras = linha.trimStart().split(/\s+/);
    const parcial = palavras.pop();
    const filtrar = (opcoes) => [...new Set(opcoes)].filter((o) => semAcento(o).startsWith(semAcento(parcial)));
    const resposta = (candidatos, continua) => ({ parcial, candidatos, continua });

    if (!palavras.length) {
      if (!parcial) return resposta([], false);
      const nomes = AJUDA.map(([uso]) => uso.split(' ')[0]);
      // os apelidos (clear, ajuda...) só entram quando nenhum nome principal serve
      const achados = filtrar(nomes);
      const candidatos = achados.length ? achados : filtrar(Object.keys(APELIDOS));
      const cmd = APELIDOS[candidatos[0]] || candidatos[0];
      return resposta(candidatos, Boolean(ARGUMENTOS[cmd]) || cmd === 'buscar');
    }

    const digitado = semAcento(palavras[0]);
    const cmd = APELIDOS[digitado] || digitado;
    const args = palavras.slice(1);
    // nick com espaço viraria duas palavras no comando: nesse caso só o número é sugerido
    const nomesContas = () => [
      ...contas.map((c) => c.status.nome).filter((n) => n && !/\s/.test(n)),
      ...contas.map((_, i) => String(i + 1)),
    ];
    // em "buscar" a primeira palavra é o item; as contas vêm depois
    if (cmd === 'buscar') return resposta(args.length && parcial ? filtrar(nomesContas()) : [], false);

    const tipos = Object.hasOwn(ARGUMENTOS, cmd) ? ARGUMENTOS[cmd] : [];
    const tipo = tipos[args.length];
    const plataformas = Object.keys(NOMES);
    // "pontos kick": depois da plataforma não vem mais nada
    if (!tipo || (cmd === 'pontos' && plataformas.includes(semAcento(args[0])))) return resposta([], false);
    const filtros = ['ativos', 'desligados'];
    if (cmd === 'boost' && Object.hasOwn(FILTROS_BOOST, semAcento(args[0]))) return resposta([], false);
    const opcoes = {
      conta: () => [...nomesContas(), ...(cmd === 'pontos' ? plataformas : []), ...(cmd === 'boost' ? filtros : [])],
      filtro: () => filtros,
      plataforma: () => plataformas,
      canal: () => parceiros(semAcento(args[1])).map((p) => p.slug),
      acao: () => ['parar', 'ligar'],
    }[tipo]();
    const candidatos = filtrar(opcoes);
    const terminou = (cmd === 'pontos' && plataformas.includes(candidatos[0])) || (cmd === 'boost' && filtros.includes(candidatos[0]));
    // depois do canal, o "resgatar" ainda pede o número
    return resposta(candidatos, !terminou && (args.length + 1 < tipos.length || cmd === 'resgatar'));
  }

  return function sessao() {
    let pendente = null; // ação esperando y/n
    let largura = 0; // largura da janela, informada pelo console junto com o pedido do painel
    const listadas = new Map(); // o que foi mostrado em "recompensas": o nº do "resgatar" vale para essa lista

    const confirmar = (pergunta, sim, nao) => { pendente = { pergunta, sim, nao }; return { texto: '', pergunta }; };

    async function recompensas(args) {
      const a = alvoDaLive(args);
      if (a.erro) return a.erro;
      const r = await lojas[a.plataforma].recompensas(a.cfg, a.slug);
      if (!r.ok) return `  ${r.mensagem}`;
      if (!r.lista.length) return '  Esse canal não tem recompensas.';
      listadas.set(a.chave, r);
      return [titulo(`${a.conta.status.nome} - ${NOMES[a.plataforma]} ${a.slug}`),
        ...r.lista.map((x, i) => `  ${String(i + 1).padStart(2)}. ${x.titulo} - ${num(x.custo)} pts${x.ativo ? '' : ' (indisponível)'}${x.pedeTexto ? ' (pede texto)' : ''}`),
        '', `  Para resgatar: resgatar ${args[0]} ${a.plataforma} ${a.slug} <nº> [texto] [quantidade]`].join('\n');
    }

    function resgatar(args) {
      const a = alvoDaLive(args);
      if (a.erro) return { texto: a.erro.replace('recompensas <', 'resgatar <').replace('<canal>', '<canal> <nº> [texto] [quantidade]') };
      const l = listadas.get(a.chave);
      if (!l) return { texto: `  Veja a lista antes: recompensas ${args[0]} ${a.plataforma} ${a.slug}` };
      const rec = l.lista[Number(args[3]) - 1];
      if (!rec) return { texto: '  Número inválido. Use o número da lista de recompensas.' };
      if (!rec.ativo) return { texto: '  Essa recompensa está indisponível agora.' };
      // um número no fim é a quantidade; o que sobrar antes dele é o texto
      const resto = args.slice(4);
      const qtd = /^\d+$/.test(resto.at(-1) ?? '') ? Number(resto.pop()) : 1;
      if (qtd < 1 || qtd > MAX_RESGATES) return { texto: `  A quantidade vai de 1 a ${MAX_RESGATES}.` };
      const texto = resto.join(' ');
      if (rec.pedeTexto && !texto) return { texto: '  Essa recompensa pede um texto: coloque depois do número.' };
      const quanto = qtd > 1
        ? `${qtd}x "${rec.titulo}" (${num(rec.custo)} pts cada, ${num(rec.custo * qtd)} no total)`
        : `"${rec.titulo}" por ${num(rec.custo)} pts`;
      return confirmar(
        `Resgatar ${quanto} na conta ${a.conta.status.nome}? (y/n)`,
        async () => {
          let feitos = 0;
          let r;
          // um por vez; para na primeira recusa (sem pontos, cooldown, limite da live...)
          while (feitos < qtd) {
            if (feitos) await new Promise((ok) => setTimeout(ok, PAUSA_RESGATE));
            try { r = await lojas[a.plataforma].resgatar(a.cfg, a.slug, rec, texto, l.canalId); }
            catch (e) { r = { ok: false, mensagem: e.message }; }
            if (!r.ok) break;
            feitos++;
          }
          if (qtd === 1) return { texto: `  ${r.mensagem || (r.ok ? 'Resgatado!' : 'Falha ao resgatar.')}` };
          const resumoResgate = `  ${feitos} de ${qtd} resgatados (${num(rec.custo * feitos)} pts).`;
          return { texto: r.ok ? `${resumoResgate} Chegarão no jogo em 1 minuto!` : `${resumoResgate}\n  Parou: ${r.mensagem || 'falha ao resgatar.'}` };
        },
        '  Resgate cancelado.',
      );
    }

    return async function executar(linha) {
      // o console pede as sugestões a cada tecla; durante um y/n não há o que sugerir
      const pedidoCompletar = /^@completar (.*)$/.exec(String(linha));
      if (pedidoCompletar) return pendente ? { candidatos: [] } : completar(pedidoCompletar[1]);
      const pedidoPainel = /^@painel(?: (\d+))?$/.exec(String(linha).trim());
      if (pedidoPainel) {
        largura = Number(pedidoPainel[1]) || 0;
        return { painel: painel(largura) };
      }
      const [primeiro = '', ...resto] = String(linha).trim().split(/\s+/);
      const digitado = semAcento(primeiro);
      const alvo = resto.join(' ');

      if (pendente) {
        const { pergunta, sim, nao } = pendente;
        if (digitado !== 'y' && digitado !== 'n') return { texto: '  Responda y ou n.', pergunta };
        pendente = null;
        return digitado === 'y' ? sim() : { texto: nao };
      }

      const cmd = APELIDOS[digitado] || digitado;
      if (!cmd) return { texto: '' };
      if (cmd === 'help') return { texto: ['', ...AJUDA.map(([c, d]) => (c.length > 25 ? `  ${c}\n  ${' '.repeat(25)} ${d}` : `  ${c.padEnd(25)} ${d}`)), '', '  [conta] é o nick ou o número da conta (1 a 4, na ordem do "status"). Sem ela, mostra todas.'].join('\n') };
      if (cmd === 'status') return { texto: resumo(largura).join('\n') || '  Nenhuma conta.' };
      if (cmd === 'detalhes') return { texto: await secoes(Object.keys(SECOES), alvo) };
      if (cmd === 'boost') {
        const ultima = semAcento(resto.at(-1));
        const filtro = Object.hasOwn(FILTROS_BOOST, ultima) ? FILTROS_BOOST[ultima] : null;
        return { texto: await secoes(['boost'], (filtro ? resto.slice(0, -1) : resto).join(' '), filtro) };
      }
      if (Object.hasOwn(SECOES, cmd)) return { texto: await secoes([cmd], alvo) };
      if (cmd === 'buscar') return { texto: await buscar(resto) };
      if (cmd === 'historico') return { texto: await historico(resto) };
      if (cmd === 'vendas') return { texto: await mercado(resto) };
      if (cmd === 'compras') return { texto: await mercado(resto, 'compras') };
      if (cmd === 'total') return { texto: total() };
      if (cmd === 'canais') return { texto: canais() };
      if (cmd === 'pontos') return { texto: await pontos(resto) };
      if (cmd === 'recompensas') return { texto: await recompensas(resto) };
      if (cmd === 'resgatar') return resgatar(resto);
      if (cmd === 'connect') return { texto: reconectar(alvo) };
      if (cmd === 'reset') return { texto: zerar(alvo) };
      if (cmd === 'miner') return { texto: await miner(resto) };
      if (cmd === 'miners') {
        const ligados = miners().map((m) => `  ${m.plataforma === 'kick' ? 'Kick' : 'Twitch'}, conta ${m.slot}: ligado`);
        return { texto: [...(ligados.length ? ligados : ['  Nenhum miner ligado.']), ...[...avisos].map(([n, m]) => `  ${n}: ${m}`)].join('\n') };
      }
      if (cmd === 'memoria') return { texto: `  ${Math.round(process.memoryUsage().rss / 1048576)} MB (sem contar o Python dos miners)` };
      if (cmd === 'limpar') return { texto: '', limpar: true };
      if (cmd === 'fechar') return { texto: '', fim: true };
      if (cmd === 'jogar') return confirmar('Voltar para o jogo? (y/n)', () => { jogar(); return { texto: '  Abrindo o jogo...', fim: true }; }, '  Cancelado, o farm continua no modo Node.');
      if (cmd === 'sair') return confirmar('Parar de farmar e sair? (y/n)', () => { sair(); return { texto: '  Farm parado. Até mais!', fim: true }; }, '  Cancelado, o farm continua.');
      return { texto: `  Comando desconhecido: ${primeiro}. Digite help.` };
    };
  };
}

module.exports = { criarComandos };

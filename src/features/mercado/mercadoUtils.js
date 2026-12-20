export const ORIGEM = 'https://pokeidle.io';

export const urlIcone = (u) => {
  if (!u) return null;
  if (/^https?:/i.test(u)) return u;
  return ORIGEM + (u.startsWith('/') ? u : `/${u}`);
};

const num = (n, casas) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: casas });

export function fmtOuro(n) {
  const v = Number(n);
  if (!(v > 0)) return '—';
  for (const [limite, sufixo] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) {
    if (v >= limite) {
      const x = v / limite;
      return num(x, x >= 100 ? 0 : x >= 10 ? 1 : 2) + sufixo;
    }
  }
  return num(v, 0);
}

export const fmtGemas = (n) => (Number(n) > 0 ? Number(n).toLocaleString('pt-BR') : '—');
export const fmtPreco = (n, moeda) => (moeda === 'orb' ? fmtGemas(n) : Number(n) > 0 ? Number(n).toLocaleString('pt-BR') : '—');

const ORDEM = ['casa', 'bicicleta', 'fragment', 'stone', 'pedra', 'boss', 'ticket'];
const PLURAL = { casa: 'Casas', bicicleta: 'Bicicletas', fragment: 'Fragmentos', stone: 'Pedras', pedra: 'Pedras', boss: 'Boss Tokens', ticket: 'Tickets' };
const SINGULAR = { casa: 'Casa', bicicleta: 'Bicicleta', fragment: 'Fragmento', stone: 'Pedra', pedra: 'Pedra', boss: 'Ficha de boss', ticket: 'Ticket' };
const capitalizar = (k) => (k ? k.charAt(0).toUpperCase() + k.slice(1) : '');

export const rotuloCategoria = (k) => PLURAL[k] || capitalizar(k);
export const rotuloItem = (k) => SINGULAR[k] || capitalizar(k);

export function categoriasDoCatalogo(catalogo) {
  const chaves = [...new Set((catalogo || []).map((i) => i.categoria).filter(Boolean))];
  const pos = (k) => { const i = ORDEM.indexOf(k); return i === -1 ? ORDEM.length : i; };
  return chaves.sort((a, b) => pos(a) - pos(b));
}

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export const VALIDADE_MS = 35000;
export const vivo = (lin, agora) => (lin && agora - lin.em < VALIDADE_MS ? lin : null);

export function textoIdade(em, agora) {
  if (!em) return '—';
  const s = Math.max(0, Math.round((agora - em) / 1000));
  return s < 2 ? 'agora' : `há ${s}s`;
}

export function textoLiberacao(compravelEm, agora) {
  const ms = Number(compravelEm) - agora;
  if (!(ms > 0)) return '';
  const min = Math.ceil(ms / 60000);
  return min < 60 ? `libera em ${min} min` : `libera em ${Math.ceil(min / 60)} h`;
}

export const TIPOS_POKEMON = ['NORMAL', 'FIRE', 'WATER', 'ELECTRIC', 'GRASS', 'ICE', 'FIGHTING', 'POISON', 'GROUND', 'FLYING', 'PSYCHIC', 'BUG', 'ROCK', 'GHOST', 'DRAGON', 'DARK', 'STEEL', 'FAIRY'];

// Valores de `ordem` que o jogo envia (capturados do market do próprio jogo): 'caros' = maior preço, 'baratos' = menor preço.
export const ORDENS = [
  { id: 'recentes', rotulo: 'Adicionados recentemente' },
  { id: 'baratos', rotulo: 'Menor preço' },
  { id: 'caros', rotulo: 'Maior preço' },
];

// "Filtrar por": vários critérios, a prioridade é a ordem em que foram clicados; o "Ordenar por" desempata.
// Na ordem em que o jogo mostra (2 colunas). Só o id 'iv' (Maior IV Somado) foi confirmado por captura;
// os outros seguem os nomes dos campos de filtro do próprio pedido (notaMin, qualidadeMin, ivHpMin…) — se algum não
// ordenar, capture o pedido do jogo ao escolher aquele critério e corrija o id aqui.
export const CRITERIOS = [
  { id: 'nota', rotulo: 'Maior Nota Calculadora' },
  { id: 'iv', rotulo: 'Maior IV Somado' },
  { id: 'qualidade', rotulo: 'Maior Qualidade' },
  { id: 'potencia', rotulo: 'Maior Potência' },
  { id: 'nivel', rotulo: 'Maior nível' },
  { id: 'refino', rotulo: 'Maior refino' },
  { id: 'ivHp', rotulo: 'Maior IV HP' },
  { id: 'ivAtk', rotulo: 'Maior IV ATK' },
  { id: 'ivDef', rotulo: 'Maior IV DEF' },
  { id: 'ivSpAtk', rotulo: 'Maior IV Sp.ATK' },
  { id: 'ivSpDef', rotulo: 'Maior IV Sp.DEF' },
  { id: 'ivSpd', rotulo: 'Maior IV SPD' },
];

export function buscar(campos, nomes) {
  if (!campos) return undefined;
  for (const nome of nomes) {
    if (campos[nome] !== undefined) return campos[nome];
    const k = Object.keys(campos).find((c) => c.split('.').pop() === nome);
    if (k !== undefined) return campos[k];
  }
  return undefined;
}

const JA_MOSTRADOS = new Set(['id', 'vendedor', 'vendedorId', 'preco', 'moeda', 'qtd', 'tipo', 'estado', 'compravelEm', 'criadoEm', 'expiraEm', 'dias', 'comprador', 'favoritos', 'itemId', 'pokemonId', 'npc', 'speciesId', 'level', 'nivel', 'potencia', 'nota', 'shiny', 'isShiny']);
export function detalhesPokemon(campos) {
  return Object.entries(campos || {})
    .filter(([k, v]) => !JA_MOSTRADOS.has(k.split('.').pop()) && !/(^|\.)(nome|icone|icon|sprite|looktype)$/i.test(k) && v !== '' && v !== false)
    .slice(0, 24);
}

export function buscarSufixo(campos, sufixo) {
  if (!campos) return undefined;
  if (campos[sufixo] !== undefined) return campos[sufixo];
  const k = Object.keys(campos).find((c) => c.endsWith(`.${sufixo}`));
  return k !== undefined ? campos[k] : undefined;
}

export const BANDAS_NOTA = ['#9a9aa6', '#d24b3f', '#ec8a2c', '#2f9d50', '#86e6a6', '#27e87c', '#c4a6ff', '#a866f2', '#f3aedc', '#f46ac9'];
export const faixaNota = (nota) => Math.max(0, Math.min(9, Math.floor(Number(nota) || 0)));
export const fmtDecimal = (n, casas = 3) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: casas });

export const COR_POTENCIA = { 1: '#c9a8b4', 2: '#6ccb6a', 3: '#1fa6f5', 4: '#bb63ff', 5: '#ffc425' };
export const corPotencia = (p) => COR_POTENCIA[Math.max(1, Math.min(5, Math.round(Number(p) || 1)))];

// Ouro sempre 15%; em gemas, Pokémon pagam por faixa do preço (13% até 500, 10% até 5.000, 7,5% acima) e itens 15%.
// A comissão é calculada sobre o total do anúncio e arredondada para cima (valor inteiro).
// Itens também vêm com "ficha" (nome, categoria…), então o que decide é o itemId; Pokémon têm espécie/nível.
export function ehPokemonAnuncio(l) {
  const c = l?.campos || {};
  if (buscar(c, ['itemId'])) return false;
  return buscar(c, ['speciesId', 'pokemonNome', 'level', 'nivel']) != null || c.tipo === 'pokemon';
}
export function taxaDoAnuncio(l, bruto, gema) {
  let pct = 0.15;
  if (gema && ehPokemonAnuncio(l)) pct = bruto <= 500 ? 0.13 : bruto <= 5000 ? 0.10 : 0.075;
  return { pct, taxa: Math.ceil(bruto * pct - 1e-9) };
}

export function analisarPrecos(linhas, agora) {
  const v = (linhas || []).filter((l) => Number(l.preco) > 0);
  if (!v.length) return null;
  const emEspera = (l) => Number(l.compravelEm) - agora > 0;
  const menor = Math.min(...v.map((l) => Number(l.preco)));
  const noMenor = v.filter((l) => Number(l.preco) === menor);
  const esperaNoMenor = noMenor.filter(emEspera);
  const liberados = v.filter((l) => !emEspera(l));
  const pisoLiberado = liberados.length ? Math.min(...liberados.map((l) => Number(l.preco))) : null;
  return {
    menor,
    anuncios: noMenor.length,
    liberadosNoMenor: noMenor.length - esperaNoMenor.length,
    proximaLiberacao: esperaNoMenor.length ? Math.min(...esperaNoMenor.map((l) => Number(l.compravelEm))) : null,
    pisoLiberado,
    recomendado: pisoLiberado != null ? Math.max(1, pisoLiberado - 1) : menor,
  };
}

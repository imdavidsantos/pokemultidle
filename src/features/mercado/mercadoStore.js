import { createStore } from '../../shared/createStore';

const VAZIO = Object.freeze({ catalogo: [], resumo: {}, especies: null, ofertas: null, pokemons: null, historico: null, vendas: null, meusPokemons: null, meus: null, meusPedido: null });
const store = createStore({});

const enviadores = {};

export function registrarEnviadorMercado(slot, fn) {
  const anterior = enviadores[slot];
  enviadores[slot] = fn;
  entregarPedidoMeus(slot);
  entregarQuerPokes(slot);
  return () => {
    if (enviadores[slot] !== fn) return;
    if (anterior) enviadores[slot] = anterior; else delete enviadores[slot];
  };
}

const querPokes = new Set();
const entregarQuerPokes = (slot) => { if (querPokes.has(String(slot))) { try { enviadores[slot]?.({ acao: 'querPokemons', ligar: true }); } catch { } } };
export function querMeusPokemons(slot, ligar) {
  if (ligar) querPokes.add(String(slot)); else querPokes.delete(String(slot));
  try { enviadores[slot]?.({ acao: 'querPokemons', ligar: !!ligar }); } catch { }
}

export function pedirMercado(slot, msg) {
  const enviar = enviadores[slot];
  if (!enviar) return false;
  try { enviar({ acao: 'pedir', msg }); return true; } catch { return false; }
}

const CHAVE_PEDIDO_MEUS = 'rmt:pedidoMeus';
let pedidoMeus = null;
try { pedidoMeus = JSON.parse(localStorage.getItem(CHAVE_PEDIDO_MEUS) || 'null'); } catch { pedidoMeus = null; }
const entregarPedidoMeus = (slot) => { if (pedidoMeus) { try { enviadores[slot]?.({ acao: 'definirMeus', pedido: pedidoMeus }); } catch { } } };

export function pedirMeusAnuncios(slot) {
  const enviar = enviadores[slot];
  if (!enviar) return false;
  try { enviar({ acao: 'meus', pedido: pedidoMeus }); return true; } catch { return false; }
}

export function pedirVendas(slot, pagina = 0) {
  const enviar = enviadores[slot];
  if (!enviar) return false;
  try { enviar({ acao: 'vendas', pagina }); return true; } catch { return false; }
}

function juntarPagina(atual, dados, itens, em) {
  return {
    moeda: dados.moeda,
    total: Number(dados.total) || 0,
    porPagina: Number(dados.porPagina) || 0,
    paginas: { ...(atual?.paginas || {}), [Number(dados.pagina) || 0]: { itens, em } },
    em,
  };
}

const pendentes = new Map();
let seqPedido = 0;

export const temPedidoPendente = (slot) => { for (const reqId of pendentes.keys()) if (reqId.startsWith(`${slot}-`)) return true; return false; };

function pedirComResposta(slot, acao, dados, limiteMs) {
  return new Promise((resolve, reject) => {
    const enviar = enviadores[slot];
    if (!enviar) { reject(new Error('A conta ainda não está pronta (o jogo não carregou).')); return; }
    const reqId = `${slot}-${Date.now()}-${++seqPedido}`;
    const timer = setTimeout(() => { pendentes.delete(reqId); reject(new Error('O jogo não respondeu.')); }, limiteMs);
    pendentes.set(reqId, { resolve, reject, timer });
    try { enviar({ acao, reqId, ...dados }); } catch (err) { clearTimeout(timer); pendentes.delete(reqId); reject(err); }
  });
}

// Compra o anúncio `id` na conta `slot`. Resolve { detalhe } quando o servidor confirma; rejeita com o motivo em
// err.message e a categoria em err.motivo: 'liberacao' | 'vendido' | 'saldo' | 'erro'.
// nome/tipo/itemId/compravelEm ajudam o jogo a reconhecer a confirmação e a explicar por que não comprou.
export const comprarAnuncio = (slot, { id, qtd, preco, moeda, nome, tipo, itemId, compravelEm }) =>
  pedirComResposta(slot, 'comprar', { id, qtd, preco, moeda, nome, tipoAnuncio: tipo, itemId, compravelEm }, 11000);
export const anunciarItem = (slot, { itemId, nome, qtd, preco, moeda }) =>
  pedirComResposta(slot, 'anunciar', { itemId, nome, qtd, preco, moeda }, 11000);
export const anunciarPokemon = (slot, { pokemonId, nome, preco, moeda }) =>
  pedirComResposta(slot, 'anunciarPokemon', { pokemonId, nome, preco, moeda }, 11000);
export const removerAnuncio = (slot, { id, nome, tipo }) =>
  pedirComResposta(slot, 'removerAnuncio', { id, nome, tipoAnuncio: tipo }, 11000);
export const editarAnuncio = (slot, { id, nome, tipo, preco, moeda }) =>
  pedirComResposta(slot, 'editarAnuncio', { id, nome, tipoAnuncio: tipo, preco, moeda }, 11000);
export const abrirTelaAnunciar = (slot, tipo) => pedirComResposta(slot, 'abrirAnunciar', { tipoAnuncio: tipo }, 9000);
export const abrirAnuncioNoJogo = (slot, id) => pedirComResposta(slot, 'abrir', { id }, 45000);

// Abre a DM (conversa) com o vendedor do anúncio `id` na conta `slot`: abre o market do jogo, acha o card e clica no botão de DM
// do próprio jogo (mandar só { t: 'comercio.abrir', anuncioId } não faz o jogo mostrar a conversa).
export const abrirDmAnuncio = (slot, id, nome) => pedirComResposta(slot, 'abrir', { id, nome, modo: 'dm' }, 45000);

const atualizar = (slot, fn) => store.set((s) => ({ ...s, [slot]: fn(s[slot] || VAZIO) }));

export function registrarMercado(slot, ev) {
  const { tipo, dados = {} } = ev || {};
  const em = Date.now();
  if (tipo === 'mercadoResposta') {
    const pedido = pendentes.get(dados.reqId);
    if (pedido) {
      clearTimeout(pedido.timer);
      pendentes.delete(dados.reqId);
      if (dados.ok) pedido.resolve(dados);
      else pedido.reject(Object.assign(new Error(dados.erro || 'O jogo recusou.'), { motivo: dados.motivo || 'erro' }));
    }
    return;
  }
  if (tipo === 'preload' || tipo === 'instalado') { entregarPedidoMeus(slot); entregarQuerPokes(slot); }
  if (tipo === 'mercadoMeusPedido' && dados.pedido) {
    pedidoMeus = dados.pedido;
    try { localStorage.setItem(CHAVE_PEDIDO_MEUS, JSON.stringify(pedidoMeus)); } catch { }
    for (const outro of Object.keys(enviadores)) if (outro !== String(slot)) entregarPedidoMeus(outro);
  }
  if (tipo === 'mercadoCatalogo') {
    atualizar(slot, (m) => ({ ...m, catalogo: dados.itens || [] }));
  } else if (tipo === 'mercadoItens') {
    atualizar(slot, (m) => {
      const resumo = { ...m.resumo };
      for (const [id, lin] of Object.entries(dados.resumo || {})) resumo[id] = { ...lin, em };
      return { ...m, resumo };
    });
  } else if (tipo === 'mercadoEspecies') {
    atualizar(slot, (m) => ({ ...m, especies: juntarPagina(m.especies, dados, dados.lista || [], em) }));
  } else if (tipo === 'mercadoPokemons') {
    atualizar(slot, (m) => ({ ...m, pokemons: juntarPagina(m.pokemons, dados, dados.linhas || [], em) }));
  } else if (tipo === 'mercadoHistorico') {
    atualizar(slot, (m) => ({ ...m, historico: { pagina: dados.pagina, porPagina: dados.porPagina, temMais: !!dados.temMais, linhas: dados.linhas || [], em } }));
  } else if (tipo === 'mercadoVendas') {
    atualizar(slot, (m) => ({
      ...m,
      vendas: {
        total: Number(dados.total) || m.vendas?.total || 0,
        porPagina: Number(dados.porPagina) || m.vendas?.porPagina || 0,
        paginas: { ...(m.vendas?.paginas || {}), [Number(dados.pagina) || 0]: { linhas: dados.linhas || [], em } },
        erro: dados.erro || null,
        em,
      },
    }));
  } else if (tipo === 'mercadoMeusPokemons') {
    atualizar(slot, (m) => ({ ...m, meusPokemons: { lista: dados.lista || [], em } }));
  } else if (tipo === 'mercadoMeus') {
    atualizar(slot, (m) => ({ ...m, meus: { total: Number(dados.total) || 0, linhas: dados.linhas || [], em } }));
  } else if (tipo === 'mercadoMeusPedido') {
    atualizar(slot, (m) => ({ ...m, meusPedido: { aprendido: !!dados.aprendido, erro: dados.erro || null, em } }));
  } else if (tipo === 'mercadoOfertas') {
    atualizar(slot, (m) => ({ ...m, ofertas: { itemId: dados.itemId, moeda: dados.moeda, linhas: dados.linhas || [], em } }));
  }
}

export const useMercado = (slot) => store.use((s) => s[slot] || VAZIO);
export const lerMercado = (slot) => store.get()[slot] || VAZIO;
export const usePrimeiraContaComCatalogo = (slots) => store.use((s) => slots.find((x) => s[x]?.catalogo?.length));
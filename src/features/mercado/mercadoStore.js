import { createStore } from '../../shared/createStore';

const VAZIO = Object.freeze({ catalogo: [], resumo: {}, especies: null, ofertas: null, pokemons: null, historico: null, vendas: null, meus: null, meusPedido: null });
const store = createStore({});

const enviadores = {};

export function registrarEnviadorMercado(slot, fn) {
  const anterior = enviadores[slot];
  enviadores[slot] = fn;
  entregarPedidoMeus(slot);
 
  return () => {
    if (enviadores[slot] !== fn) return;
    if (anterior) enviadores[slot] = anterior; else delete enviadores[slot];
  };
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

const atualizar = (slot, fn) => store.set((s) => ({ ...s, [slot]: fn(s[slot] || VAZIO) }));

export function registrarMercado(slot, ev) {
  const { tipo, dados = {} } = ev || {};
  const em = Date.now();
  if (tipo === 'preload' || tipo === 'instalado') { entregarPedidoMeus(slot); }
  if (tipo === 'mercadoMeusPedido' && dados.pedido) {
    pedidoMeus = dados.pedido;
    try { localStorage.setItem(CHAVE_PEDIDO_MEUS, JSON.stringify(pedidoMeus)); } catch { }
    for (const outro of Object.keys(enviadores)) if (outro !== String(slot)) entregarPedidoMeus(outro);
  }
  if (tipo === 'instalado' && String(slot).startsWith('m')) {
    try {
      const itens = JSON.parse(localStorage.getItem('rmt:catalogo') || 'null');
      if (itens?.length) atualizar(slot, (m) => (m.catalogo.length ? m : { ...m, catalogo: itens }));
    } catch { }
  }
  if (tipo === 'mercadoCatalogo') {
    try { if (dados.itens?.length) localStorage.setItem('rmt:catalogo', JSON.stringify(dados.itens)); } catch { }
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
  } else if (tipo === 'mercadoMeus') {
    atualizar(slot, (m) => ({ ...m, meus: { total: Number(dados.total) || 0, linhas: dados.linhas || [], em } }));
  } else if (tipo === 'mercadoMeusPedido') {
    atualizar(slot, (m) => ({ ...m, meusPedido: { aprendido: !!dados.aprendido, erro: dados.erro || null, em } }));
  } else if (tipo === 'mercadoOfertas') {
    atualizar(slot, (m) => ({ ...m, ofertas: { itemId: dados.itemId, moeda: dados.moeda, linhas: dados.linhas || [], em } }));
  }
}

export const useMercado = (slot) => store.use((s) => s[slot] || VAZIO);
export const usePrimeiraContaComCatalogo = (slots) => store.use((s) => slots.find((x) => s[x]?.catalogo?.length));
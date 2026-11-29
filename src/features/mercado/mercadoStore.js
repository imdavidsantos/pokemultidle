import { createStore } from '../../shared/createStore';

// Dados do mercado (painel RMT), por conta. Tudo vem dos pacotes que o jogo já manda (ver webview-preload.js):
//   catalogo: [{ id, nome, icone, categoria }]      (welcome)
//   resumo:   { [itemId]: { anuncios, unidades, minGold, minOrb, em } }
//   especies: { moeda, total, porPagina, paginas: { [n]: { itens, em } }, em }   (uma entrada por página que o jogo devolveu)
//   ofertas:  { itemId, moeda, linhas: [...], em }
//   pokemons: idem, com itens = [{ id, vendedor, preco, moeda, qtd, compravelEm, campos }]   (anúncios de Pokémon)
const VAZIO = Object.freeze({ catalogo: [], resumo: {}, especies: null, ofertas: null, pokemons: null });
const store = createStore({});

const enviadores = {};   // slot -> (pedido) => void   (o GameView registra: manda ao webview)

export function registrarEnviadorMercado(slot, fn) {
  enviadores[slot] = fn;
  return () => { if (enviadores[slot] === fn) delete enviadores[slot]; };
}

// Pedido de LEITURA ao jogo ({ t: 'market.itens' | 'market.item' | 'market.especies', ... }). Devolve false se a conta não está pronta.
export function pedirMercado(slot, msg) {
  const enviar = enviadores[slot];
  if (!enviar) return false;
  try { enviar({ acao: 'pedir', msg }); return true; } catch { return false; }
}

// Junta a página que acabou de chegar às anteriores (o painel RMT pede todas as páginas; o sniper continua só na primeira)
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

// Chamado pelo GameView com cada evento que vem do jogo: { tipo, dados }
export function registrarMercado(slot, ev) {
  const { tipo, dados = {} } = ev || {};
  const em = Date.now();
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
  } else if (tipo === 'mercadoOfertas') {
    atualizar(slot, (m) => ({ ...m, ofertas: { itemId: dados.itemId, moeda: dados.moeda, linhas: dados.linhas || [], em } }));
  }
}

export const useMercado = (slot) => store.use((s) => s[slot] || VAZIO);
export const useMercadoTodos = () => store.use((s) => s);   // para escolher sozinho a conta que já recebeu o catálogo do jogo

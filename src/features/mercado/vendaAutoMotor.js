import { useEffect } from 'react';
import { listarDoSocket } from '../restock/inventarioStore';
import { anunciarItem, lerMercado, pedirMercado, pedirMeusAnuncios } from './mercadoStore';
import { atualizarRegraVenda, definirStatusVenda, lerVendaAuto } from './vendaAutoStore';
import { analisarPrecos, buscar, fmtPreco, norm } from './mercadoUtils';

const TICK_MS = 3000;
const REAVALIAR_MS = 45000;
const APOS_ANUNCIO_MS = 12000;
const APOS_ERRO_MS = 120000;
const SEM_CONTA_MS = 20000;
const ENTRE_ACOES_MS = 5000;
const LEITURA_PRECOS_MS = 8000;
const LEITURA_MEUS_MS = 6000;
const MAX_POSTADOS = 30;
const VALE_POSTADO_MS = 40000;

const MOEDAS_OK = { gold: ['gold', 'coins', 'coin'], orb: ['orb', 'orbs', 'gemas', 'gema', 'gems'] };
const mesmaMoeda = (m, moeda) => !m || MOEDAS_OK[moeda].includes(String(m).toLowerCase());
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

const proxima = {};
const postado = {};
const assinatura = {};
const assinar = (r) => [r.manter, r.qtdAnuncio, r.todos, r.moeda, r.modo, r.preco].join('|');

const regraAtiva = (id) => lerVendaAuto().regras.find((r) => r.id === id && r.ativa) || null;

function adiar(r, ms, tipo, texto) {
  proxima[r.id] = Date.now() + ms;
  definirStatusVenda(r.id, { tipo, texto });
}

async function lerOfertas(slot, itemId, moeda) {
  const desde = Date.now();
  if (!pedirMercado(slot, { t: 'market.item', itemId, moeda })) return null;
  let reenviou = false;
  while (Date.now() - desde < LEITURA_PRECOS_MS) {
    await dorme(300);
    const o = lerMercado(slot).ofertas;
    if (o && o.em >= desde && Number(o.itemId) === Number(itemId) && mesmaMoeda(o.moeda, moeda)) return o;
    if (!reenviou && Date.now() - desde > 4000) { reenviou = true; pedirMercado(slot, { t: 'market.item', itemId, moeda }); }
  }
  return null;
}

function meusAnuncios(slot) {
  const linhas = lerMercado(slot).meus?.linhas || [];
  return {
    ids: new Set(linhas.map((l) => String(l.id))),
    vendedores: new Set(linhas.map((l) => l.vendedor).filter(Boolean).map(String)),
  };
}

async function lerMeus(slot) {
  const desde = Date.now();
  pedirMeusAnuncios(slot);
  while (Date.now() - desde < LEITURA_MEUS_MS) {
    await dorme(300);
    const m = lerMercado(slot).meus;
    if (m && m.em >= desde) return m;
  }
  const m = lerMercado(slot).meus;
  return m && Date.now() - m.em < 60000 ? m : null;
}

const chavePreco = (moeda, preco) => `${moeda}:${Number(preco)}`;
const moedaDe = (m) => (MOEDAS_OK.orb.includes(String(m || '').toLowerCase()) ? 'orb' : 'gold');

function anunciosDeFora(r, meus) {
  const permitidos = new Set();
  for (const o of lerVendaAuto().regras) {
    if (o.slot === r.slot && Number(o.itemId) === Number(r.itemId)) for (const k of o.postados || []) permitidos.add(k);
  }
  if (r.modo === 'fixo') permitidos.add(chavePreco(r.moeda, r.preco));
  const nomeRegra = norm(r.nome);
  return (meus.linhas || []).filter((l) => {
    if ((l.estado && l.estado !== 'aberto') || (l.campos && l.campos.comprador)) return false;
    const id = buscar(l.campos, ['itemId']);
    const mesmoItem = id != null ? Number(id) === Number(r.itemId) : norm(buscar(l.campos, ['ficha.nome', 'nome', 'itemNome', 'descricao'])) === nomeRegra;
    return mesmoItem && !permitidos.has(chavePreco(moedaDe(l.moeda), l.preco));
  });
}

function desligarPorAnuncioDeFora(r, fora) {
  const l = fora[0];
  const onde = `${fmtPreco(l.preco, moedaDe(l.moeda))} ${moedaDe(l.moeda) === 'orb' ? 'gemas' : 'ouro'}`;
  const quantos = fora.length > 1 ? `${fora.length} anúncios` : 'um anúncio';
  const aviso = `Desligada: você já tem ${quantos} de ${r.nome} por outro preço (${onde}). A regra só mexe nos anúncios que ela mesma criou; ajuste ou remova esse anúncio e ligue a regra de novo.`;
  atualizarRegraVenda(r.id, { ativa: false, aviso });
  delete proxima[r.id];
  delete postado[r.id];
}

async function processar(r) {
  const agora = Date.now();
  if (!(Number(r.preco) > 0)) return adiar(r, REAVALIAR_MS, 'erro', 'Regra sem preço.');

  const lista = listarDoSocket(r.slot);
  if (!lista) return adiar(r, SEM_CONTA_MS, 'espera', 'Aguardando o jogo mandar o inventário desta conta.');
  let tenho = lista.find((i) => i.id === `i${r.itemId}`)?.qtd || 0;

  const p = postado[r.id];
  if (p) {
    if (tenho <= p.qtdEsperada || agora - p.em > VALE_POSTADO_MS) delete postado[r.id];
    else tenho = p.qtdEsperada;
  }

  const sobra = tenho - r.manter;
  const bloco = r.todos ? 1 : Math.max(1, Math.floor(Number(r.qtdAnuncio)) || 1);
  const unidades = Math.floor(sobra / bloco) * bloco;
  if (unidades < 1) {
    const detalhe = sobra > 0 ? ` (sobram ${sobra.toLocaleString('pt-BR')}, o anúncio mínimo é de ${bloco.toLocaleString('pt-BR')})` : '';
    return adiar(r, REAVALIAR_MS, 'espera', `Nada a anunciar: tem ${tenho.toLocaleString('pt-BR')}, mantém ${r.manter.toLocaleString('pt-BR')}${detalhe}.`);
  }

  const meus = await lerMeus(r.slot);
  if (!regraAtiva(r.id)) return;
  if (!meus) {
    return adiar(r, 60000, 'erro', 'Não consegui ler a lista dos seus anúncios para conferir. Abra "Meus anúncios" no mercado uma vez para o app aprender; tenta de novo em 1 min.');
  }
  const fora = anunciosDeFora(r, meus);
  if (fora.length) return desligarPorAnuncioDeFora(r, fora);

  let preco = Number(r.preco);
  let origem = 'preço fixo';
  if (r.modo !== 'fixo') {
    const resp = await lerOfertas(r.slot, r.itemId, r.moeda);
    if (!resp) return adiar(r, 60000, 'erro', 'O jogo não respondeu com os preços do item; tenta de novo em 1 min.');
    const meusIds = new Set((meus.linhas || []).map((l) => String(l.id)));
    const meusNomes = new Set((meus.linhas || []).map((l) => l.vendedor).filter(Boolean).map(String));
    const linhas = resp.linhas
      .filter((l) => mesmaMoeda(l.moeda, r.moeda))
      .filter((l) => !meusIds.has(String(l.id)) && !(l.vendedor && meusNomes.has(String(l.vendedor))));
    const an = analisarPrecos(linhas, Date.now());
    if (an) {
      preco = Math.max(Number(r.preco), an.recomendado);
      origem = an.recomendado < Number(r.preco) ? `no mínimo; recomendado agora era ${fmtPreco(an.recomendado, r.moeda)}` : 'recomendado, conferido no mercado agora';
    } else origem = 'no mínimo (ninguém vende)';
  }

  if (!regraAtiva(r.id)) return;
  await anunciarItem(r.slot, { itemId: r.itemId, nome: r.nome, qtd: unidades, preco, moeda: r.moeda });
  postado[r.id] = { em: Date.now(), qtdEsperada: tenho - unidades };
  const atual = regraAtiva(r.id);
  if (atual) {
    const chave = chavePreco(r.moeda, preco);
    const precos = [...(atual.postados || []).filter((k) => k !== chave), chave].slice(-MAX_POSTADOS);
    atualizarRegraVenda(r.id, { postados: precos });
  }
  const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  adiar(r, APOS_ANUNCIO_MS, 'ok', `${hora} · anunciou ${unidades.toLocaleString('pt-BR')}× ${r.nome} a ${fmtPreco(preco, r.moeda)} por unidade (${origem}).`);
  await dorme(ENTRE_ACOES_MS);
}

let rodando = false;
async function rodada() {
  if (rodando) return;
  const { regras } = lerVendaAuto();
  for (const id of Object.keys(proxima)) {
    if (!regras.some((r) => r.id === id && r.ativa)) { delete proxima[id]; delete postado[id]; delete assinatura[id]; }
  }
  for (const r of regras) {
    if (!r.ativa) continue;
    const sig = assinar(r);
    if (assinatura[r.id] !== undefined && assinatura[r.id] !== sig) delete proxima[r.id];
    assinatura[r.id] = sig;
  }
  const agora = Date.now();
  const devida = regras
    .filter((r) => r.ativa && (proxima[r.id] ?? 0) <= agora)
    .sort((a, b) => (proxima[a.id] ?? 0) - (proxima[b.id] ?? 0))[0];
  if (!devida) return;
  rodando = true;
  try {
    await processar(devida);
  } catch (err) {
    if (regraAtiva(devida.id)) adiar(devida, APOS_ERRO_MS, 'erro', `Não anunciou: ${err?.message || 'erro desconhecido'}. Tenta de novo em 2 min.`);
  } finally {
    rodando = false;
  }
}

export default function useMotorVendaAuto() {
  useEffect(() => {
    const t = setInterval(rodada, TICK_MS);
    rodada();
    return () => clearInterval(t);
  }, []);
}

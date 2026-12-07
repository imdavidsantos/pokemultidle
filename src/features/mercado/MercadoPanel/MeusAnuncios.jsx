import React, { useEffect, useMemo, useState } from 'react';
import { pedirMeusAnuncios, useMercado } from '../mercadoStore';
import { buscar, fmtPreco, norm, taxaDoAnuncio, textoIdade, textoLiberacao } from '../mercadoUtils';
import MeuAnuncioPopup from './MeuAnuncioPopup';

const INTERVALO_MS = 15000;  // relê a lista só enquanto esta vista estiver aberta (anunciar/editar/cancelar já relê na hora)
export const MEUS_SEG = INTERVALO_MS / 1000;

const ehGema = (m) => ['orb', 'orbs', 'gemas', 'gema', 'gems'].includes(String(m || '').toLowerCase());
const Ouro = () => <span className="merc__moeda merc__moeda--ouro" aria-label="ouro" />;
const Gema = () => <span className="merc__moeda merc__moeda--gema" aria-label="gemas" />;

// O jogo nem sempre manda o nome no mesmo campo: tenta os mais comuns (ficha.nome, nome, descricao…)
function nomeDoAnuncio(l) {
  const c = l.campos || {};
  const n = buscar(c, ['ficha.nome', 'nome', 'pokemonNome', 'itemNome', 'descricao']);
  return n != null && n !== '' ? String(n) : `Anúncio #${l.id ?? '?'}`;
}

function fmtDataHora(ms) {
  const d = new Date(Number(ms));
  if (!Number(ms) || Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString('pt-BR')}, ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

// Vista "Meus anúncios": o que a conta lida está vendendo agora (só leitura; sem cancelar/editar por enquanto)
export default function MeusAnuncios({ slot, conectado, contaNome, agora }) {
  const merc = useMercado(slot);
  const { meus, meusPedido } = merc;
  const [desde, setDesde] = useState(0);
  const [filtro, setFiltro] = useState('');
  const [aberto, setAberto] = useState(null);   // id do anúncio com o popup aberto

  useEffect(() => {
    if (!slot || !conectado) return undefined;
    setDesde(Date.now());
    pedirMeusAnuncios(slot);
    const t = setInterval(() => pedirMeusAnuncios(slot), INTERVALO_MS);
    return () => clearInterval(t);
  }, [slot, conectado]);

  const dados = meus || null;   // o que já chegou sozinho (ao entrar no jogo, ao anunciar…) aparece na hora
  const aprendido = meusPedido?.aprendido !== false;   // só é "false" quando o preload avisou que ainda não viu o pedido do jogo
  const semResposta = agora - desde > 8000;

  const linhas = useMemo(() => {
    if (!dados) return [];
    const q = norm(filtro);
    return dados.linhas.filter((l) => !q || norm(nomeDoAnuncio(l)).includes(q));
  }, [dados, filtro]);

  const totais = useMemo(() => {
    const t = { gold: 0, orb: 0, taxaGold: 0, taxaOrb: 0 };
    for (const l of dados?.linhas || []) {
      const gema = ehGema(l.moeda);
      const bruto = (Number(l.preco) || 0) * (Number(l.qtd) || 1);
      t[gema ? 'orb' : 'gold'] += bruto;
      t[gema ? 'taxaOrb' : 'taxaGold'] += taxaDoAnuncio(l, bruto, gema).taxa;
    }
    return t;
  }, [dados]);

  if (!conectado) return <p className="sniper__vazio">Esta conta ainda não está conectada ao jogo. Faça login nela para ver os anúncios.</p>;

  return (
    <div className="merc__meus">
      <div className="merc__barra">
        <span className="merc__contagem">
          {dados ? `${dados.linhas.length.toLocaleString('pt-BR')} anúncio(s) de ${contaNome}` : `Anúncios de ${contaNome}`}
          {dados && ` · ${textoIdade(dados.em, agora)}`}
        </span>
        <input className="sniper__input merc__meus-busca" placeholder="filtrar meus anúncios…" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar meus anúncios" />
      </div>

      {dados && dados.linhas.length > 0 && (
        <div className="merc__meus-total merc__meus-total--tres" title="Preço × quantidade de tudo que está à venda; taxa do mercado (ouro 15%; gemas: Pokémon 13% / 10% / 7,5% por faixa, itens 15%); e o que você recebe se vender tudo">
          <div className="merc__tot-bloco">
            <span>Total à venda</span>
            <b><Ouro />{fmtPreco(totais.gold, 'gold')}</b>
            <b className="merc__gemas"><Gema />{fmtPreco(totais.orb, 'orb')}</b>
          </div>
          <div className="merc__tot-bloco merc__tot-bloco--taxa">
            <span>Taxa</span>
            <b><Ouro />{fmtPreco(totais.taxaGold, 'gold')}</b>
            <b className="merc__gemas"><Gema />{fmtPreco(totais.taxaOrb, 'orb')}</b>
          </div>
          <div className="merc__tot-bloco merc__tot-bloco--liq">
            <span>Total líquido</span>
            <b><Ouro />{fmtPreco(totais.gold - totais.taxaGold, 'gold')}</b>
            <b className="merc__gemas"><Gema />{fmtPreco(totais.orb - totais.taxaOrb, 'orb')}</b>
          </div>
        </div>
      )}

      {!dados && !aprendido && (
        <p className="sniper__vazio">
          Ainda não sei como o jogo lista os seus anúncios. Abra <b>Meus anúncios</b> no market RMT do jogo desta conta uma vez (menu de ajuda → “Vender no market RMT”, depois a aba Meus anúncios).
          Depois disso o painel passa a atualizar sozinho.
        </p>
      )}
      {!dados && aprendido && <p className="sniper__vazio">{semResposta ? 'O jogo não respondeu ao pedido dos seus anúncios. Tente de novo.' : 'Carregando seus anúncios…'}</p>}
      {dados && dados.linhas.length === 0 && <p className="sniper__vazio">Você não tem anúncios ativos nesta conta.</p>}
      {dados && dados.linhas.length > 0 && linhas.length === 0 && <p className="sniper__vazio">Nenhum anúncio com esse nome.</p>}

      {linhas.length > 0 && (
        <div className="merc__tabela merc__tabela--meus" role="table">
          <div className="merc__linha merc__linha--meus merc__linha--cab" role="row">
            <span>Anúncio</span><span>Qtd</span><span>Preço</span><span>Situação</span><span className="merc__m-liq">Líquido</span>
          </div>
          {linhas.map((l) => {
            const gema = ehGema(l.moeda);
            const bruto = (Number(l.preco) || 0) * (Number(l.qtd) || 1);
            const liq = taxaDoAnuncio(l, bruto, gema);
            const lib = textoLiberacao(l.compravelEm, agora);
            const criado = fmtDataHora(l.criadoEm);
            const situacao = [l.estado ? String(l.estado) : '', lib || '', criado].filter(Boolean).join(' · ');
            return (
              <div key={l.id ?? nomeDoAnuncio(l)} className={`merc__linha merc__linha--meus merc__linha--clicavel ${gema ? 'is-gema' : 'is-ouro'}`} role="row" tabIndex={0}
                onClick={() => setAberto(l.id)} onKeyDown={(e) => { if (e.key === 'Enter') setAberto(l.id); }} title="Clique para ver, editar ou remover">
                <span className="merc__item merc__m-nome" title={nomeDoAnuncio(l)}><span>{nomeDoAnuncio(l)}</span></span>
                <span className="merc__m-qtd">{Number(l.qtd || 1).toLocaleString('pt-BR')}</span>
                <b className="merc__m-preco" title={`Líquido após taxa de ${(liq.pct * 100).toLocaleString('pt-BR')}%: ${(bruto - liq.taxa).toLocaleString('pt-BR')}`}>{gema ? <Gema /> : <Ouro />}{fmtPreco(l.preco, gema ? 'orb' : 'gold')}</b>
                <span className="merc__det merc__m-sit">{situacao || '—'}</span>
                <b className={`merc__m-liq ${gema ? 'merc__gemas' : ''}`} title={`Taxa de ${(liq.pct * 100).toLocaleString('pt-BR')}%: ${liq.taxa.toLocaleString('pt-BR')}`}>{gema ? <Gema /> : <Ouro />}{fmtPreco(bruto - liq.taxa, gema ? 'orb' : 'gold')}</b>
              </div>
            );
          })}
        </div>
      )}

      {aberto != null && (() => {
        const l = (dados?.linhas || []).find((x) => x.id === aberto);
        if (!l) return null;
        return (
          <MeuAnuncioPopup
            anuncio={l} nome={nomeDoAnuncio(l)} slot={slot} contaNome={contaNome} agora={agora}
            situacao={[l.estado ? String(l.estado) : '', fmtDataHora(l.criadoEm), l.expiraEm ? `expira ${fmtDataHora(l.expiraEm)}` : ''].filter(Boolean).join(' · ')}
            onFechar={() => setAberto(null)}
          />
        );
      })()}
    </div>
  );
}

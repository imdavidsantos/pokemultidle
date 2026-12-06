import React, { useEffect, useMemo, useRef, useState } from 'react';
import { pedirVendas, useMercado } from '../mercadoStore';
import { fmtPreco, norm, textoIdade } from '../mercadoUtils';

const INTERVALO_MS = 5000;     // relê a página mais recente enquanto esta vista estiver aberta
const RESPOSTA_MAX_MS = 8000;  // espera pela resposta de uma página antes de desistir desta volta
const MAX_PAGINAS = 100;       // trava de segurança (100 × 30 vendas)
const CHAVE = (slot) => `rmt:vendasDesde:${slot}`;

const ehGema = (m) => ['orb', 'orbs', 'gemas', 'gema', 'gems'].includes(String(m || '').toLowerCase());
const Ouro = () => <span className="merc__moeda merc__moeda--ouro" aria-label="ouro" />;
const Gema = () => <span className="merc__moeda merc__moeda--gema" aria-label="gemas" />;

// Ponto de partida da contagem, guardado por conta: na primeira vez é "agora"; "Zerar" volta a ser "agora".
function lerDesde(slot) {
  try {
    const v = Number(localStorage.getItem(CHAVE(slot)));
    if (v > 0) return v;
  } catch { /* sem storage */ }
  const agora = Date.now();
  try { localStorage.setItem(CHAVE(slot), String(agora)); } catch { /* sem storage */ }
  return agora;
}

const fmtDataHora = (ms) => {
  const d = new Date(Number(ms));
  if (!Number(ms) || Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleDateString('pt-BR')}, ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
};
const fmtHora = (ms) => new Date(Number(ms)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function rotuloDia(ms, agora) {
  const dia = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const dif = Math.round((dia(agora) - dia(ms)) / 86400000);
  if (dif === 0) return 'Hoje';
  if (dif === 1) return 'Ontem';
  return new Date(Number(ms)).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
}

// "65× Boss Token" -> { qtd: 65, nome: 'Boss Token' }
function lerDescricao(txt) {
  const m = /^\s*(\d+)\s*[×x]\s*(.+)$/i.exec(txt || '');
  return m ? { qtd: Number(m[1]) || 1, nome: m[2] } : { qtd: 1, nome: txt || '—' };
}

// Vista "Vendas": o que a conta lida vendeu desde o último zero (histórico do próprio jogo, filtrado pelo ponto de partida)
export default function VendasHistorico({ slot, conectado, contaNome, agora }) {
  const { vendas } = useMercado(slot);
  const [desde, setDesde] = useState(() => lerDesde(slot));
  const [confirmando, setConfirmando] = useState(false);
  const [filtro, setFiltro] = useState('');
  const [mostrando, setMostrando] = useState(100);
  const desdeRef = useRef(desde);
  const vendasRef = useRef(vendas);
  useEffect(() => { desdeRef.current = desde; }, [desde]);
  useEffect(() => { vendasRef.current = vendas; });

  useEffect(() => { setDesde(lerDesde(slot)); setConfirmando(false); }, [slot]);
  useEffect(() => {
    if (!confirmando) return undefined;
    const t = setTimeout(() => setConfirmando(false), 5000);   // o "Confirmar" some sozinho
    return () => clearTimeout(t);
  }, [confirmando]);

  // Lê a página mais recente e só avança para as próximas enquanto a página inteira ainda é depois do ponto de partida.
  useEffect(() => {
    if (!slot || !conectado) return undefined;
    let parar = false;
    const timers = [];
    const esperar = (ms) => new Promise((ok) => timers.push(setTimeout(ok, ms)));
    (async () => {
      while (!parar) {
        for (let pagina = 0; pagina < MAX_PAGINAS && !parar; pagina++) {
          const t0 = Date.now();
          pedirVendas(slot, pagina);
          const respondeu = () => (vendasRef.current?.paginas?.[pagina]?.em ?? 0) >= t0;
          while (!parar && Date.now() - t0 < RESPOSTA_MAX_MS && !respondeu()) await esperar(100);
          if (!respondeu()) break;
          const v = vendasRef.current;
          const linhas = v.paginas[pagina].linhas;
          const maisAntiga = linhas[linhas.length - 1];
          const temMais = v.porPagina > 0 && (pagina + 1) * v.porPagina < v.total;
          if (!maisAntiga || maisAntiga.em < desdeRef.current || !temMais) break;   // chegou no que veio antes do ponto de partida
          await esperar(300);
        }
        await esperar(INTERVALO_MS);
      }
    })();
    return () => { parar = true; timers.forEach(clearTimeout); };
  }, [slot, conectado]);

  // Todas as páginas lidas, sem repetidas (a lista anda enquanto lê), só o que é depois do ponto de partida, da mais nova para a mais antiga
  const lista = useMemo(() => {
    const vistos = new Set();
    const saida = [];
    for (const pg of Object.values(vendas?.paginas || {})) {
      for (const l of pg.linhas) {
        if (l.em < desde || vistos.has(l.id)) continue;
        vistos.add(l.id);
        saida.push(l);
      }
    }
    return saida.sort((a, b) => b.em - a.em);
  }, [vendas, desde]);

  const linhas = useMemo(() => {
    const q = norm(filtro);
    return q ? lista.filter((l) => norm(l.descricao).includes(q) || norm(l.comprador).includes(q)) : lista;
  }, [lista, filtro]);
  useEffect(() => { setMostrando(100); }, [filtro, desde]);

  const totais = useMemo(() => {
    const t = { gold: { n: 0, bruto: 0, liq: 0 }, orb: { n: 0, bruto: 0, liq: 0 } };
    for (const l of lista) {
      const x = t[ehGema(l.moeda) ? 'orb' : 'gold'];
      x.n += 1; x.bruto += l.bruto; x.liq += l.valor;
    }
    return t;
  }, [lista]);

  const zerar = () => {
    const agoraMs = Date.now();
    try { localStorage.setItem(CHAVE(slot), String(agoraMs)); } catch { /* sem storage */ }
    setDesde(agoraMs); setConfirmando(false);
  };

  if (!conectado) return null;   // "Meus anúncios" (acima) já avisa que a conta não está conectada

  const primeiraLeitura = !vendas?.paginas?.[0];
  const semResposta = agora - desde > 8000 && primeiraLeitura;

  return (
    <div className="merc__meus merc__vendas">
      <h3 className="merc__vendas-titulo">Vendas</h3>
      <div className="merc__barra">
        <span className="merc__contagem">
          {`${lista.length.toLocaleString('pt-BR')} venda(s) de ${contaNome} desde ${fmtDataHora(desde)}`}
          {vendas?.em ? ` · ${textoIdade(vendas.em, agora)}` : ''}
        </span>
        <input className="sniper__input merc__meus-busca" placeholder="filtrar por item ou comprador…" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar vendas" />
        {confirmando
          ? (
            <span className="merc__zerar-conf">
              <button type="button" className="sniper__btn sniper__btn--perigo" onClick={zerar}>Confirmar</button>
              <button type="button" className="sniper__btn" onClick={() => setConfirmando(false)}>Cancelar</button>
            </span>
          )
          : <button type="button" className="sniper__btn" onClick={() => setConfirmando(true)} title="Recomeça a contagem a partir de agora (as vendas anteriores deixam de aparecer aqui; o histórico do jogo não é mexido)">Zerar contagem</button>}
      </div>

      <div className="merc__meus-total merc__meus-total--tres" title="Tudo o que a conta vendeu desde o ponto de partida: preço de venda, taxa do mercado e o que realmente entrou na conta">
        <div className="merc__tot-bloco">
          <span>Vendido (bruto)</span>
          <b><Ouro />{fmtPreco(totais.gold.bruto, 'gold')}</b>
          <b className="merc__gemas"><Gema />{fmtPreco(totais.orb.bruto, 'orb')}</b>
        </div>
        <div className="merc__tot-bloco merc__tot-bloco--taxa">
          <span>Taxa</span>
          <b><Ouro />{fmtPreco(totais.gold.bruto - totais.gold.liq, 'gold')}</b>
          <b className="merc__gemas"><Gema />{fmtPreco(totais.orb.bruto - totais.orb.liq, 'orb')}</b>
        </div>
        <div className="merc__tot-bloco merc__tot-bloco--liq">
          <span>Recebido (líquido)</span>
          <b><Ouro />{fmtPreco(totais.gold.liq, 'gold')}</b>
          <b className="merc__gemas"><Gema />{fmtPreco(totais.orb.liq, 'orb')}</b>
        </div>
      </div>

      {primeiraLeitura && <p className="sniper__vazio">{semResposta ? 'O jogo não respondeu ao pedido do histórico de vendas. Tente de novo.' : 'Carregando vendas…'}</p>}
      {!primeiraLeitura && lista.length === 0 && <p className="sniper__vazio">Nenhuma venda desde {fmtDataHora(desde)}.</p>}
      {lista.length > 0 && linhas.length === 0 && <p className="sniper__vazio">Nenhuma venda com esse filtro.</p>}

      {linhas.length > 0 && (
        <div className="merc__tabela merc__tabela--vendas" role="table">
          <div className="merc__linha merc__linha--vendas merc__linha--cab" role="row">
            <span>Quando</span><span>Item</span><span>Comprador</span><span className="merc__v-taxa">Taxa</span><span className="merc__v-liq">Recebido</span>
          </div>
          {(() => {
            let diaAtual = null;
            return linhas.slice(0, mostrando).map((l) => {
              const dia = rotuloDia(l.em, agora);
              const novoDia = dia !== diaAtual;
              diaAtual = dia;
              const gema = ehGema(l.moeda);
              const { qtd, nome } = lerDescricao(l.descricao);
              const taxa = Math.max(0, l.bruto - l.valor);
              const moeda = gema ? 'orb' : 'gold';
              return (
                <React.Fragment key={l.id}>
                  {novoDia && <div className="merc__dia" role="presentation">{dia}</div>}
                  <div className={`merc__linha merc__linha--vendas ${gema ? 'is-gema' : 'is-ouro'}`} role="row">
                    <span className="merc__quando" title={fmtDataHora(l.em)}><b>{fmtHora(l.em)}</b></span>
                    <span className="merc__item" title={l.descricao}>
                      {qtd > 1 && <i className="merc__qtd">{qtd}×</i>}
                      <span>{l.ficha?.shiny && <span className="merc__shiny">★</span>}{nome}</span>
                    </span>
                    <span className="merc__jog" title={String(l.comprador || '')}><span className="merc__jog-nome">{String(l.comprador || '?')}</span></span>
                    <span className="merc__v-taxa" title={`Preço de venda: ${fmtPreco(l.bruto, moeda)}`}>{gema ? <Gema /> : <Ouro />}{fmtPreco(taxa, moeda)}</span>
                    <b className={`merc__v-liq ${gema ? 'merc__gemas' : ''}`}>{gema ? <Gema /> : <Ouro />}{fmtPreco(l.valor, moeda)}</b>
                  </div>
                </React.Fragment>
              );
            });
          })()}
        </div>
      )}
      {linhas.length > mostrando && (
        <button type="button" className="sniper__btn" onClick={() => setMostrando((n) => n + 100)}>
          Mostrar mais ({(linhas.length - mostrando).toLocaleString('pt-BR')} restantes)
        </button>
      )}
    </div>
  );
}

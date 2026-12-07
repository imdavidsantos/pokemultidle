import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useDismiss from '../../../shared/hooks/useDismiss';
import MenuAnuncio from './MenuAnuncio';
import ComprarQuantidade from './ComprarQuantidade';
import MeusAnuncios, { MEUS_SEG } from './MeusAnuncios';
import VendasHistorico from './VendasHistorico';
import AnunciarPanel from '../AnunciarPanel/AnunciarPanel';
import { DEV, salvarConfig, useSniperConfig, useSniperStatus } from '../../sniper/sniperStore';
import { pedirMercado, useMercado, usePrimeiraContaComCatalogo } from '../mercadoStore';
import {
  BANDAS_NOTA, CRITERIOS, ORDENS, corPotencia, TIPOS_POKEMON, buscar, buscarSufixo, categoriasDoCatalogo, faixaNota, fmtDecimal, fmtGemas, fmtOuro, fmtPreco, norm, rotuloCategoria, rotuloItem,
  textoIdade, textoLiberacao, urlIcone, vivo,
} from '../mercadoUtils';
import '../../sniper/SniperPanel/SniperPanel.css';
import './MercadoPanel.css';

const CHAVE_CENTRO = 'rmt:centralizado';

// Onde o usuário estava no painel (aba, filtros, item aberto…) fica guardado em memória enquanto o app está aberto:
// fechar e abrir o RMT volta ao mesmo lugar. Fechou o app, começa do zero. As leituras do mercado continuam só com o painel aberto.
const memoriaRmt = {};
function useEstadoRmt(chave, inicial) {
  const [valor, setValor] = useState(() => (chave in memoriaRmt ? memoriaRmt[chave] : inicial));
  memoriaRmt[chave] = valor;
  return [valor, setValor];
}
const INTERVALO_MS = 10000;      // Todo anúncio novo fica ~2 min sem poder ser comprado, então não precisa reler a cada 3 s. Só roda com este painel aberto
const ESCALONAR_MS = 250;        // "Todas": uma categoria por vez, sem mandar tudo no mesmo instante
const RESPOSTA_MAX_MS = 8000;    // espera pela resposta de uma página antes de pedir de novo
const MAX_PAGINAS = 200;         // trava de segurança no pedido de páginas (200 × 24 = 4.800 itens)
const HIST_INTERVALO_MS = 15000;  // histórico de vendas: relê a página aberta enquanto a aba Histórico está aberta
const BLOCO_ANUNCIOS = 100;      // a lista de anúncios aparece em blocos (botão "Mostrar mais") para não pesar

// Junta as páginas de uma resposta que ainda valem (pedidas depois da última troca de filtro e recentes). Tira repetidos (a lista anda enquanto lê).
function juntarPaginas(d, desde, agora, chave) {
  if (!d) return null;
  const nPag = d.porPagina > 0 && d.total > 0 ? Math.min(MAX_PAGINAS, Math.ceil(d.total / d.porPagina)) : 1;
  const validade = 90000 + nPag * 3000;   // uma volta completa pode demorar (o servidor responde uma página por vez); com o jogo limitando mensagens ("Devagar aí") a lista não some logo
  const vale = (pg) => pg && pg.em >= desde && agora - pg.em <= validade;
  if (!vale(d.paginas[0])) return null;
  const vistos = new Set();
  const itens = [];
  let carregadas = 0;
  for (let i = 0; i < nPag; i++) {
    const pg = d.paginas[i];
    if (!vale(pg)) continue;
    carregadas++;
    for (const x of pg.itens) {
      const k = x[chave];
      if (k != null) { if (vistos.has(k)) continue; vistos.add(k); }
      itens.push(x);
    }
  }
  return { itens, nPag, carregadas, total: d.total };
}

// Mesmo pedido que o próprio jogo manda ao abrir a aba Pokemon (a lista sai do catálogo de espécies do servidor)
const PEDIDO_ESPECIES = {
  t: 'market.especies', tipo: 'pokemon', busca: '', ordem: 'recentes', criterios: [], elementos: [], tiposUnidos: true, categoria: '',
  soShiny: false, soP5: false, soMega: false, soLendario: false, soTmElemental: false, soTmAoe: false, semOutland: false, nivelMin: '', nivelMax: '',
};

const FILTROS_PADRAO = { soShiny: false, soP5: false, soMega: false, soLendario: false, soTmElemental: false, soTmAoe: false, semOutland: false };
const RARIDADE = [
  ['soShiny', 'Só shiny'], ['soP5', 'Apenas P5'], ['soMega', 'Mega Evolução'], ['soLendario', 'Lendários'],
  ['soTmElemental', 'Possui Z-Move'], ['soTmAoe', 'Possui TM AoE'],
];

// Filtros que o painel confere sozinho nos anúncios que chegam (o servidor nem sempre aplica esses filtros na lista de anúncios)
const ehVerdadeiro = (v) => v === true || v === 1 || (typeof v === 'string' && /^(true|1|sim)$/i.test(v));
function ehShiny(c, nome) {
  if (!c) return false;
  for (const k of Object.keys(c)) if (k.split('.').pop().toLowerCase().includes('shiny') && ehVerdadeiro(c[k])) return true;
  return /\bshiny\b/i.test(String(nome || ''));
}
const ehMega = (nome) => /\bmega\b/i.test(String(nome || ''));

// Preço digitado: aceita 50000000, 50.000.000, 50m, 1,5m, 800k, 4b (0 = sem limite)
function lerPreco(txt) {
  const t = String(txt || '').toLowerCase().replace(/\s/g, '');
  const mult = { k: 1e3, m: 1e6, b: 1e9 };
  const dec = t.match(/^(\d+)[.,](\d{1,2})([kmb])$/);
  if (dec) return Math.round(Number(`${dec[1]}.${dec[2]}`) * mult[dec[3]]);
  const m = t.replace(/[.,]/g, '').match(/^(\d+)([kmb])?$/);
  return m ? Number(m[1]) * (mult[m[2]] || 1) : 0;
}
const SEM_LIMITE = { gold: '', orb: '' };
const dentroDoLimite = (min, max) => !(max > 0) || (Number(min) > 0 && Number(min) <= max);

function PrecoMax({ moedas, valor, onChange }) {
  return (
    <div className="merc__grupo">
      <div className="merc__sec">Preço máximo</div>
      {moedas.map((m) => {
        const n = lerPreco(valor[m]);
        return (
          <label key={m} className="merc__preco-lim">
            {m === 'orb' ? <Gema /> : <Ouro />}
            <input
              className="sniper__input"
              placeholder="sem limite (ex.: 50m)"
              value={valor[m]}
              onChange={(e) => onChange({ ...valor, [m]: e.target.value.replace(/[^\d.,kmbKMB\s]/g, '') })}
              aria-label={`Preço máximo em ${m === 'orb' ? 'gemas' : 'ouro'}`}
            />
            {n > 0 && <small className="merc__dica">até {n.toLocaleString('pt-BR')}</small>}
          </label>
        );
      })}
    </div>
  );
}

function useAtraso(valor, ms) {
  const [v, setV] = useState(valor);
  useEffect(() => { const t = setTimeout(() => setV(valor), ms); return () => clearTimeout(t); }, [valor, ms]);
  return v;
}

const Ouro = () => <span className="merc__moeda merc__moeda--ouro" aria-label="ouro" />;
const Gema = () => <span className="merc__moeda merc__moeda--gema" aria-label="gemas" />;

function Icone({ src, nome }) {
  const [falhou, setFalhou] = useState(false);
  useEffect(() => { setFalhou(false); }, [src]);
  if (!src || falhou) return <span className="merc__ico merc__ico--vazio" aria-hidden="true">{String(nome || '?').charAt(0)}</span>;
  return <img className="merc__ico" src={src} alt="" loading="lazy" draggable={false} onError={() => setFalhou(true)} />;
}

function CardItem({ item, onOfertas }) {
  const lin = item.lin;
  return (
    <div className="merc__card">
      <div className="merc__card-ico"><Icone src={urlIcone(item.icone)} nome={item.nome} /></div>
      <div className="merc__card-nome" title={item.nome}>{item.nome}</div>
      <div className="merc__card-info">
        {rotuloItem(item.categoria)}
        {lin ? ` · ${lin.anuncios} anúncio(s) · ${lin.unidades} unidade(s)` : ' · sem anúncios'}
      </div>
      <div className="merc__precos">
        <div><span>A partir de:</span><b><Ouro />{fmtOuro(lin?.minGold)}</b></div>
        <div><span>A partir de:</span><b className="merc__gemas"><Gema />{fmtGemas(lin?.minOrb)}</b></div>
      </div>
      <button type="button" className="merc__ofertas" disabled={!lin} onClick={() => onOfertas(item)}>Ver ofertas</button>
    </div>
  );
}

function CardEspecie({ e, moeda, onAbrir }) {
  return (
    <div className="merc__card merc__card--clicavel" onClick={() => onAbrir(e)} role="button" tabIndex={0} onKeyDown={(ev) => { if (ev.key === 'Enter') onAbrir(e); }}>
      <div className="merc__card-ico merc__card-ico--poke"><span className="merc__dex">#{e.speciesId}</span></div>
      <div className="merc__card-nome" title={e.nome}>{e.nome}</div>
      <div className="merc__tipos">
        {e.tipos.map((t) => <span key={t} className={`merc__tipo merc__tipo--${String(t).toLowerCase()}`}>{t}</span>)}
      </div>
      <div className="merc__card-info">
        {e.anuncios} anúncio(s){e.shinys > 0 ? ` · ${e.shinys} shiny` : ''}
      </div>
      <div className="merc__flags">
        {e.temP5 && <span className="merc__pot" style={{ '--cp': corPotencia(5) }}>P5</span>}
        {e.temTmElemental && <span>TM elemental</span>}
        {e.temTmAoe && <span>TM AoE</span>}
      </div>
      <div className="merc__precos">
        <div><span>A partir de:</span><b className={moeda === 'orb' ? 'merc__gemas' : ''}>{moeda === 'orb' ? <Gema /> : <Ouro />}{moeda === 'orb' ? fmtGemas(e.minOrb) : fmtOuro(e.minGold)}</b></div>
      </div>
      <button type="button" className="merc__ofertas" onClick={(ev) => { ev.stopPropagation(); onAbrir(e); }}>Ver anúncios</button>
    </div>
  );
}

const IVS = [['hp', 'HP'], ['atk', 'ATK'], ['def', 'DEF'], ['spAtk', 'SpA'], ['spDef', 'SpD'], ['speed', 'SPD']];

// Nota de 0 a 10 em 10 barrinhas (uma por ponto): as já alcançadas acesas, a atual preenchida até a fração
function Nota({ nota }) {
  const n = Math.max(0, Math.min(10, Number(nota) || 0));
  const faixa = faixaNota(n);
  const frac = n >= 10 ? 1 : n - Math.floor(n);
  return (
    <span className="merc__nota" style={{ '--cor': BANDAS_NOTA[faixa] }} title={`Nota ${fmtDecimal(n)} de 10`}>
      <b>{fmtDecimal(n)}</b>
      <span className="merc__nota-bar" aria-hidden="true">
        {BANDAS_NOTA.map((cor, i) => (
          <i key={cor} style={i < faixa ? { background: cor } : i === faixa ? { background: `linear-gradient(90deg, ${cor} ${frac * 100}%, rgba(255,255,255,.12) ${frac * 100}%)` } : undefined} />
        ))}
      </span>
    </span>
  );
}

// Um anúncio de Pokémon: em cima nome, nível, P, nota, vendedor e preço; embaixo só IVs, quality, IV total e tipos.
function LinhaPokemon({ l, moeda, agora, onEscolher }) {
  const c = l.campos || {};
  const nome = buscar(c, ['nome', 'pokemonNome']) ?? '?';
  const nivel = buscar(c, ['level', 'nivel']);
  const pot = buscar(c, ['potencia']);
  const nota = buscar(c, ['nota']);
  const shiny = ehShiny(c, nome);
  const lib = textoLiberacao(l.compravelEm, agora);
  const ivs = IVS.map(([k, rot]) => [rot, buscarSufixo(c, `ivs.${k}`)]).filter(([, v]) => v != null);
  const ivTotal = buscar(c, ['ivTotal']);
  const quality = buscar(c, ['quality']);
  const tipos = String(buscar(c, ['tipos']) ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  const faixa = nota != null ? faixaNota(nota) : null;
  return (
    <div
      className="merc__poke merc__poke--clicavel"
      style={faixa != null ? { '--cor': BANDAS_NOTA[faixa] } : undefined}
      role="button"
      tabIndex={0}
      title="Clique para comprar, configurar o sniper ou abrir no jogo"
      onClick={() => onEscolher?.({
        tipo: 'pokemon', anuncioId: l.id, nome, speciesId: buscar(c, ['speciesId']) ?? null,
        preco: l.preco, moeda: l.moeda || moeda, qtd: l.qtd || 1, compravelEm: l.compravelEm,
      })}
      onKeyDown={(ev) => { if (ev.key === 'Enter') ev.currentTarget.click(); }}
    >
      <div className="merc__poke-topo">
        <b className="merc__poke-nome">{shiny && <span className="merc__shiny">★</span>}{nome}</b>
        {nivel != null && <span className="merc__chip">Nv {Number(nivel).toLocaleString('pt-BR')}</span>}
        {pot != null && <span className="merc__pot" style={{ '--cp': corPotencia(pot) }}>P{pot}</span>}
        {nota != null && <Nota nota={nota} />}
        {lib && <span className="merc__poke-lib">{lib}</span>}
        <span className="merc__poke-vend" title={l.vendedor}>{l.vendedor}</span>
        <b className={`merc__poke-preco ${moeda === 'orb' ? 'merc__gemas' : ''}`}>{moeda === 'orb' ? <Gema /> : <Ouro />}{fmtPreco(l.preco, moeda)}</b>
      </div>
      {(ivs.length > 0 || ivTotal != null || quality != null || tipos.length > 0) && (
        <div className="merc__poke-det">
          {ivs.map(([rot, v]) => <span key={rot} className="merc__iv"><i>{rot}</i><b className={Number(v) < 16 ? 'merc__iv-n merc__iv-n--baixo' : 'merc__iv-n merc__iv-n--alto'}>{v}</b></span>)}
          {ivTotal != null && <span className="merc__poke-dest"><i>IV total</i>{ivTotal}</span>}
          {quality != null && <span className="merc__poke-dest"><i>Quality</i>{fmtDecimal(quality)}</span>}
          {tipos.length > 0 && (
            <span className="merc__tipos">
              {tipos.map((t) => <span key={t} className={`merc__tipo merc__tipo--${t.toLowerCase()}`}>{t}</span>)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// "Filtrar por": escolhe vários critérios de ordenação; o número no botão é a prioridade (ordem dos cliques)
function FiltrarPor({ valor, onChange }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef(null);
  const fechar = useCallback(() => setAberto(false), []);
  useDismiss(ref, aberto, fechar);
  const alternar = (id) => onChange(valor.includes(id) ? valor.filter((x) => x !== id) : [...valor, id]);
  const primeiro = CRITERIOS.find((c) => c.id === valor[0]);
  return (
    <div className="merc__filtrar" ref={ref}>
      <span>Filtrar por</span>
      <button type="button" className={`sniper__input merc__filtrar-btn ${valor.length ? 'is-on' : ''}`} aria-expanded={aberto} onClick={() => setAberto((a) => !a)}>
        <span>{primeiro ? primeiro.rotulo : 'Nenhum'}</span>
        {valor.length > 0 && <b className="merc__filtrar-qtd">{valor.length}</b>}
        <span aria-hidden="true">{aberto ? '▴' : '▾'}</span>
      </button>
      {aberto && (
        <div className="merc__filtrar-menu">
          <p>Escolha quantos quiser — o número diz a prioridade, na ordem em que você clicou. O “Ordenar por” desempata o resto (é assim que sai “P5 mais barato”).</p>
          <div className="merc__filtrar-grade">
            {CRITERIOS.map((c) => {
              const pos = valor.indexOf(c.id);
              return (
                <button key={c.id} type="button" aria-pressed={pos >= 0} className={`merc__filtro merc__crit ${pos >= 0 ? 'is-on' : ''}`} onClick={() => alternar(c.id)}>
                  {pos >= 0 && <span className="merc__crit-n">{pos + 1}</span>}
                  {c.rotulo}
                </button>
              );
            })}
          </div>
          <button type="button" className="sniper__btn merc__filtrar-limpar" disabled={!valor.length} onClick={() => onChange([])}>limpar critérios</button>
        </div>
      )}
    </div>
  );
}

// "xx/xx/xxx, xx:xx" como no histórico do jogo
const fmtData = (ms) => {
  const d = new Date(Number(ms));
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleDateString('pt-BR')}, ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
};
const fmtHora = (ms) => new Date(Number(ms)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

// "há 12 s", "há 5 min", "há 3 h", "há 2 d"
function haQuanto(ms, agora) {
  const s = Math.max(0, Math.round((agora - Number(ms)) / 1000));
  if (s < 60) return `há ${s} s`;
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  return `há ${Math.floor(s / 86400)} d`;
}

// "Hoje", "Ontem" ou a data
function rotuloDia(ms, agora) {
  const dia = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const dif = Math.round((dia(agora) - dia(ms)) / 86400000);
  if (dif === 0) return 'Hoje';
  if (dif === 1) return 'Ontem';
  return new Date(Number(ms)).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
}

// "3× Bicycle Fragment" -> { qtd: 3, nome: 'Bicycle Fragment' }
function lerDescricao(txt) {
  const m = /^\s*(\d+)\s*[×x]\s*(.+)$/i.exec(txt || '');
  return m ? { qtd: Number(m[1]) || 1, nome: m[2] } : { qtd: 1, nome: txt || '—' };
}

// nome do jogador (sem avatar)
function Jogador({ nome }) {
  const s = String(nome || '?');
  return <span className="merc__jog" title={s}><span className="merc__jog-nome">{s}</span></span>;
}

// Resumo das vendas da página: último, média, menor e maior preço (por unidade), uma faixa por moeda
function ResumoHistorico({ linhas, moeda: filtro }) {
  const grupos = ['gold', 'orb'].filter((m) => !filtro || filtro === m).map((moeda) => {
    const un = linhas.filter((l) => (l.moeda === 'orb') === (moeda === 'orb')).map((l) => ({ v: l.bruto / lerDescricao(l.descricao).qtd, em: l.em }));
    if (!un.length) return { moeda, n: 0 };
    const vals = un.map((x) => x.v);
    return {
      moeda,
      ultimo: un[0].v,
      media: vals.reduce((a, b) => a + b, 0) / vals.length,
      menor: Math.min(...vals),
      maior: Math.max(...vals),
      n: vals.length,
    };
  });
  return (
    <div className="merc__resumo">
      {grupos.map((g) => (
        <div key={g.moeda} className={`merc__resumo-grupo ${g.moeda === 'orb' ? 'is-gema' : 'is-ouro'}`}>
          <div className="merc__resumo-moeda">{g.moeda === 'orb' ? <Gema /> : <Ouro />}{g.moeda === 'orb' ? 'Gemas' : 'Ouro'}<small>{g.n} vendas</small></div>
          {[['Último', g.ultimo], ['Média', g.media], ['Menor', g.menor], ['Maior', g.maior]].map(([rot, v]) => (
            <div key={rot} className="merc__resumo-n"><span>{rot}</span><b>{g.n ? fmtPreco(Math.round(v), g.moeda) : '—'}</b></div>
          ))}
        </div>
      ))}
    </div>
  );
}

// Vendas recentes do item (mesma lista da aba Histórico do jogo): data, item, vendedor, comprador e valor pago. 30 por página.
function Historico({ hist, agora, onMoeda, onPagina }) {
  const d = hist.dados && hist.dados.em >= hist.desde && hist.dados.pagina === hist.pagina ? hist.dados : null;
  const demora = !d && agora - hist.desde > 8000;

  // varia em relação à venda anterior (mais antiga) na mesma moeda, por unidade
  const linhas = useMemo(() => {
    if (!d) return [];
    const un = (l) => l.bruto / lerDescricao(l.descricao).qtd;
    return d.linhas.map((l, i) => {
      const ant = d.linhas.slice(i + 1).find((o) => (o.moeda === 'orb') === (l.moeda === 'orb'));
      const pct = ant && un(ant) > 0 ? ((un(l) - un(ant)) / un(ant)) * 100 : null;
      return { ...l, pct };
    });
  }, [d]);

  let diaAtual = null;
  return (
    <div className="merc__hist">
      <div className="merc__hist-filtros">
        <span className="merc__hist-rot">Moeda</span>
        <div className="merc__seg" role="group" aria-label="Moeda do histórico">
          {[['', 'Todas'], ['gold', 'Ouro'], ['orb', 'Gemas']].map(([id, rot]) => (
            <button key={id || 'todas'} type="button" aria-pressed={hist.moeda === id} className={`merc__seg-btn ${hist.moeda === id ? 'is-on' : ''}`} onClick={() => onMoeda(id)}>{rot}</button>
          ))}
        </div>
        {d && <span className="merc__hist-ao-vivo"><i aria-hidden="true" />atualiza a cada 15 s</span>}
      </div>

      {!d && <p className="sniper__vazio">{demora ? 'O jogo não respondeu ao pedido do histórico. Tente de novo.' : 'Carregando histórico…'}</p>}
      {d && d.linhas.length === 0 && <p className="sniper__vazio">Nenhuma venda registrada.</p>}
      {d && d.linhas.length > 0 && (
        <>
          <ResumoHistorico linhas={d.linhas} moeda={hist.moeda} />
          <div className="merc__tabela merc__tabela--hist" role="table">
            <div className="merc__linha merc__linha--hist merc__linha--cab" role="row">
              <span>Quando</span><span>Item</span><span className="merc__trocas"><span>Vendedor</span><span>Comprador</span></span><span>Valor</span>
            </div>
            {linhas.map((l) => {
              const rotDia = rotuloDia(l.em, agora);
              const novoDia = rotDia !== diaAtual;
              diaAtual = rotDia;
              const { qtd, nome } = lerDescricao(l.descricao);
              const gema = l.moeda === 'orb';
              const sobe = l.pct !== null && Math.abs(l.pct) >= 0.5 ? l.pct > 0 : null;
              return (
                <React.Fragment key={l.id}>
                  {novoDia && <div className="merc__dia" role="presentation">{rotDia}</div>}
                  <div className={`merc__linha merc__linha--hist ${gema ? 'is-gema' : 'is-ouro'}`} role="row">
                    <span className="merc__quando" title={fmtData(l.em)}>
                      <b>{fmtHora(l.em)}</b>
                      <small>{haQuanto(l.em, agora)}</small>
                    </span>
                    <span className="merc__item" title={l.descricao}>
                      {qtd > 1 && <i className="merc__qtd">{qtd}×</i>}
                      <span>{nome}</span>
                    </span>
                    <span className="merc__trocas">
                      <Jogador nome={l.vendedor} />
                      <Jogador nome={l.comprador} />
                    </span>
                    <span className="merc__valor">
                      <b>{gema ? <Gema /> : <Ouro />}{fmtPreco(l.bruto, l.moeda)}</b>
                      {sobe !== null && (
                        <small className={sobe ? 'is-sobe' : 'is-desce'} title="Em relação à venda anterior">{sobe ? '▲' : '▼'} {Math.abs(l.pct).toFixed(1).replace('.', ',')}%</small>
                      )}
                    </span>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </>
      )}

      <div className="merc__hist-pag">
        <button type="button" className="sniper__btn" disabled={hist.pagina <= 0} onClick={() => onPagina(hist.pagina - 1)} aria-label="Página anterior">‹</button>
        <span>Página <b>{hist.pagina + 1}</b></span>
        <button type="button" className="sniper__btn" disabled={!d || !d.temMais} onClick={() => onPagina(hist.pagina + 1)} aria-label="Próxima página">›</button>
      </div>
    </div>
  );
}

// Normaliza o texto de moeda que o jogo manda ('gold'/'coins' -> 'gold'; 'orb'/'gemas' -> 'orb'); '' se não vier
const moedaDe = (m) => {
  const x = String(m || '').toLowerCase();
  if (['gold', 'coins', 'coin'].includes(x)) return 'gold';
  if (['orb', 'orbs', 'gemas', 'gema', 'gems'].includes(x)) return 'orb';
  return '';
};

function Ofertas({ oferta, dados, desde, agora, hist, contas, onHistorico, onHistMoeda, onHistPagina, onTrocarMoeda, onVoltar, onEscolher }) {
  const [compraQtd, setCompraQtd] = useState(false);   // popup "Comprar em quantidade"
  // Só vale resposta do MESMO item E da MESMA moeda que está marcada. Uma resposta atrasada da outra moeda
  // (pedida antes do clique em Ouro/Gemas) não pode ser desenhada com o rótulo da moeda nova.
  const moedaDados = moedaDe(dados?.moeda);
  const doItem = dados && dados.itemId === oferta.itemId && dados.em >= desde && (!moedaDados || moedaDados === oferta.moeda);
  const linhas = doItem ? dados.linhas.filter((l) => { const m = moedaDe(l.moeda); return !m || m === oferta.moeda; }) : null;
  // Se a resposta veio inteira de outra moeda, trata como "ainda carregando" (e não como "nenhuma oferta")
  const linhasAtuais = linhas && dados.linhas.length > 0 && linhas.length === 0 ? null : linhas;
  return (
    <div className="merc__ofertas-vista">
      <div className="merc__ofertas-topo">
        <button type="button" className="sniper__btn" onClick={onVoltar}>← Voltar</button>
        <Icone src={urlIcone(oferta.icone)} nome={oferta.nome} />
        <b>{oferta.nome}</b>
        <div className="merc__ofertas-acoes">
          <button
            type="button"
            className="sniper__btn merc__hist-btn"
            disabled={hist.aberto || !linhasAtuais || linhasAtuais.length === 0}
            onClick={() => setCompraQtd(true)}
            title="Comprar várias unidades de uma vez, juntando os anúncios mais baratos"
          >
            Comprar em quantidade
          </button>
          <button
            type="button"
            className={`sniper__btn merc__hist-btn ${hist.aberto ? 'is-on' : ''}`}
            aria-pressed={hist.aberto}
            onClick={onHistorico}
            title="Vendas recentes deste item"
          >
            Histórico
          </button>
          <div className="merc__seg" role="radiogroup" aria-label="Moeda">
            {[['gold', 'Ouro'], ['orb', 'Gemas']].map(([id, rot]) => {
              const ligado = !hist.aberto && oferta.moeda === id;   // com o histórico aberto nenhuma das duas fica marcada; clicar volta para as ofertas
              return (
                <button key={id} type="button" role="radio" aria-checked={ligado} className={`merc__seg-btn ${ligado ? 'is-on' : ''}`} onClick={() => onTrocarMoeda(id)}>{rot}</button>
              );
            })}
          </div>
        </div>
      </div>

      {hist.aberto && <Historico hist={hist} agora={agora} onMoeda={onHistMoeda} onPagina={onHistPagina} />}

      {!hist.aberto && linhasAtuais === null && <p className="sniper__vazio">Carregando ofertas…</p>}
      {!hist.aberto && linhasAtuais && linhasAtuais.length === 0 && <p className="sniper__vazio">Nenhuma oferta nesta moeda.</p>}
      {!hist.aberto && linhasAtuais && linhasAtuais.length > 0 && (
        <div className="merc__tabela" role="table">
          <div className="merc__linha merc__linha--cab" role="row">
            <span>Vendedor</span><span>Qtd</span><span>Preço</span><span>Detalhe</span>
          </div>
          {linhasAtuais.map((l) => {
            const lib = textoLiberacao(l.compravelEm, agora);
            const det = [l.ficha?.numero != null ? `#${l.ficha.numero}` : '', l.ficha?.casaRaridade || '', lib].filter(Boolean).join(' · ');
            return (
              <div
                key={l.id}
                className="merc__linha merc__linha--clicavel"
                role="row"
                tabIndex={0}
                title="Clique para comprar, configurar o sniper ou abrir no jogo"
                onClick={() => onEscolher?.({
                  tipo: 'item', anuncioId: l.id, nome: oferta.nome, itemId: oferta.itemId,
                  preco: l.preco, moeda: l.moeda || oferta.moeda, qtd: l.qtd, compravelEm: l.compravelEm,
                })}
                onKeyDown={(ev) => { if (ev.key === 'Enter') ev.currentTarget.click(); }}
              >
                <span title={l.vendedor}>{l.vendedor}</span>
                <span>{Number(l.qtd).toLocaleString('pt-BR')}</span>
                <b>{oferta.moeda === 'orb' ? <Gema /> : <Ouro />}{fmtPreco(l.preco, oferta.moeda)}</b>
                <span className="merc__det">{det}</span>
              </div>
            );
          })}
        </div>
      )}

      {compraQtd && linhasAtuais && (
        <ComprarQuantidade oferta={oferta} linhas={linhasAtuais} contas={contas} agora={agora} onFechar={() => setCompraQtd(false)} />
      )}
    </div>
  );
}

export default function MercadoPanel({ accounts, onClose }) {
  const [vista, setVista] = useEstadoRmt('vista', 'mercado');     // 'mercado' | 'meus' (meus anúncios)
  const [tipo, setTipo] = useEstadoRmt('tipo', 'itens');           // 'itens' | 'pokemon'
  const [categoria, setCategoria] = useEstadoRmt('categoria', '');      // '' = todas
  const [buscaItens, setBuscaItens] = useEstadoRmt('buscaItens', '');         // cada aba guarda a sua própria busca
  const [buscaPokemon, setBuscaPokemon] = useEstadoRmt('buscaPokemon', '');
  const busca = tipo === 'pokemon' ? buscaPokemon : buscaItens;
  const setBusca = tipo === 'pokemon' ? setBuscaPokemon : setBuscaItens;
  const [ocultar, setOcultar] = useEstadoRmt('ocultar', true);        // ocultar sem estoque
  const [moedaPoke, setMoedaPoke] = useEstadoRmt('moedaPoke', 'gold');
  const [filtros, setFiltros] = useEstadoRmt('filtros', FILTROS_PADRAO);   // só shiny, P5, mega…
  const [elementos, setElementos] = useEstadoRmt('elementos', []);            // tipos escolhidos
  const [nivel, setNivel] = useEstadoRmt('nivel', { min: '', max: '' });
  const [ordem, setOrdem] = useEstadoRmt('ordem', 'recentes');
  const [criterios, setCriterios] = useEstadoRmt('criterios', []);           // "Filtrar por": ids na ordem de prioridade (ex.: ['iv'])
  const [precoMax, setPrecoMax] = useEstadoRmt('precoMax', SEM_LIMITE);   // limite de preço por moeda (texto digitado)
  const [agregar, setAgregar] = useEstadoRmt('agregar', true);              // agrupar por espécie (desligado = lista de anúncios)
  const [especie, setEspecie] = useEstadoRmt('especie', null);              // { speciesId, nome } aberta em "Ver anúncios"
  const [anunciarAberto, setAnunciarAberto] = useState(false);   // janela Anunciar / Venda automática
  const [menu, setMenu] = useState(null);          // anúncio clicado: abre o menu de comprar / sniper / abrir no jogo
  const [oferta, setOferta] = useEstadoRmt('oferta', null);          // { itemId, nome, icone, moeda } | null
  const [histAberto, setHistAberto] = useEstadoRmt('histAberto', false);   // dentro das ofertas de um item: mostra o histórico de vendas
  const [histMoeda, setHistMoeda] = useEstadoRmt('histMoeda', '');         // '' = todas | 'gold' | 'orb'
  const [histPagina, setHistPagina] = useEstadoRmt('histPagina', 0);        // começa em 0, como no jogo
  const [histDesde, setHistDesde] = useState(0);          // só vale resposta pedida depois da última troca de página/moeda
  const [agora, setAgora] = useState(() => Date.now());
  const [desde, setDesde] = useState(0);              // só vale resposta pedida depois da última troca de filtro
  const [centro, setCentro] = useState(() => {
    try { return localStorage.getItem(CHAVE_CENTRO) !== '0'; } catch { return true; }
  });

  // Sem seletor de conta: o mercado é o mesmo para todas, então lê da primeira que já recebeu o catálogo do jogo (logada)
  const slotComCatalogo = usePrimeiraContaComCatalogo(accounts.map((a) => a.slot));
  const [slotLeitura, setSlotLeitura] = useEstadoRmt('slotLeitura', null);   // conta escolhida para ler o mercado (null = automático)
  const conta = accounts.find((a) => a.slot === slotLeitura) ?? accounts.find((a) => a.slot === slotComCatalogo) ?? accounts[0];
  const slotAtual = conta?.slot;
  const status = useSniperStatus(slotAtual);
  const conectado = !!status.socket;
  // "Meus anúncios" tem a sua própria conta, separada da que lê o mercado (cada vista lembra a sua escolha)
  const [slotMeus, setSlotMeus] = useEstadoRmt('slotMeus', null);
  const contaMeus = accounts.find((a) => a.slot === slotMeus) ?? accounts[0];
  const statusMeus = useSniperStatus(contaMeus?.slot);
  const conectadoMeus = !!statusMeus.socket;
  const ehMeus = vista === 'meus';
  const contaVista = ehMeus ? contaMeus : conta;   // conta mostrada no topo conforme a vista aberta
  const slotVista = contaVista?.slot;
  const conectadoVista = ehMeus ? conectadoMeus : conectado;
  const cfgVista = useSniperConfig(slotVista);
  const merc = useMercado(slotAtual);
  const nivelAplicado = useAtraso(nivel, 600);   // espera parar de digitar antes de pedir de novo
  const buscaAplicada = useAtraso(busca, 600);
  const categorias = useMemo(() => categoriasDoCatalogo(merc.catalogo), [merc.catalogo]);

  useEffect(() => {
    try { localStorage.setItem(CHAVE_CENTRO, centro ? '1' : '0'); } catch { /* sem storage */ }
  }, [centro]);

  useEffect(() => {
    if (!centro) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [centro, onClose]);

  // relógio só para esconder dados velhos e mostrar "atualizado há Ns"
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Leitura: ao abrir/mudar de filtro pede na hora e depois a cada 10 s, só enquanto este painel estiver aberto.
  // Pokémon: o servidor responde uma página por vez e devagar, então pede UMA página, espera a resposta (tenta de novo se não vier)
  // e só então pede a próxima, até a última; depois recomeça. O sniper não passa por aqui (só página 0).
  const chaveCats = categorias.join('|');
  const chaveFiltros = JSON.stringify([filtros, elementos, nivelAplicado, ordem, criterios, agregar, especie?.speciesId ?? null, agregar && !especie ? '' : buscaAplicada]);
  const mercRef = useRef(merc);
  useEffect(() => { mercRef.current = merc; });   // o laço de páginas lê o que já chegou sem recriar o efeito
  useEffect(() => {
    if (!slotAtual || !conectado || vista !== 'mercado') return undefined;   // na vista "Meus anúncios" o mercado não é lido
    const timers = [];
    let parar = false;
    setDesde(Date.now());

    if (!oferta && tipo === 'pokemon') {
      const f = { ...filtros, elementos, tiposUnidos: true, nivelMin: nivelAplicado.min, nivelMax: nivelAplicado.max };
      const anuncios = !!especie || !agregar;
      const chave = anuncios ? 'pokemons' : 'especies';
      const msgBase = anuncios
        ? {   // anúncios de verdade (mesmo pedido que o sniper usa), acrescido dos filtros
          ...f, t: 'market.listar', tipo: 'pokemon', ordem, criterios, moeda: moedaPoke, elemento: elementos[0] || '',
          busca: especie ? especie.nome : buscaAplicada, speciesId: especie ? especie.speciesId : undefined,
        }
        : { ...PEDIDO_ESPECIES, ...f, ordem, criterios, moeda: moedaPoke };
      const esperar = (ms) => new Promise((ok) => timers.push(setTimeout(ok, ms)));
      const respondeu = (pagina, depois) => (mercRef.current[chave]?.paginas?.[pagina]?.em ?? 0) >= depois;
      (async () => {
        while (!parar) {
          let n = 1;
          for (let pagina = 0; pagina < n && !parar; pagina++) {
            let ok = false;
            for (let tentativa = 0; tentativa < 3 && !ok && !parar; tentativa++) {
              const t0 = Date.now();
              pedirMercado(slotAtual, { ...msgBase, pagina });
              while (!parar && Date.now() - t0 < RESPOSTA_MAX_MS && !respondeu(pagina, t0)) await esperar(100);
              ok = respondeu(pagina, t0);
            }
            if (ok) {
              const d = mercRef.current[chave];
              n = d.porPagina > 0 && d.total > 0 ? Math.min(MAX_PAGINAS, Math.ceil(d.total / d.porPagina)) : 1;
            }
            await esperar(ESCALONAR_MS);
          }
          await esperar(INTERVALO_MS);
        }
      })();
      return () => { parar = true; timers.forEach(clearTimeout); };
    }

    const pedir = () => {
      if (oferta) {
        if (!histAberto) pedirMercado(slotAtual, { t: 'market.item', itemId: oferta.itemId, moeda: oferta.moeda });   // com o histórico aberto, não relê as ofertas
      } else {
        const lista = categoria ? [categoria] : (categorias.length ? categorias : ['']);
        lista.forEach((cat, i) => {
          timers.push(setTimeout(() => pedirMercado(slotAtual, { t: 'market.itens', elementos: [], categoria: cat }), i * ESCALONAR_MS));
        });
      }
    };
    pedir();
    const t = setInterval(pedir, INTERVALO_MS);
    return () => { clearInterval(t); timers.forEach(clearTimeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotAtual, conectado, vista, tipo, categoria, oferta, histAberto, moedaPoke, chaveCats, chaveFiltros]);

  // outro item (ou voltou para a lista): o histórico recomeça fechado, em todas as moedas e na página 1
  const itemAnterior = useRef(oferta?.itemId);
  useEffect(() => {
    if (itemAnterior.current === oferta?.itemId) return;   // acabou de abrir o painel no mesmo item: mantém o histórico como estava
    itemAnterior.current = oferta?.itemId;
    setHistAberto(false); setHistMoeda(''); setHistPagina(0);
  }, [oferta?.itemId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Histórico de vendas do item: pede ao abrir e ao trocar de página/moeda, e relê a página aberta a cada 15 s, só enquanto esta aba estiver aberta.
  useEffect(() => {
    if (vista !== 'mercado' || !oferta || !histAberto || !slotAtual || !conectado) return undefined;
    const pedir = () => pedirMercado(slotAtual, { t: 'market.historicoGlobal', tipo: 'item', itemId: oferta.itemId, pagina: histPagina, moeda: histMoeda || undefined });
    setHistDesde(Date.now());
    pedir();
    const t = setInterval(pedir, HIST_INTERVALO_MS);
    return () => clearInterval(t);
  }, [slotAtual, conectado, vista, oferta?.itemId, histAberto, histMoeda, histPagina]);  // eslint-disable-line react-hooks/exhaustive-deps

  const itens = useMemo(() => {
    const q = norm(busca);
    return merc.catalogo
      .filter((i) => !categoria || i.categoria === categoria)
      .map((i) => ({ ...i, lin: vivo(merc.resumo[i.id], agora) }))
      .filter((i) => (!ocultar || i.lin) && (!q || norm(i.nome).includes(q)))
      .filter((i) => {   // limite de preço: o item vale se o menor preço de ALGUMA moeda com limite cabe nele
        const g = lerPreco(precoMax.gold); const o = lerPreco(precoMax.orb);
        if (!(g > 0) && !(o > 0)) return true;
        return !!i.lin && ((g > 0 && dentroDoLimite(i.lin.minGold, g)) || (o > 0 && dentroDoLimite(i.lin.minOrb, o)));
      });
  }, [merc.catalogo, merc.resumo, categoria, busca, ocultar, agora, precoMax]);

  const especiesJuntas = useMemo(() => juntarPaginas(merc.especies, desde, agora, 'speciesId'), [merc.especies, desde, agora]);
  const especies = useMemo(() => {
    if (!especiesJuntas) return null;
    const q = norm(busca);
    const max = lerPreco(precoMax[moedaPoke]);
    return especiesJuntas.itens
      .filter((x) => !q || norm(x.nome).includes(q))
      .filter((x) => dentroDoLimite(moedaPoke === 'orb' ? x.minOrb : x.minGold, max));
  }, [especiesJuntas, busca, precoMax, moedaPoke]);

  // Sem resposta útil 5 s depois de pedir = o jogo não achou nada nesse filtro (ele nem sempre manda a lista vazia): avisa em vez de ficar "Carregando"
  const semResposta = agora - desde > 5000;
  const mostraAnuncios = tipo === 'pokemon' && (!!especie || !agregar);
  const anunciosJuntos = useMemo(() => juntarPaginas(merc.pokemons, desde, agora, 'id'), [merc.pokemons, desde, agora]);
  const limiteMax = lerPreco(precoMax[moedaPoke]);
  const anuncios = useMemo(() => {
    const d = anunciosJuntos;
    if (!d) return null;
    const q = norm(busca);
    const lista = d.itens.filter((l) => {
      const c = l.campos || {};
      const nm = buscar(c, ['nome', 'pokemonNome']);
      if (especie) {                      // só a espécie aberta (também descarta respostas de outro pedido, como as do sniper)
        const sid = buscar(c, ['speciesId']);
        if (sid != null ? Number(sid) !== Number(especie.speciesId) : norm(nm) !== norm(especie.nome)) return false;
      } else if (q && !norm(nm).includes(q)) return false;
      // filtros conferidos aqui também (o servidor pode ignorá-los na lista de anúncios)
      if (filtros.soShiny && !ehShiny(c, nm)) return false;
      if (filtros.soP5 && !(Number(buscar(c, ['potencia'])) >= 5)) return false;
      if (filtros.soMega && !ehMega(nm)) return false;
      if (limiteMax > 0 && !(Number(l.preco) > 0 && Number(l.preco) <= limiteMax)) return false;
      const nv = buscar(c, ['level', 'nivel']);   // reserva caso o servidor ignore o filtro de nível
      if (nv != null) {
        if (nivelAplicado.min !== '' && Number(nv) < Number(nivelAplicado.min)) return false;
        if (nivelAplicado.max !== '' && Number(nv) > Number(nivelAplicado.max)) return false;
      }
      return true;
    });
    // O servidor já ordena; reordenar o preço aqui é só uma garantia (e só quando não há critérios, que têm prioridade).
    if (criterios.length) return lista;
    if (ordem === 'caros') return [...lista].sort((a, b) => (Number(b.preco) || 0) - (Number(a.preco) || 0));
    if (ordem === 'baratos') return [...lista].sort((a, b) => (Number(a.preco) || 0) - (Number(b.preco) || 0));
    return lista;
  }, [anunciosJuntos, busca, especie, nivelAplicado, ordem, criterios, filtros, limiteMax]);

  // quantas páginas a lista atual tem e quantas já chegaram
  const juntas = mostraAnuncios ? anunciosJuntos : especiesJuntas;
  const [mostrando, setMostrando] = useState(BLOCO_ANUNCIOS);   // anúncios visíveis (cresce com "Mostrar mais")
  useEffect(() => { setMostrando(BLOCO_ANUNCIOS); }, [chaveFiltros, limiteMax]);

  const ultimaAtualizacao = oferta ? merc.ofertas?.em : tipo === 'pokemon' ? (mostraAnuncios ? merc.pokemons?.em : merc.especies?.em)
    : Math.max(0, ...itens.map((i) => i.lin?.em || 0)) || null;

  const escolherTipo = (t) => { setTipo(t); setOferta(null); setEspecie(null); setCategoria(''); };
  const limparFiltros = () => {
    setCategoria(''); setBusca(''); setOcultar(true); setOferta(null); setEspecie(null);
    setFiltros(FILTROS_PADRAO); setElementos([]); setNivel({ min: '', max: '' }); setOrdem('recentes'); setCriterios([]); setAgregar(true); setPrecoMax(SEM_LIMITE);
  };
  const alternar = (k) => setFiltros((f) => ({ ...f, [k]: !f[k] }));
  const alternarTipo = (t) => setElementos((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]));

  return (
    <>
      {centro && <div className="sniper__fundo" onClick={onClose} aria-hidden="true" />}
      <div className={`sniper merc ${centro ? 'sniper--centro' : ''}`} role="dialog" aria-label="RMT: mercado da comunidade">
        <div className="sniper__bar">
          <span className="sniper__titulo">RMT · Mercado da comunidade</span>
          <div className="sniper__bar-acoes">
            <button className="sniper__btn" onClick={() => setCentro((c) => !c)} title={centro ? 'Voltar para o canto' : 'Abrir grande no meio da tela'}>
              {centro ? 'Reduzir' : 'Centralizar'}
            </button>
            <button className="sniper__fechar" onClick={onClose} aria-label="Fechar">✕</button>
          </div>
        </div>

        {accounts.length === 0 && <p className="sniper__vazio">Nenhuma conta aberta. Abra uma conta para ver o mercado.</p>}

        {accounts.length > 0 && (
          <>
            <div className="merc__topo">
              {conectadoVista
                ? <div className="sniper__status"><span className="sniper__dot" aria-hidden="true" /><span>{vista === 'meus' ? 'Meus anúncios' : 'Lendo'} da {contaVista?.name} · atualiza a cada {vista === 'meus' ? MEUS_SEG : INTERVALO_MS / 1000} s · {textoIdade(ultimaAtualizacao, agora)}{tipo === 'pokemon' && juntas && juntas.carregadas < juntas.nPag ? ` · carregando páginas ${juntas.carregadas}/${juntas.nPag}` : ''}</span></div>
                : <div className="sniper__status">Esta conta ainda não está conectada ao jogo. Faça login nela para {ehMeus ? 'ver os anúncios' : 'ler o mercado'}.</div>}
              <div className="merc__conta" title={ehMeus ? 'Conta cujos anúncios e vendas aparecem em Meus anúncios (independente da conta que lê o mercado).' : 'Conta que lê o mercado para este painel. Comprar continua podendo ser feito por qualquer conta.'}>
                <div className="merc__seg" role="group" aria-label={ehMeus ? 'Conta dos meus anúncios' : 'Conta que lê o mercado'}>
                  {accounts.map((a) => (
                    <button key={a.slot} type="button" className={`merc__seg-btn merc__conta-btn ${a.slot === slotVista ? 'is-on' : ''}`} aria-pressed={a.slot === slotVista} title={a.name} onClick={() => (ehMeus ? setSlotMeus(a.slot) : setSlotLeitura(a.slot))}>{a.name}</button>
                  ))}
                </div>
              </div>
              <div className="merc__sniper">
                <span className={`merc__sniper-estado ${cfgVista.enabled ? 'is-on' : ''}`}><i aria-hidden="true" />Sniper {cfgVista.enabled ? 'ligado' : 'desligado'}</span>
                {cfgVista.enabled
                  ? <button type="button" className="sniper__btn sniper__btn--perigo" onClick={() => salvarConfig(slotVista, { ...cfgVista, enabled: false })} title="Desliga o sniper só nesta conta. O sniper ligado manda muitas mensagens ao jogo e pode causar o aviso &quot;Devagar aí&quot;.">Desligar</button>
                  : <button type="button" className="sniper__btn sniper__btn--primario" onClick={() => salvarConfig(slotVista, { ...cfgVista, enabled: true, ...(DEV ? {} : { dryRun: false }) })} title="Liga de novo a compra automática desta conta, com as regras que ela já tem no painel Sniper.">Ligar</button>}
              </div>
              {vista === 'mercado' && <input className="sniper__input merc__busca" placeholder="buscar anúncio…" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar" />}
              <div className="merc__sniper merc__acoes-anuncio" role="group" aria-label="Meus anúncios">
                <button type="button" className="sniper__btn merc__anunciar" onClick={() => setAnunciarAberto(true)} title="Anunciar um item ou configurar a venda automática">+ Anunciar</button>
                <button type="button" className={`sniper__btn merc__meus-btn ${vista === 'meus' ? 'is-on' : ''}`} aria-pressed={vista === 'meus'} onClick={() => setVista((v) => (v === 'meus' ? 'mercado' : 'meus'))} title="Anúncios que a conta lida está vendendo">Meus anúncios</button>
              </div>
            </div>

            {vista === 'meus' && (
              <div className="merc__corpo merc__corpo--meus">
                <section className="merc__conteudo">
                  <MeusAnuncios slot={contaMeus?.slot} conectado={conectadoMeus} contaNome={contaMeus?.name} agora={agora} />
                  <VendasHistorico slot={contaMeus?.slot} conectado={conectadoMeus} contaNome={contaMeus?.name} agora={agora} />
                </section>
              </div>
            )}

            {vista === 'mercado' && <div className="merc__corpo">
              <aside className="merc__lado">
                <div className="merc__grupo">
                  <div className="merc__sec">Tipo</div>
                  <button type="button" className={`merc__filtro ${tipo === 'pokemon' ? 'is-on' : ''}`} onClick={() => escolherTipo('pokemon')}>Pokemon</button>
                  <button type="button" className={`merc__filtro ${tipo === 'itens' ? 'is-on' : ''}`} onClick={() => escolherTipo('itens')}>Itens</button>
                </div>

                {tipo === 'itens' && (
                  <>
                    <div className="merc__grupo">
                    <div className="merc__sec">Categoria</div>
                    <button type="button" className={`merc__filtro ${categoria === '' ? 'is-on' : ''}`} onClick={() => { setCategoria(''); setOferta(null); }}>Todas</button>
                    {categorias.map((c) => (
                      <button key={c} type="button" className={`merc__filtro ${categoria === c ? 'is-on' : ''}`} onClick={() => { setCategoria(c); setOferta(null); }}>{rotuloCategoria(c)}</button>
                    ))}
                    <button type="button" className={`merc__filtro merc__filtro--opc ${ocultar ? 'is-on' : ''}`} aria-pressed={ocultar} onClick={() => setOcultar((o) => !o)}>Ocultar sem estoque</button>
                    </div>
                    <PrecoMax moedas={['gold', 'orb']} valor={precoMax} onChange={setPrecoMax} />
                  </>
                )}

                {tipo === 'pokemon' && (
                  <>
                    <div className="merc__grupo">
                    <div className="merc__sec">Moeda</div>
                    <div className="merc__duo">
                      <button type="button" className={`merc__filtro ${moedaPoke === 'gold' ? 'is-on' : ''}`} onClick={() => setMoedaPoke('gold')}>Ouro</button>
                      <button type="button" className={`merc__filtro ${moedaPoke === 'orb' ? 'is-on' : ''}`} onClick={() => setMoedaPoke('orb')}>Gemas</button>
                    </div>
                    </div>
                    <PrecoMax moedas={[moedaPoke]} valor={precoMax} onChange={setPrecoMax} />

                    <div className="merc__grupo">
                    <div className="merc__sec">Raridade</div>
                    {RARIDADE.map(([k, rot]) => (
                      <button key={k} type="button" className={`merc__filtro merc__filtro--opc ${filtros[k] ? 'is-on' : ''}`} aria-pressed={filtros[k]} onClick={() => alternar(k)}>{rot}</button>
                    ))}
                    </div>

                    <div className="merc__grupo">
                    <div className="merc__sec">Espécie</div>
                    <button type="button" className={`merc__filtro merc__filtro--opc ${agregar ? 'is-on' : ''}`} aria-pressed={agregar} onClick={() => { setAgregar((v) => !v); setEspecie(null); }}>Agregar espécies</button>
                    <button type="button" className={`merc__filtro merc__filtro--opc ${filtros.semOutland ? 'is-on' : ''}`} aria-pressed={filtros.semOutland} onClick={() => alternar('semOutland')}>Omitir Pokémon de Outland</button>
                    </div>

                    <div className="merc__grupo">
                    <div className="merc__sec">Tipo do Pokémon</div>
                    <div className="merc__tipos-grade">
                      {TIPOS_POKEMON.map((t) => (
                        <button key={t} type="button" className={`merc__tipo merc__tipo--${t.toLowerCase()} merc__tipo--btn ${elementos.includes(t) ? 'is-on' : ''}`} aria-pressed={elementos.includes(t)} onClick={() => alternarTipo(t)}>{t}</button>
                      ))}
                    </div>
                    </div>

                    <div className="merc__grupo">
                    <div className="merc__sec">Nível</div>
                    <div className="merc__faixa">
                      <input className="sniper__input" inputMode="numeric" placeholder="mín" value={nivel.min} onChange={(e) => setNivel((n) => ({ ...n, min: e.target.value.replace(/\D/g, '') }))} aria-label="Nível mínimo" />
                      <span>–</span>
                      <input className="sniper__input" inputMode="numeric" placeholder="máx" value={nivel.max} onChange={(e) => setNivel((n) => ({ ...n, max: e.target.value.replace(/\D/g, '') }))} aria-label="Nível máximo" />
                    </div>
                    </div>
                  </>
                )}

                <button type="button" className="sniper__btn merc__limpar" onClick={limparFiltros}>Limpar filtros</button>
              </aside>

              <section className="merc__conteudo">
                {oferta && (
                  <Ofertas
                    oferta={oferta}
                    dados={merc.ofertas}
                    desde={desde}
                    agora={agora}
                    hist={{ aberto: histAberto, moeda: histMoeda, pagina: histPagina, desde: histDesde, dados: merc.historico }}
                    contas={accounts}
                    onHistorico={() => setHistAberto((v) => !v)}
                    onHistMoeda={(m) => { setHistMoeda(m); setHistPagina(0); }}
                    onHistPagina={setHistPagina}
                    onTrocarMoeda={(m) => { setHistAberto(false); setOferta((o) => ({ ...o, moeda: m })); }}
                    onVoltar={() => setOferta(null)}
                    onEscolher={setMenu}
                  />
                )}

                {!oferta && tipo === 'itens' && (
                  <>
                    {merc.catalogo.length === 0 && <p className="sniper__vazio">Aguardando o jogo enviar o catálogo do mercado (ele chega ao logar). Se você já estava logado, recarregue esta conta.</p>}
                    {merc.catalogo.length > 0 && itens.length === 0 && <p className="sniper__vazio">{conectado ? 'Nenhum item com estoque nesse filtro.' : 'Sem conexão com o jogo.'}</p>}
                    <div className="merc__grade">
                      {itens.map((i) => (
                        <CardItem key={i.id} item={i} onOfertas={(it) => setOferta({ itemId: it.id, nome: it.nome, icone: it.icone, moeda: it.lin?.minGold ? 'gold' : 'orb' })} />
                      ))}
                    </div>
                  </>
                )}

                {!oferta && tipo === 'pokemon' && (
                  <>
                    <div className="merc__barra">
                      {especie
                        ? <button type="button" className="sniper__btn" onClick={() => setEspecie(null)}>← Voltar</button>
                        : <span className="merc__contagem">{mostraAnuncios
            ? (anuncios ? `${anuncios.length.toLocaleString('pt-BR')} anúncio(s)${anunciosJuntos?.total > anuncios.length ? ` de ${anunciosJuntos.total.toLocaleString('pt-BR')}` : ''}${anunciosJuntos && anunciosJuntos.itens.length > anuncios.length ? ` · ${anunciosJuntos.itens.length - anuncios.length} ocultos pelos filtros` : ''}` : '')
            : (especies ? `${especies.length.toLocaleString('pt-BR')} espécie(s)${especiesJuntas?.total > especies.length && !busca ? ` de ${especiesJuntas.total.toLocaleString('pt-BR')}` : ''}` : '')}</span>}
                      {especie && <b className="merc__barra-nome">{especie.nome}</b>}
                      <div className="merc__ordenacao">
                        <FiltrarPor valor={criterios} onChange={setCriterios} />
                        <label className="merc__ordem">
                          Ordenar por
                          <select className="sniper__input" value={ordem} onChange={(e) => setOrdem(e.target.value)}>
                            {ORDENS.map((o) => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
                          </select>
                        </label>
                      </div>
                    </div>

                    {mostraAnuncios ? (
                      <>
                        {anuncios === null && <p className="sniper__vazio">{!conectado ? 'Sem conexão com o jogo.' : semResposta ? 'Nenhum Pokémon encontrado com esses filtros.' : 'Carregando anúncios…'}</p>}
                        {anuncios && anuncios.length === 0 && <p className="sniper__vazio">Nenhum Pokémon encontrado com esses filtros.</p>}
                        <div className="merc__lista">
                          {(anuncios || []).slice(0, mostrando).map((l) => <LinhaPokemon key={l.id} l={l} moeda={moedaPoke} agora={agora} onEscolher={setMenu} />)}
                        </div>
                        {anuncios && anuncios.length > mostrando && (
                          <button type="button" className="sniper__btn" onClick={() => setMostrando((n) => n + BLOCO_ANUNCIOS)}>
                            Mostrar mais ({(anuncios.length - mostrando).toLocaleString('pt-BR')} restantes)
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        {especies === null && <p className="sniper__vazio">{!conectado ? 'Sem conexão com o jogo.' : semResposta ? 'Nenhum Pokémon encontrado com esses filtros.' : 'Carregando Pokémon à venda…'}</p>}
                        {especies && especies.length === 0 && <p className="sniper__vazio">Nenhum Pokémon encontrado com esses filtros.</p>}
                        <div className="merc__grade">
                          {(especies || []).map((e) => <CardEspecie key={e.speciesId} e={e} moeda={moedaPoke} onAbrir={(x) => setEspecie({ speciesId: x.speciesId, nome: x.nome })} />)}
                        </div>
                      </>
                    )}
                  </>
                )}
              </section>
            </div>}
          </>
        )}
      </div>
      {anunciarAberto && <AnunciarPanel contas={accounts} slotInicial={slotVista} agora={agora} onFechar={() => setAnunciarAberto(false)} />}
      {menu && <MenuAnuncio alvo={menu} contas={accounts} agora={agora} onFechar={() => setMenu(null)} />}
    </>
  );
}

import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { listarDoSocket, useInventario } from '../../restock/inventarioStore';
import { ITENS_MERCADO } from '../../sniper/itensMercado';
import { abrirTelaAnunciar, anunciarItem, anunciarPokemon, pedirMercado, querMeusPokemons, useMercado } from '../mercadoStore';
import { adicionarRegraVenda, atualizarRegraVenda, limparStatusVenda, removerRegraVenda, useStatusVendaAuto, useVendaAuto } from '../vendaAutoStore';
import { analisarPrecos, BANDAS_NOTA, buscar, corPotencia, faixaNota, fmtDecimal, fmtOuro, fmtPreco, norm, taxaDoAnuncio, textoIdade, textoLiberacao } from '../mercadoUtils';
import ConfirmarAnuncio from '../ConfirmarAnuncio';
import './AnunciarPanel.css';

const Ouro = () => <span className="merc__moeda merc__moeda--ouro" aria-label="ouro" />;
const Gema = () => <span className="merc__moeda merc__moeda--gema" aria-label="gemas" />;

// 50000000, 50.000.000, 50m, 1,5m, 800k, 4b
function lerPreco(txt) {
  const t = String(txt || '').toLowerCase().replace(/\s/g, '');
  const mult = { k: 1e3, m: 1e6, b: 1e9 };
  const dec = t.match(/^(\d+)[.,](\d{1,2})([kmb])$/);
  if (dec) return Math.round(Number(`${dec[1]}.${dec[2]}`) * mult[dec[3]]);
  const m = t.replace(/[.,]/g, '').match(/^(\d+)([kmb])?$/);
  return m ? Number(m[1]) * (mult[m[2]] || 1) : 0;
}
const limparPreco = (v) => v.replace(/[^\d.,kmbKMB\s]/g, '');

// Seta para cima / para baixo no campo de preço: sobe ou desce 1 por vez (nunca abaixo de 1). Entende "50m", "800k" etc. e passa a mostrar o número inteiro.
const teclaPreco = (valor, definir) => (e) => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  e.preventDefault();
  const atual = lerPreco(valor);
  definir(String(Math.max(1, atual + (e.key === 'ArrowUp' ? 1 : -1))));
};

// Itens da conta que podem ir ao mercado (têm id no catálogo do mercado) e que ela possui
function useItensVendaveis(slot, catalogo) {
  const inv = useInventario(slot);
  return useMemo(() => {
    const lista = listarDoSocket(slot);
    if (!lista) return null;
    const validos = new Set((catalogo?.length ? catalogo.map((c) => Number(c.id)) : ITENS_MERCADO.map((i) => i.id)));
    return lista
      .filter((i) => i.id.startsWith('i') && validos.has(Number(i.id.slice(1))))
      .map((i) => ({ itemId: Number(i.id.slice(1)), nome: i.nome, qtd: i.qtd, icone: i.icone }))
      .sort((a, b) => a.nome.localeCompare(b.nome));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, inv, catalogo]);
}

function SeletorConta({ contas, slot, onChange }) {
  return (
    <div className="merc__seg" role="group" aria-label="Conta">
      {contas.map((a) => (
        <button key={a.slot} type="button" className={`merc__seg-btn ${a.slot === slot ? 'is-on' : ''}`} aria-pressed={a.slot === slot} onClick={() => onChange(a.slot)}>{a.name}</button>
      ))}
    </div>
  );
}

function SeletorMoeda({ valor, onChange }) {
  return (
    <div className="merc__seg" role="radiogroup" aria-label="Moeda">
      {[['gold', 'Ouro'], ['orb', 'Gemas']].map(([id, rot]) => (
        <button key={id} type="button" role="radio" aria-checked={valor === id} className={`merc__seg-btn ${valor === id ? 'is-on' : ''}`} onClick={() => onChange(id)}>{rot}</button>
      ))}
    </div>
  );
}

// Linha da lista (memorizada: o relógio de 1 s do painel não redesenha as linhas)
const LinhaItem = memo(function LinhaItem({ i, on, onEscolher }) {
  return (
    <button type="button" role="option" aria-selected={on} className={`anun__item ${on ? 'is-on' : ''}`} onClick={() => onEscolher(i)}>
      <span className="anun__item-nome">{i.nome}</span>
      <b className="anun__item-qtd">{Number(i.qtd).toLocaleString('pt-BR')}</b>
    </button>
  );
});

// Lista de itens com filtro por nome
function EscolherItem({ itens, escolhido, onEscolher }) {
  const [filtro, setFiltro] = useState('');
  const q = norm(filtro);
  const lista = (itens || []).filter((i) => !q || norm(i.nome).includes(q));
  return (
    <div className="anun__itens">
      <input className="sniper__input anun__busca" placeholder="filtrar item…" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar item" />
      {itens && itens.length > 0 && <span className="anun__contagem">{lista.length.toLocaleString('pt-BR')} de {itens.length.toLocaleString('pt-BR')} item(ns)</span>}
      <div className="anun__lista" role="listbox" aria-label="Itens da conta">
        {itens === null && <p className="sniper__vazio">O jogo ainda não mandou o inventário desta conta.</p>}
        {itens && lista.length === 0 && <p className="sniper__vazio">{itens.length ? 'Nenhum item com esse nome.' : 'Nenhum item negociável no inventário.'}</p>}
        {lista.map((i) => <LinhaItem key={i.itemId} i={i} on={escolhido?.itemId === i.itemId} onEscolher={onEscolher} />)}
      </div>
    </div>
  );
}

const MOEDAS_OK = { gold: ['gold', 'coins', 'coin'], orb: ['orb', 'orbs', 'gemas', 'gema', 'gems'] };
const mesmaMoeda = (m, moeda) => !m || MOEDAS_OK[moeda].includes(String(m).toLowerCase());

// Preços do item no mercado, lidos ao vivo (o mesmo pedido da tela de ofertas do RMT) enquanto o item está escolhido:
// o mais barato e o recomendado, cada um com o botão "usar" ao lado.
function PrecosMercado({ slot, merc, itemId, moeda, agora, onUsar }) {
  const [desde, setDesde] = useState(0);
  useEffect(() => {
    if (!slot || !itemId) return undefined;
    setDesde(Date.now());
    const pedir = () => pedirMercado(slot, { t: 'market.item', itemId, moeda });
    pedir();
    const t = setInterval(pedir, 3000);
    return () => clearInterval(t);
  }, [slot, itemId, moeda]);

  const o = merc.ofertas;
  const resposta = o && Number(o.itemId) === Number(itemId) && o.em >= desde && mesmaMoeda(o.moeda, moeda) ? o : null;
  const analise = useMemo(
    () => (resposta ? analisarPrecos(resposta.linhas.filter((l) => mesmaMoeda(l.moeda, moeda)), agora) : null),
    [resposta, moeda, agora],
  );
  const Mo = () => (moeda === 'orb' ? <Gema /> : <Ouro />);

  if (!resposta) {
    return <small className="merc__dica">{agora - desde > 6000 ? 'O jogo não respondeu com os preços deste item.' : 'Lendo os preços do mercado…'}</small>;
  }
  if (!analise) return <small className="merc__dica">Ninguém está vendendo este item em {moeda === 'orb' ? 'gemas' : 'ouro'} agora.</small>;

  const espera = analise.proximaLiberacao ? textoLiberacao(analise.proximaLiberacao, agora) : '';
  const estado = analise.liberadosNoMenor > 0
    ? `${analise.liberadosNoMenor} liberado(s) agora`
    : `todos em espera${espera ? ` (${espera.replace('libera em ', 'o primeiro em ')})` : ''}`;
  const motivo = analise.pisoLiberado != null
    ? `O mais barato já liberado para compra é ${fmtPreco(analise.pisoLiberado, moeda)}: ficar 1 abaixo passa na frente.`
    : 'Nenhum anúncio está liberado ainda: acompanha o mais barato.';

  return (
    <div className="anun__precos">
      <div className="anun__preco">
        <span className="anun__preco-rot">Mais barato</span>
        <b className="anun__preco-val"><Mo />{fmtPreco(analise.menor, moeda)}</b>
        <small className="anun__preco-det">{analise.anuncios} anúncio(s) · {estado}</small>
        <button type="button" className="sniper__btn anun__usar" onClick={() => onUsar(analise.menor)}>usar</button>
      </div>
      <div className="anun__preco anun__preco--rec">
        <span className="anun__preco-rot">Recomendado</span>
        <b className="anun__preco-val"><Mo />{fmtPreco(analise.recomendado, moeda)}</b>
        <small className="anun__preco-det">{motivo}</small>
        <button type="button" className="sniper__btn sniper__btn--primario anun__usar" onClick={() => onUsar(analise.recomendado)}>usar</button>
      </div>
      <small className="merc__dica">atualizado {textoIdade(resposta.em, agora)}</small>
    </div>
  );
}

function AbaAnunciarItem({ contas, slot, setSlot, agora }) {
  const merc = useMercado(slot);
  const itens = useItensVendaveis(slot, merc.catalogo);
  const [item, setItem] = useState(null);
  const [qtd, setQtd] = useState('1');
  const [moeda, setMoeda] = useState('gold');
  const [preco, setPreco] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState(null);
  const [confirmando, setConfirmando] = useState(false);   // popup de confirmação antes de anunciar

  // o item escolhido acompanha o estoque (vendeu: a quantidade cai) e some se a conta trocar
  const atual = item ? (itens || []).find((i) => i.itemId === item.itemId) || null : null;
  useEffect(() => { setItem(null); setMsg(null); setConfirmando(false); }, [slot]);

  const escolherItem = useCallback((i) => { setItem(i); setQtd('1'); setMsg(null); }, []);

  const max = atual?.qtd || 0;
  const qtdOk = Math.min(max, Math.max(1, Math.floor(Number(qtd)) || 1));
  const unit = lerPreco(preco);
  const total = unit * qtdOk;
  const pronto = !!atual && max > 0 && unit > 0;

  const gema = moeda === 'orb';
  const taxa = taxaDoAnuncio({ campos: { itemId: atual?.itemId } }, total, gema);
  const nomeConta = contas.find((c) => c.slot === slot)?.name ?? `Conta ${slot}`;
  const Mo = () => (gema ? <Gema /> : <Ouro />);

  const anunciar = () => {
    setConfirmando(false);
    setOcupado(true);
    setMsg({ tipo: 'espera', texto: 'Anunciando…' });
    anunciarItem(slot, { itemId: atual.itemId, nome: atual.nome, qtd: qtdOk, preco: unit, moeda })
      .then(() => setMsg({ tipo: 'ok', texto: `Anunciado: ${qtdOk.toLocaleString('pt-BR')}× ${atual.nome}.` }))
      .catch((err) => setMsg({ tipo: 'erro', texto: err.message }))
      .finally(() => setOcupado(false));
  };

  return (
    <div className="anun__aba">
      <div className="anun__linha"><span className="merc__conta-rotulo">Conta</span><SeletorConta contas={contas} slot={slot} onChange={setSlot} /></div>
      <div className="anun__cols">
        <EscolherItem itens={itens} escolhido={atual} onEscolher={escolherItem} />
        <div className="anun__form">
          {!atual && <p className="anun__placeholder">Escolha um item da lista para anunciar.</p>}
          {atual && (
            <>
              <div className="anun__form-topo"><b className="anun__form-nome">{atual.nome}</b><span className="anun__form-estoque">{max.toLocaleString('pt-BR')} em estoque</span></div>
              <label className="merc__menu-campo">
                Quantidade (você tem {max.toLocaleString('pt-BR')})
                <span className="anun__duo">
                  <input className="sniper__input" type="number" min={1} max={max} value={qtd} onChange={(e) => setQtd(e.target.value)} />
                  <button type="button" className="sniper__btn" onClick={() => setQtd(String(max))}>Tudo</button>
                </span>
              </label>
              <div className="anun__linha"><span className="merc__conta-rotulo">Moeda</span><SeletorMoeda valor={moeda} onChange={setMoeda} /></div>
              <label className="merc__menu-campo">
                Preço por unidade
                <input className="sniper__input" placeholder="ex.: 50m, 800k, 1,5m" value={preco} onChange={(e) => setPreco(limparPreco(e.target.value))} onKeyDown={teclaPreco(preco, setPreco)} />
              </label>
              <PrecosMercado slot={slot} merc={merc} itemId={atual.itemId} moeda={moeda} agora={agora} onUsar={(v) => setPreco(String(v))} />
              {unit > 0 && <div className="anun__total"><span>Total do anúncio</span><b>{moeda === 'orb' ? <Gema /> : <Ouro />}{moeda === 'orb' ? fmtPreco(total, 'orb') : fmtOuro(total)}</b>{moeda !== 'orb' && total >= 1000 && <small> ({total.toLocaleString('pt-BR')})</small>}</div>}
              <button type="button" className="sniper__btn sniper__btn--primario anun__enviar" disabled={!pronto || ocupado} onClick={() => { setMsg(null); setConfirmando(true); }}>{ocupado ? 'Anunciando…' : 'Anunciar'}</button>
            </>
          )}
          {msg && <p className={`merc__menu-msg merc__menu-msg--${msg.tipo}`}>{msg.texto}</p>}
        </div>
      </div>
      {confirmando && atual && (
        <ConfirmarAnuncio
          titulo="Confirmar anúncio?"
          resumo={<>Anunciar <b>{qtdOk.toLocaleString('pt-BR')}× {atual.nome}</b> na <b>{nomeConta}</b>.</>}
          linhas={[
            { rotulo: 'Quantidade', valor: qtdOk.toLocaleString('pt-BR') },
            { rotulo: qtdOk > 1 ? 'Preço por unidade' : 'Preço', valor: <><Mo />{fmtPreco(unit, moeda)}</> },
            { rotulo: 'Total do anúncio', valor: <><Mo />{fmtPreco(total, moeda)}</> },
            { rotulo: `Taxa (${(taxa.pct * 100).toLocaleString('pt-BR')}%)`, valor: <><Mo />{fmtPreco(taxa.taxa, moeda)}</> },
            { rotulo: 'Você recebe', valor: <><Mo />{fmtPreco(total - taxa.taxa, moeda)}</>, destaque: true },
          ]}
          confirmar="Anunciar"
          onConfirmar={anunciar}
          onCancelar={() => setConfirmando(false)}
        />
      )}
    </div>
  );
}

const NOTA_MIN_PADRAO = '3.5';
const FILTROS_LISTAR = { soShiny: false, soP5: false, soMega: false, soLendario: false, soTmElemental: false, soTmAoe: false, semOutland: false };

// Preços da MESMA espécie no mercado (qualquer nota): o mais barato e o recomendado, com "usar". Lê a primeira página, do menor preço.
function PrecosPokemon({ slot, merc, poke, moeda, agora, onUsar }) {
  const [desde, setDesde] = useState(0);
  useEffect(() => {
    if (!slot || !poke) return undefined;
    setDesde(Date.now());
    const pedir = () => pedirMercado(slot, {
      ...FILTROS_LISTAR, elementos: [], tiposUnidos: true, nivelMin: '', nivelMax: '',
      t: 'market.listar', tipo: 'pokemon', ordem: 'baratos', criterios: [], moeda, elemento: '', busca: poke.nome, speciesId: poke.speciesId, pagina: 0,
    });
    pedir();
    const t = setInterval(pedir, 3000);
    return () => clearInterval(t);
  }, [slot, poke?.speciesId, poke?.nome, moeda]);   // eslint-disable-line react-hooks/exhaustive-deps

  const pg = merc.pokemons?.paginas?.[0];
  const resposta = pg && pg.em >= desde ? pg : null;
  const doEspecie = useMemo(() => (resposta
    ? resposta.itens.filter((l) => mesmaMoeda(l.moeda || moeda, moeda) && Number(buscar(l.campos || {}, ['speciesId'])) === Number(poke.speciesId))
    : null), [resposta, moeda, poke.speciesId]);
  const analise = useMemo(() => (doEspecie ? analisarPrecos(doEspecie, agora) : null), [doEspecie, agora]);
  const Mo = () => (moeda === 'orb' ? <Gema /> : <Ouro />);

  if (!doEspecie) return <small className="merc__dica">{agora - desde > 6000 ? 'O jogo não respondeu com os preços desta espécie.' : 'Lendo os preços da espécie…'}</small>;
  if (!analise) return <small className="merc__dica">Ninguém vende {poke.nome} em {moeda === 'orb' ? 'gemas' : 'ouro'} agora.</small>;

  const barato = doEspecie.find((l) => Number(l.preco) === analise.menor);
  const c = barato?.campos || {};
  const detalhe = [buscar(c, ['level', 'nivel']) != null ? `Nv ${buscar(c, ['level', 'nivel'])}` : '', buscar(c, ['nota']) != null ? `nota ${fmtDecimal(buscar(c, ['nota']))}` : ''].filter(Boolean).join(' · ');
  const motivo = analise.pisoLiberado != null
    ? `O mais barato já liberado é ${fmtPreco(analise.pisoLiberado, moeda)}: 1 abaixo passa na frente. Compara só a espécie, sem olhar a nota.`
    : 'Nenhum anúncio liberado ainda: acompanha o mais barato (só a espécie, sem olhar a nota).';
  return (
    <div className="anun__precos">
      <div className="anun__preco">
        <span className="anun__preco-rot">Mais barato</span>
        <b className="anun__preco-val"><Mo />{fmtPreco(analise.menor, moeda)}</b>
        <small className="anun__preco-det">{detalhe || 'mesma espécie'}</small>
        <button type="button" className="sniper__btn anun__usar" onClick={() => onUsar(analise.menor)}>usar</button>
      </div>
      <div className="anun__preco anun__preco--rec">
        <span className="anun__preco-rot">Recomendado</span>
        <b className="anun__preco-val"><Mo />{fmtPreco(analise.recomendado, moeda)}</b>
        <small className="anun__preco-det">{motivo}</small>
        <button type="button" className="sniper__btn sniper__btn--primario anun__usar" onClick={() => onUsar(analise.recomendado)}>usar</button>
      </div>
      <small className="merc__dica">atualizado {textoIdade(resposta.em, agora)}</small>
    </div>
  );
}

function NotaMini({ nota }) {
  const n = Number(nota) || 0;
  return <span className="anun__nota" style={{ '--cor': BANDAS_NOTA[faixaNota(n)] }}>{fmtDecimal(n)}</span>;
}

// Linha da lista de Pokémon (memorizada: só redesenha quando o Pokémon muda ou é (des)selecionado)
const LinhaPoke = memo(function LinhaPoke({ x, on, onEscolher }) {
  return (
    <button type="button" role="option" aria-selected={on} className={`anun__item anun__poke ${on ? 'is-on' : ''}`} onClick={() => onEscolher(x.id)}>
      <span className="anun__item-nome">{x.shiny && <span className="merc__shiny">★</span>}{x.nome}{x.apelido ? <small> “{x.apelido}”</small> : null}</span>
      <span className="merc__chip">Nv {x.level.toLocaleString('pt-BR')}</span>
      <span className="merc__pot" style={{ '--cp': corPotencia(x.potencia) }}>P{x.potencia}</span>
      <NotaMini nota={x.nota} />
    </button>
  );
});

// Pokémon da conta (lidos dos pacotes do jogo) com nota mínima; o preço usa o mesmo "usar" dos itens e o envio é o market.criar do jogo.
function AbaAnunciarPokemon({ contas, slot, setSlot, agora }) {
  const merc = useMercado(slot);
  const lista = merc.meusPokemons?.lista ?? null;
  const [notaMin, setNotaMin] = useState(NOTA_MIN_PADRAO);
  const [filtro, setFiltro] = useState('');
  const [mostrando, setMostrando] = useState(150);
  const [escolhidoId, setEscolhidoId] = useState(null);
  const [moeda, setMoeda] = useState('gold');
  const [preco, setPreco] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState(null);
  const [abrindo, setAbrindo] = useState(false);
  useEffect(() => { setEscolhidoId(null); setMsg(null); setConfirmando(false); }, [slot]);
  // enquanto esta aba está aberta, o jogo manda a lista de Pokémon da conta (fechada, não manda nada)
  useEffect(() => {
    if (slot == null) return undefined;
    querMeusPokemons(slot, true);
    return () => querMeusPokemons(slot, false);
  }, [slot]);
  const escolherPoke = useCallback((id) => { setEscolhidoId(id); setMsg(null); }, []);
  useEffect(() => { setMostrando(150); }, [notaMin, filtro]);

  const minimo = Number(String(notaMin).replace(',', '.'));
  const visiveis = useMemo(() => {
    if (!lista) return null;
    const q = norm(filtro);
    return lista
      .filter((x) => !x.noTime)   // Pokémon do time não podem ser anunciados
      .filter((x) => x.nota != null && x.nota >= (Number.isFinite(minimo) ? minimo : 0))
      .filter((x) => !q || norm(x.nome).includes(q) || norm(x.apelido).includes(q))
      .sort((a, b) => b.nota - a.nota || a.nome.localeCompare(b.nome));
  }, [lista, minimo, filtro]);
  const poke = escolhidoId != null ? (lista || []).find((x) => x.id === escolhidoId && !x.noTime) || null : null;   // some da lista quando o jogo tira da box ou ele entra no time

  const gema = moeda === 'orb';
  const unit = lerPreco(preco);
  const taxa = taxaDoAnuncio({ campos: { speciesId: poke?.speciesId } }, unit, gema);
  const nomeConta = contas.find((c) => c.slot === slot)?.name ?? `Conta ${slot}`;
  const Mo = () => (gema ? <Gema /> : <Ouro />);
  const pronto = !!poke && unit > 0;

  const anunciar = () => {
    setConfirmando(false);
    setOcupado(true);
    setMsg({ tipo: 'espera', texto: 'Anunciando…' });
    anunciarPokemon(slot, { pokemonId: poke.id, nome: poke.nome, preco: unit, moeda })
      .then(() => { setMsg({ tipo: 'ok', texto: `Anunciado: ${poke.nome} Nv ${poke.level} por ${fmtPreco(unit, moeda)}.` }); setEscolhidoId(null); setPreco(''); })
      .catch((err) => setMsg({ tipo: 'erro', texto: err.message }))
      .finally(() => setOcupado(false));
  };
  const abrirNoJogo = () => {
    setAbrindo(true);
    abrirTelaAnunciar(slot, 'pokemon').catch(() => {}).finally(() => setAbrindo(false));
  };

  return (
    <div className="anun__aba">
      <div className="anun__linha"><span className="merc__conta-rotulo">Conta</span><SeletorConta contas={contas} slot={slot} onChange={setSlot} /></div>
      <div className="anun__linha">
        <span className="merc__conta-rotulo">Nota mínima</span>
        <input className="sniper__input anun__nota-min" inputMode="decimal" value={notaMin} onChange={(e) => setNotaMin(e.target.value.replace(/[^\d.,]/g, ''))} aria-label="Nota mínima" />
        {lista && <small className="merc__dica anun__resumo">{(visiveis || []).length.toLocaleString('pt-BR')} de {lista.filter((x) => !x.noTime).length.toLocaleString('pt-BR')} Pokémon · atualizado {textoIdade(merc.meusPokemons.em, agora)}</small>}
      </div>

      <div className="anun__cols">
        <div className="anun__itens">
          <input className="sniper__input anun__busca" placeholder="filtrar Pokémon…" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar Pokémon" />
          <div className="anun__lista" role="listbox" aria-label="Pokémon da conta">
            {lista === null && (
              <div className="anun__placeholder">
                Ainda não li os Pokémon desta conta. O jogo manda a lista quando você abre a Box (ou a tela de anunciar Pokémon) dele; abra uma vez e ela aparece aqui.
                <button type="button" className="sniper__btn anun__abrir-jogo" disabled={abrindo || slot == null} onClick={abrirNoJogo}>{abrindo ? 'Abrindo…' : 'Abrir anúncio de Pokémon no jogo'}</button>
              </div>
            )}
            {visiveis && visiveis.length === 0 && <p className="sniper__vazio">{lista.length ? `Nenhum Pokémon com nota ${notaMin || 0} ou mais.` : 'Nenhum Pokémon lido nesta conta.'}</p>}
            {(visiveis || []).slice(0, mostrando).map((x) => <LinhaPoke key={x.id} x={x} on={escolhidoId === x.id} onEscolher={escolherPoke} />)}
            {visiveis && visiveis.length > mostrando && (
              <button type="button" className="sniper__btn" onClick={() => setMostrando((n) => n + 150)}>Mostrar mais ({(visiveis.length - mostrando).toLocaleString('pt-BR')} restantes)</button>
            )}
          </div>
        </div>

        <div className="anun__form">
          {!poke && <p className="anun__placeholder">Escolha um Pokémon da lista para anunciar.</p>}
          {poke && (
            <>
              <div className="anun__form-topo"><b className="anun__form-nome">{poke.shiny && <span className="merc__shiny">★</span>}{poke.nome} · Nv {poke.level.toLocaleString('pt-BR')}</b><span className="anun__form-estoque">1 dia</span></div>
              <div className="anun__poke-det">
                <span><i>Nota</i><NotaMini nota={poke.nota} /></span>
                <span><i>IV total</i>{poke.ivTotal}</span>
                {poke.quality != null && <span><i>Quality</i>{fmtDecimal(poke.quality)}</span>}
                <span className="merc__pot" style={{ '--cp': corPotencia(poke.potencia) }}>P{poke.potencia}</span>
              </div>
              <div className="anun__linha"><span className="merc__conta-rotulo">Moeda</span><SeletorMoeda valor={moeda} onChange={setMoeda} /></div>
              <label className="merc__menu-campo">
                Preço
                <input className="sniper__input" placeholder="ex.: 50m, 800k, 1,5m" value={preco} onChange={(e) => setPreco(limparPreco(e.target.value))} onKeyDown={teclaPreco(preco, setPreco)} />
              </label>
              <PrecosPokemon slot={slot} merc={merc} poke={poke} moeda={moeda} agora={agora} onUsar={(v) => setPreco(String(v))} />
              {unit > 0 && <div className="anun__total"><span>Você recebe</span><b><Mo />{moeda === 'orb' ? fmtPreco(unit - taxa.taxa, 'orb') : fmtOuro(unit - taxa.taxa)}</b></div>}
              <button type="button" className="sniper__btn sniper__btn--primario anun__enviar" disabled={!pronto || ocupado} onClick={() => { setMsg(null); setConfirmando(true); }}>{ocupado ? 'Anunciando…' : 'Anunciar'}</button>
            </>
          )}
          {msg && <p className={`merc__menu-msg merc__menu-msg--${msg.tipo}`}>{msg.texto}</p>}
        </div>
      </div>

      {confirmando && poke && (
        <ConfirmarAnuncio
          titulo="Confirmar anúncio?"
          resumo={<>Anunciar <b>{poke.nome} Nv {poke.level.toLocaleString('pt-BR')}</b> (nota {fmtDecimal(poke.nota)}) na <b>{nomeConta}</b>.</>}
          linhas={[
            { rotulo: 'Duração', valor: '1 dia' },
            { rotulo: 'Preço', valor: <><Mo />{fmtPreco(unit, moeda)}</> },
            { rotulo: `Taxa (${(taxa.pct * 100).toLocaleString('pt-BR')}%)`, valor: <><Mo />{fmtPreco(taxa.taxa, moeda)}</> },
            { rotulo: 'Você recebe', valor: <><Mo />{fmtPreco(unit - taxa.taxa, moeda)}</>, destaque: true },
          ]}
          confirmar="Anunciar"
          onConfirmar={anunciar}
          onCancelar={() => setConfirmando(false)}
        />
      )}
    </div>
  );
}

function AbaAnunciar(props) {
  const [tipo, setTipo] = useState('item');   // 'item' | 'pokemon'
  return (
    <div className="anun__aba">
      <div className="anun__linha"><span className="merc__conta-rotulo">Tipo</span>
        <div className="merc__seg" role="radiogroup" aria-label="Tipo de anúncio">
          {[['item', 'Item'], ['pokemon', 'Pokémon']].map(([id, rot]) => (
            <button key={id} type="button" role="radio" aria-checked={tipo === id} className={`merc__seg-btn ${tipo === id ? 'is-on' : ''}`} onClick={() => setTipo(id)}>{rot}</button>
          ))}
        </div>
      </div>
      {tipo === 'item' ? <AbaAnunciarItem {...props} /> : <AbaAnunciarPokemon contas={props.contas} slot={props.slot} setSlot={props.setSlot} agora={props.agora} />}
    </div>
  );
}

// Explica em palavras simples quanto cada anúncio leva
function dicaBloco(f) {
  if (f.todos) return 'Anuncia de uma vez tudo o que passar do estoque que você quer guardar.';
  const n = Math.max(1, Math.floor(Number(f.qtdAnuncio)) || 1);
  if (n === 1) return 'Anuncia de uma vez tudo o que passar do estoque que você quer guardar.';
  const sobra = n * 3 + Math.min(3, n - 1);
  return `Anuncia em blocos de ${n}, num único anúncio: sobrando ${(n * 2).toLocaleString('pt-BR')}, anuncia ${(n * 2).toLocaleString('pt-BR')}; sobrando ${sobra.toLocaleString('pt-BR')}, anuncia ${(n * 3).toLocaleString('pt-BR')}; o resto espera juntar outro bloco.`;
}

// Edição de uma regra já criada (o item e a conta ficam fixos: para trocar, remova e crie outra)
function EditorRegra({ r, agora, onSalvar, onCancelar }) {
  const merc = useMercado(r.slot);
  const [f, setF] = useState({
    manter: String(r.manter ?? 0), qtdAnuncio: String(r.qtdAnuncio || 1), todos: !!r.todos,
    moeda: r.moeda, modo: r.modo === 'fixo' ? 'fixo' : 'recomendado', preco: String(r.preco || ''),
  });
  const [erro, setErro] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const salvar = () => {
    const piso = lerPreco(f.preco);
    if (!(piso > 0)) return setErro(f.modo === 'recomendado' ? 'Informe o preço mínimo: o app nunca anuncia abaixo dele.' : 'Informe o preço por unidade.');
    onSalvar({
      moeda: f.moeda, modo: f.modo, preco: piso, todos: f.todos,
      manter: Math.max(0, Math.floor(Number(f.manter)) || 0),
      qtdAnuncio: Math.max(1, Math.floor(Number(f.qtdAnuncio)) || 1),
    });
  };

  return (
    <div className="anun__editor">
      <label className="merc__menu-campo">Manter na conta (nunca vender)<input className="sniper__input" type="number" min={0} value={f.manter} onChange={(e) => set('manter', e.target.value)} /></label>
      <label className="merc__menu-campo">
        Unidades por anúncio
        <span className={`anun__duo ${f.todos ? 'is-todos' : ''}`}>
          <input className="sniper__input" type="number" min={1} value={f.qtdAnuncio} disabled={f.todos} onChange={(e) => set('qtdAnuncio', e.target.value)} />
          <button type="button" className={`anun__toggle ${f.todos ? 'is-on' : ''}`} aria-pressed={f.todos} onClick={() => set('todos', !f.todos)}>
            <span className="anun__toggle-marca" aria-hidden="true">{f.todos ? '✓' : ''}</span>Todos
          </button>
        </span>
      </label>
      <small className="merc__dica">{dicaBloco(f)}</small>
      <div className="anun__linha"><span className="merc__conta-rotulo">Moeda</span><SeletorMoeda valor={f.moeda} onChange={(v) => set('moeda', v)} /></div>
      <div className="anun__linha"><span className="merc__conta-rotulo">Preço</span>
        <div className="merc__seg" role="radiogroup" aria-label="Modo de preço">
          {[['recomendado', 'Preço recomendado'], ['fixo', 'Preço fixo']].map(([id, rot]) => (
            <button key={id} type="button" role="radio" aria-checked={f.modo === id} className={`merc__seg-btn ${f.modo === id ? 'is-on' : ''}`} onClick={() => set('modo', id)}>{rot}</button>
          ))}
        </div>
      </div>
      <label className="merc__menu-campo">{f.modo === 'recomendado' ? 'Preço mínimo por unidade (nunca anuncia abaixo disso)' : 'Preço por unidade'}
        <input className="sniper__input" placeholder="ex.: 50m, 800k" value={f.preco} onChange={(e) => set('preco', limparPreco(e.target.value))} onKeyDown={teclaPreco(f.preco, (v) => set('preco', v))} />
      </label>
      <PrecosMercado slot={r.slot} merc={merc} itemId={r.itemId} moeda={f.moeda} agora={agora} onUsar={(v) => set('preco', String(v))} />
      {erro && <p className="merc__menu-msg merc__menu-msg--erro">{erro}</p>}
      <div className="anun__editor-botoes">
        <button type="button" className="sniper__btn" onClick={onCancelar}>Cancelar</button>
        <button type="button" className="sniper__btn sniper__btn--primario" onClick={salvar}>Salvar alterações</button>
      </div>
    </div>
  );
}

function AbaVendaAuto({ contas, slot, setSlot, agora }) {
  const { regras } = useVendaAuto();
  const status = useStatusVendaAuto();
  const merc = useMercado(slot);
  const itens = useItensVendaveis(slot, merc.catalogo);
  const [item, setItem] = useState(null);
  const [f, setF] = useState({ manter: '0', qtdAnuncio: '1', todos: false, moeda: 'gold', modo: 'recomendado', preco: '' });
  const [erro, setErro] = useState('');
  const [editandoId, setEditandoId] = useState(null);   // regra aberta para edição
  useEffect(() => { setItem(null); }, [slot]);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const escolherItemRegra = useCallback((i) => { setItem(i); setErro(''); }, []);
  const nomeConta = (s) => contas.find((c) => c.slot === s)?.name ?? `Conta ${s}`;
  const salvarEdicao = (id, patch) => {
    atualizarRegraVenda(id, { ...patch, aviso: null });
    limparStatusVenda(id);   // o motor reavalia a regra logo em seguida, com os valores novos
    setEditandoId(null);
  };

  const adicionar = () => {
    const piso = lerPreco(f.preco);
    if (!item) return setErro('Escolha um item.');
    if (!(piso > 0)) return setErro(f.modo === 'recomendado' ? 'Informe o preço mínimo: o app nunca anuncia abaixo dele.' : 'Informe o preço por unidade.');
    adicionarRegraVenda({
      slot, itemId: item.itemId, nome: item.nome, moeda: f.moeda, modo: f.modo, preco: piso, postados: [],
      manter: Math.max(0, Math.floor(Number(f.manter)) || 0), qtdAnuncio: Math.max(1, Math.floor(Number(f.qtdAnuncio)) || 1), todos: f.todos,
    });
    setErro(''); setItem(null);
  };

  return (
    <div className="anun__aba">
      <div className="merc__dica anun__aviso">
        <b>Como funciona</b>
        <ul>
          <li>Escolha um item e diga <b>quantas unidades quer guardar</b>. Tudo que passar disso o app coloca à venda sozinho, <b>todas de uma vez</b> ou em blocos (de 5 em 5, por exemplo).</li>
          <li>Escolha o preço: <b>fixo</b> (sempre o mesmo valor) ou <b>recomendado</b> (o app olha o mercado e anuncia um pouco mais barato que os outros, sem nunca ficar abaixo do mínimo que você definir).</li>
          <li>Funciona de tempos em tempos, enquanto o app estiver aberto e a conta logada.</li>
          <li>Se você já tiver um anúncio desse item por outro preço, a regra se desliga sozinha para não bagunçar. Ela só mexe nos anúncios que ela mesma criou.</li>
        </ul>
      </div>
      <div className="anun__linha"><span className="merc__conta-rotulo">Conta</span><SeletorConta contas={contas} slot={slot} onChange={setSlot} /></div>
      <div className="anun__cols">
        <EscolherItem itens={itens} escolhido={item} onEscolher={escolherItemRegra} />
        <div className="anun__form">
          {!item && <p className="anun__placeholder">Escolha o item da nova regra.</p>}
          {item && (
            <>
              <div className="anun__form-topo"><b className="anun__form-nome">{item.nome}</b><span className="anun__form-estoque">{Number(item.qtd).toLocaleString('pt-BR')} em estoque</span></div>
              <label className="merc__menu-campo">Manter na conta (nunca vender)<input className="sniper__input" type="number" min={0} value={f.manter} onChange={(e) => set('manter', e.target.value)} /></label>
              <label className="merc__menu-campo">
                Unidades por anúncio
                <span className={`anun__duo ${f.todos ? 'is-todos' : ''}`}>
                  <input className="sniper__input" type="number" min={1} value={f.qtdAnuncio} disabled={f.todos} onChange={(e) => set('qtdAnuncio', e.target.value)} />
                  <button type="button" className={`anun__toggle ${f.todos ? 'is-on' : ''}`} aria-pressed={f.todos} onClick={() => set('todos', !f.todos)}>
                    <span className="anun__toggle-marca" aria-hidden="true">{f.todos ? '✓' : ''}</span>Todos
                  </button>
                </span>
              </label>
              <small className="merc__dica">{dicaBloco(f)}</small>
              <div className="anun__linha"><span className="merc__conta-rotulo">Moeda</span><SeletorMoeda valor={f.moeda} onChange={(v) => set('moeda', v)} /></div>
              <div className="anun__linha"><span className="merc__conta-rotulo">Preço</span>
                <div className="merc__seg" role="radiogroup" aria-label="Modo de preço">
                  {[['recomendado', 'Preço recomendado'], ['fixo', 'Preço fixo']].map(([id, rot]) => (
                    <button key={id} type="button" role="radio" aria-checked={f.modo === id} className={`merc__seg-btn ${f.modo === id ? 'is-on' : ''}`} onClick={() => set('modo', id)}>{rot}</button>
                  ))}
                </div>
              </div>
              <small className="merc__dica">{f.modo === 'recomendado' ? 'O app confere o mercado e anuncia sempre pelo valor "Recomendado" do momento.' : 'O app anuncia sempre pelo mesmo valor, que você define abaixo.'}</small>
              <label className="merc__menu-campo">{f.modo === 'recomendado' ? 'Preço mínimo por unidade (nunca anuncia abaixo disso)' : 'Preço por unidade'}
                <input className="sniper__input" placeholder="ex.: 50m, 800k" value={f.preco} onChange={(e) => set('preco', limparPreco(e.target.value))} onKeyDown={teclaPreco(f.preco, (v) => set('preco', v))} />
              </label>
              <PrecosMercado slot={slot} merc={merc} itemId={item.itemId} moeda={f.moeda} agora={agora} onUsar={(v) => set('preco', String(v))} />
              <button type="button" className="sniper__btn sniper__btn--primario anun__enviar" onClick={adicionar}>Adicionar regra</button>
            </>
          )}
          {erro && <p className="merc__menu-msg merc__menu-msg--erro">{erro}</p>}
        </div>
      </div>

      <div className="merc__sec">Regras ({regras.length})</div>
      {regras.length === 0 && <p className="sniper__vazio">Nenhuma regra ainda.</p>}
      <div className="anun__rules">
        {regras.map((r) => {
          const st = status[r.id];
          const tipo = r.ativa ? (st?.tipo || 'espera') : (r.aviso ? 'erro' : 'off');
          const texto = r.ativa ? (st ? st.texto : 'Na fila: confere em instantes…') : (r.aviso || 'Desligada: não anuncia nada.');
          const Mo = r.moeda === 'orb' ? Gema : Ouro;
          const bloco = Math.max(1, Number(r.qtdAnuncio) || 1);
          return (
            <article key={r.id} className={`anun__rule anun__rule--${tipo}`}>
              <header className="anun__rule-topo">
                <div className="anun__rule-titulo">
                  <b className="anun__rule-nome" title={r.nome}>{r.nome}</b>
                  <span className="anun__rule-conta">{nomeConta(r.slot)}</span>
                </div>
                <div className="anun__rule-acoes">
                  <button type="button" role="switch" aria-checked={r.ativa} className={`anun__switch ${r.ativa ? 'is-on' : ''}`} onClick={() => atualizarRegraVenda(r.id, { ativa: !r.ativa, aviso: null })}>
                    <span className="anun__switch-trilho" aria-hidden="true"><span className="anun__switch-bola" /></span>{r.ativa ? 'Ligada' : 'Desligada'}
                  </button>
                  <button type="button" className={`anun__editar ${editandoId === r.id ? 'is-on' : ''}`} onClick={() => setEditandoId(editandoId === r.id ? null : r.id)} aria-label={`Editar regra de ${r.nome}`} aria-pressed={editandoId === r.id} title="Editar regra">✎</button>
                  <button type="button" className="anun__remover" onClick={() => { if (editandoId === r.id) setEditandoId(null); removerRegraVenda(r.id); }} aria-label={`Remover regra de ${r.nome}`} title="Remover regra">✕</button>
                </div>
              </header>
              <div className="anun__rule-chips">
                <span className="anun__chip"><i>Guardar</i><b>{Number(r.manter).toLocaleString('pt-BR')}</b></span>
                <span className="anun__chip"><i>Anuncia</i><b>{r.todos ? 'todos de uma vez' : `de ${bloco.toLocaleString('pt-BR')} em ${bloco.toLocaleString('pt-BR')}`}</b></span>
                <span className="anun__chip"><i>{r.modo === 'fixo' ? 'Preço fixo' : 'Recomendado, mín.'}</i><b><Mo />{fmtPreco(r.preco, r.moeda)}</b></span>
              </div>
              <p className="anun__rule-status"><span className="anun__dot" aria-hidden="true" />{texto}</p>
              {editandoId === r.id && <EditorRegra r={r} agora={agora} onSalvar={(patch) => salvarEdicao(r.id, patch)} onCancelar={() => setEditandoId(null)} />}
            </article>
          );
        })}
      </div>
    </div>
  );
}

export default function AnunciarPanel({ contas, slotInicial, agora, onFechar }) {
  const [aba, setAba] = useState('anunciar');
  const [slot, setSlot] = useState(slotInicial ?? contas[0]?.slot);

  useEffect(() => {
    // captura o Esc antes do painel RMT: fecha só esta janela
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (!document.querySelector('.merc__confirma')) onFechar();   // com a confirmação aberta, só ela fecha
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onFechar]);

  return (
    <>
      <div className="merc__menu-fundo" onClick={onFechar} aria-hidden="true" />
      <div className="anun" role="dialog" aria-label="Anunciar no mercado">
        <div className="merc__menu-topo anun__topo">
          <h2 className="anun__titulo">Anunciar no mercado</h2>
          <div className="merc__seg anun__abas" role="tablist" aria-label="Abas">
            {[['anunciar', 'Anunciar'], ['auto', 'Venda automática']].map(([id, rot]) => (
              <button key={id} type="button" role="tab" aria-selected={aba === id} className={`merc__seg-btn ${aba === id ? 'is-on' : ''}`} onClick={() => setAba(id)}>{rot}</button>
            ))}
          </div>
          <button className="sniper__fechar" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>
        {aba === 'anunciar' && <AbaAnunciar contas={contas} slot={slot} setSlot={setSlot} agora={agora} />}
        {aba === 'auto' && <AbaVendaAuto contas={contas} slot={slot} setSlot={setSlot} agora={agora} />}
      </div>
    </>
  );
}
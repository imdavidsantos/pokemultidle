import React, { useEffect, useMemo, useState } from 'react';
import { listarDoSocket, useInventario } from '../../restock/inventarioStore';
import { ITENS_MERCADO } from '../../sniper/itensMercado';
import { abrirTelaAnunciar, anunciarItem, useMercado } from '../mercadoStore';
import { adicionarRegraVenda, atualizarRegraVenda, removerRegraVenda, useVendaAuto } from '../vendaAutoStore';
import { fmtOuro, fmtPreco, norm, textoIdade } from '../mercadoUtils';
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

// Lista de itens com filtro por nome
function EscolherItem({ itens, escolhido, onEscolher }) {
  const [filtro, setFiltro] = useState('');
  const q = norm(filtro);
  const lista = (itens || []).filter((i) => !q || norm(i.nome).includes(q));
  return (
    <div className="anun__itens">
      <input className="sniper__input" placeholder="filtrar item…" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar item" />
      <div className="anun__lista" role="listbox" aria-label="Itens da conta">
        {itens === null && <p className="sniper__vazio">O jogo ainda não mandou o inventário desta conta.</p>}
        {itens && lista.length === 0 && <p className="sniper__vazio">{itens.length ? 'Nenhum item com esse nome.' : 'Nenhum item negociável no inventário.'}</p>}
        {lista.map((i) => (
          <button key={i.itemId} type="button" role="option" aria-selected={escolhido?.itemId === i.itemId} className={`anun__item ${escolhido?.itemId === i.itemId ? 'is-on' : ''}`} onClick={() => onEscolher(i)}>
            {i.icone ? <img src={i.icone} alt="" loading="lazy" draggable={false} /> : <span className="anun__item-vazio" />}
            <span className="anun__item-nome">{i.nome}</span>
            <b>{Number(i.qtd).toLocaleString('pt-BR')}</b>
          </button>
        ))}
      </div>
    </div>
  );
}

// Menor preço que o painel RMT já leu desse item (só existe depois que o mercado foi lido)
function DicaPreco({ merc, itemId, moeda, agora, onUsar }) {
  const lin = merc.resumo?.[itemId];
  const menor = lin ? (moeda === 'orb' ? lin.minOrb : lin.minGold) : null;
  if (!(menor > 0)) return <small className="merc__dica">Sem preço do mercado lido para este item (abra o RMT em “Itens” para ele ler).</small>;
  return (
    <small className="merc__dica">
      Menor preço visto: <b>{fmtPreco(menor, moeda)}</b> ({textoIdade(lin.em, agora)}) · <button type="button" className="anun__link" onClick={() => onUsar(Math.max(1, menor - 1))}>usar {fmtPreco(Math.max(1, menor - 1), moeda)}</button>
    </small>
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

  // o item escolhido acompanha o estoque (vendeu: a quantidade cai) e some se a conta trocar
  const atual = item ? (itens || []).find((i) => i.itemId === item.itemId) || null : null;
  useEffect(() => { setItem(null); setMsg(null); }, [slot]);

  const max = atual?.qtd || 0;
  const qtdOk = Math.min(max, Math.max(1, Math.floor(Number(qtd)) || 1));
  const unit = lerPreco(preco);
  const total = unit * qtdOk;
  const pronto = !!atual && max > 0 && unit > 0;

  const anunciar = () => {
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
        <EscolherItem itens={itens} escolhido={atual} onEscolher={(i) => { setItem(i); setQtd('1'); setMsg(null); }} />
        <div className="anun__form">
          {!atual && <p className="sniper__vazio">Escolha um item da lista.</p>}
          {atual && (
            <>
              <b className="anun__form-nome">{atual.nome}</b>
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
                <input className="sniper__input" placeholder="ex.: 50m, 800k, 1,5m" value={preco} onChange={(e) => setPreco(limparPreco(e.target.value))} />
              </label>
              <DicaPreco merc={merc} itemId={atual.itemId} moeda={moeda} agora={agora} onUsar={(v) => setPreco(String(v))} />
              {unit > 0 && <div className="anun__total">Total do anúncio: <b>{moeda === 'orb' ? <Gema /> : <Ouro />}{moeda === 'orb' ? fmtPreco(total, 'orb') : fmtOuro(total)}</b>{moeda !== 'orb' && total >= 1000 && <small> ({total.toLocaleString('pt-BR')})</small>}</div>}
              <button type="button" className="sniper__btn sniper__btn--primario" disabled={!pronto || ocupado} onClick={anunciar}>{ocupado ? 'Anunciando…' : 'Anunciar'}</button>
            </>
          )}
          {msg && <p className={`merc__menu-msg merc__menu-msg--${msg.tipo}`}>{msg.texto}</p>}
        </div>
      </div>
    </div>
  );
}

// Pokémon: a lista dos Pokémon da conta ainda não chega ao app, então leva a tela do jogo até o anúncio de Pokémon (a conta escolhe e confirma lá)
function AbaAnunciarPokemon({ contas, slot, setSlot }) {
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => { setMsg(null); }, [slot]);
  const abrir = () => {
    setOcupado(true);
    setMsg({ tipo: 'espera', texto: 'Abrindo no jogo…' });
    abrirTelaAnunciar(slot, 'pokemon')
      .then(() => setMsg({ tipo: 'ok', texto: 'Aberto no jogo: escolha o Pokémon e confirme lá.' }))
      .catch((err) => setMsg({ tipo: 'erro', texto: err.message }))
      .finally(() => setOcupado(false));
  };
  return (
    <div className="anun__aba">
      <div className="anun__linha"><span className="merc__conta-rotulo">Conta</span><SeletorConta contas={contas} slot={slot} onChange={setSlot} /></div>
      <p className="merc__dica anun__aviso">Por enquanto o anúncio de Pokémon é feito na tela do próprio jogo. O botão abaixo abre o market RMT da conta já na escolha “Um pokemon”.</p>
      <div className="anun__linha">
        <button type="button" className="sniper__btn sniper__btn--primario" disabled={ocupado || slot == null} onClick={abrir}>{ocupado ? 'Abrindo…' : 'Abrir anúncio de Pokémon no jogo'}</button>
      </div>
      {msg && <p className={`merc__menu-msg merc__menu-msg--${msg.tipo}`}>{msg.texto}</p>}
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
      {tipo === 'item' ? <AbaAnunciarItem {...props} /> : <AbaAnunciarPokemon contas={props.contas} slot={props.slot} setSlot={props.setSlot} />}
    </div>
  );
}

function AbaVendaAuto({ contas, slot, setSlot }) {
  const { regras } = useVendaAuto();
  const merc = useMercado(slot);
  const itens = useItensVendaveis(slot, merc.catalogo);
  const [item, setItem] = useState(null);
  const [f, setF] = useState({ manter: '0', qtdAnuncio: '1', moeda: 'gold', modo: 'menor', preco: '', desconto: '1' });
  const [erro, setErro] = useState('');
  useEffect(() => { setItem(null); }, [slot]);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const nomeConta = (s) => contas.find((c) => c.slot === s)?.name ?? `Conta ${s}`;

  const adicionar = () => {
    const piso = lerPreco(f.preco);
    if (!item) return setErro('Escolha um item.');
    if (!(piso > 0)) return setErro(f.modo === 'menor' ? 'Informe o preço mínimo (piso) por unidade.' : 'Informe o preço por unidade.');
    adicionarRegraVenda({
      slot, itemId: item.itemId, nome: item.nome, moeda: f.moeda, modo: f.modo, preco: piso,
      manter: Math.max(0, Math.floor(Number(f.manter)) || 0), qtdAnuncio: Math.max(1, Math.floor(Number(f.qtdAnuncio)) || 1),
      desconto: Math.max(0, Math.floor(Number(f.desconto)) || 0),
    });
    setErro(''); setItem(null);
  };

  return (
    <div className="anun__aba">
      <p className="merc__dica anun__aviso">Regras de venda automática: o app anuncia sozinho o que passar do estoque que você quer manter. As regras já ficam salvas; a execução liga assim que o pedido de anunciar do jogo estiver configurado.</p>
      <div className="anun__linha"><span className="merc__conta-rotulo">Conta</span><SeletorConta contas={contas} slot={slot} onChange={setSlot} /></div>
      <div className="anun__cols">
        <EscolherItem itens={itens} escolhido={item} onEscolher={(i) => { setItem(i); setErro(''); }} />
        <div className="anun__form">
          {!item && <p className="sniper__vazio">Escolha o item da nova regra.</p>}
          {item && (
            <>
              <b className="anun__form-nome">{item.nome}</b>
              <label className="merc__menu-campo">Manter na conta (nunca vender)<input className="sniper__input" type="number" min={0} value={f.manter} onChange={(e) => set('manter', e.target.value)} /></label>
              <label className="merc__menu-campo">Unidades por anúncio<input className="sniper__input" type="number" min={1} value={f.qtdAnuncio} onChange={(e) => set('qtdAnuncio', e.target.value)} /></label>
              <div className="anun__linha"><span className="merc__conta-rotulo">Moeda</span><SeletorMoeda valor={f.moeda} onChange={(v) => set('moeda', v)} /></div>
              <div className="anun__linha"><span className="merc__conta-rotulo">Preço</span>
                <div className="merc__seg" role="radiogroup" aria-label="Modo de preço">
                  {[['menor', 'Abaixo do menor'], ['fixo', 'Fixo']].map(([id, rot]) => (
                    <button key={id} type="button" role="radio" aria-checked={f.modo === id} className={`merc__seg-btn ${f.modo === id ? 'is-on' : ''}`} onClick={() => set('modo', id)}>{rot}</button>
                  ))}
                </div>
              </div>
              {f.modo === 'menor' && <label className="merc__menu-campo">Ficar quanto abaixo do menor preço<input className="sniper__input" type="number" min={0} value={f.desconto} onChange={(e) => set('desconto', e.target.value)} /></label>}
              <label className="merc__menu-campo">{f.modo === 'menor' ? 'Preço mínimo (piso) por unidade' : 'Preço por unidade'}
                <input className="sniper__input" placeholder="ex.: 50m, 800k" value={f.preco} onChange={(e) => set('preco', limparPreco(e.target.value))} />
              </label>
              <button type="button" className="sniper__btn sniper__btn--primario" onClick={adicionar}>Adicionar regra</button>
            </>
          )}
          {erro && <p className="merc__menu-msg merc__menu-msg--erro">{erro}</p>}
        </div>
      </div>

      <div className="merc__sec">Regras ({regras.length})</div>
      {regras.length === 0 && <p className="sniper__vazio">Nenhuma regra ainda.</p>}
      <div className="merc__tabela">
        {regras.map((r) => (
          <div key={r.id} className={`merc__linha anun__regra ${r.ativa ? '' : 'is-off'}`}>
            <span title={r.nome}><b>{r.nome}</b> · {nomeConta(r.slot)}</span>
            <span>manter {Number(r.manter).toLocaleString('pt-BR')} · {r.qtdAnuncio}/anúncio</span>
            <span>{r.modo === 'menor' ? `menor − ${r.desconto} (piso ${fmtPreco(r.preco, r.moeda)})` : `fixo ${fmtPreco(r.preco, r.moeda)}`} {r.moeda === 'orb' ? <Gema /> : <Ouro />}</span>
            <span className="anun__regra-acoes">
              <button type="button" className={`sniper__btn ${r.ativa ? 'sniper__btn--primario' : ''}`} aria-pressed={r.ativa} onClick={() => atualizarRegraVenda(r.id, { ativa: !r.ativa })}>{r.ativa ? 'Ligada' : 'Desligada'}</button>
              <button type="button" className="sniper__btn sniper__btn--perigo" onClick={() => removerRegraVenda(r.id)} aria-label={`Remover regra de ${r.nome}`}>✕</button>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AnunciarPanel({ contas, slotInicial, agora, onFechar }) {
  const [aba, setAba] = useState('anunciar');
  const [slot, setSlot] = useState(slotInicial ?? contas[0]?.slot);

  useEffect(() => {
    // captura o Esc antes do painel RMT: fecha só esta janela
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onFechar(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onFechar]);

  return (
    <>
      <div className="merc__menu-fundo" onClick={onFechar} aria-hidden="true" />
      <div className="anun" role="dialog" aria-label="Anunciar no mercado">
        <div className="merc__menu-topo">
          <div className="merc__seg" role="tablist" aria-label="Abas">
            {[['anunciar', 'Anunciar'], ['auto', 'Venda automática']].map(([id, rot]) => (
              <button key={id} type="button" role="tab" aria-selected={aba === id} className={`merc__seg-btn ${aba === id ? 'is-on' : ''}`} onClick={() => setAba(id)}>{rot}</button>
            ))}
          </div>
          <button className="sniper__fechar" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>
        {aba === 'anunciar' && <AbaAnunciar contas={contas} slot={slot} setSlot={setSlot} agora={agora} />}
        {aba === 'auto' && <AbaVendaAuto contas={contas} slot={slot} setSlot={setSlot} />}
      </div>
    </>
  );
}

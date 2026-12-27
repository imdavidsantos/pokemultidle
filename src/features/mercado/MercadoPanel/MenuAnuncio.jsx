import React, { useEffect, useState } from 'react';
import { useStatusJogo } from '../../jogo/jogoStore';
import { abrirAnuncioNoJogo, abrirDmAnuncio, comprarAnuncio } from '../mercadoStore';
import { fmtPreco, textoLiberacao } from '../mercadoUtils';
import FichaPokemon from './PokeFicha';
import '../../../shared/components/ConfirmDialog/ConfirmDialog.css';

const ehGema = (m) => ['orb', 'orbs', 'gemas', 'gema', 'gems'].includes(String(m || '').toLowerCase());

function BotaoConta({ conta, precisaJogo, destaque, desabilitar, onClick, children }) {
  const status = useStatusJogo(conta.slot);
  const pronto = !precisaJogo || !!status.socket;
  return (
    <button
      type="button"
      className={`sniper__btn merc__conta ${destaque ? 'sniper__btn--primario' : ''}`}
      disabled={!pronto || desabilitar}
      title={pronto ? undefined : 'Esta conta ainda não está conectada ao jogo.'}
      onClick={() => onClick(conta)}
    >
      {children ?? conta.name}
    </button>
  );
}

function ChipConta({ conta, ativa, onClick }) {
  const status = useStatusJogo(conta.slot);
  const pronto = !!status.socket;
  return (
    <button
      type="button"
      className={`merc__conta-chip ${ativa ? 'is-on' : ''}`}
      aria-pressed={ativa}
      disabled={!pronto}
      title={pronto ? undefined : 'Esta conta ainda não está conectada ao jogo.'}
      onClick={() => onClick(conta)}
    >
      {conta.name}
    </button>
  );
}


export default function MenuAnuncio({ alvo, contas, slotInicial, agora, onFechar, onVerNoJogo }) {
  const gema = ehGema(alvo.moeda);
  const maxQtdAnuncio = Math.max(1, Number(alvo.qtd) || 1);
  const [qtd, setQtd] = useState(1);
  const [confirmando, setConfirmando] = useState(null);
  const [msg, setMsg] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const ehPoke = alvo.tipo === 'pokemon';
  const [escolhendoDm, setEscolhendoDm] = useState(false);
  const [slotSel, setSlotSel] = useState(() => (contas.some((c) => c.slot === slotInicial) ? slotInicial : contas[0]?.slot));
  const contaSel = contas.find((c) => c.slot === slotSel) ?? contas[0];
  const statusSel = useStatusJogo(contaSel?.slot);
  const contaPronta = !!statusSel.socket;

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (escolhendoDm) setEscolhendoDm(false); else if (confirmando) setConfirmando(null); else onFechar();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onFechar, confirmando, escolhendoDm]);

  const qtdOk = Math.min(maxQtdAnuncio, Math.max(1, Math.floor(Number(qtd)) || 1));
  const total = (Number(alvo.preco) || 0) * qtdOk;
  const lib = textoLiberacao(alvo.compravelEm, agora);
  const moedaTxt = gema ? 'gemas' : 'ouro';

  const pedirConfirmacao = (conta) => { setConfirmando({ acao: 'comprar', slot: conta.slot }); setMsg(null); };

  const comprar = (conta) => {
    setOcupado(true);
    setConfirmando(null);
    setMsg({ tipo: 'espera', texto: `Comprando na ${conta.name}…` });
    comprarAnuncio(conta.slot, {
      id: alvo.anuncioId, qtd: qtdOk, preco: alvo.preco, moeda: alvo.moeda,
      nome: alvo.nome, tipo: alvo.tipo, itemId: alvo.itemId, compravelEm: alvo.compravelEm,
    })
      .then(() => setMsg({ tipo: 'ok', texto: `Compra confirmada na ${conta.name}.` }))
      .catch((err) => setMsg({
        tipo: err.motivo === 'erro' || !err.motivo ? 'erro' : 'aviso',
        texto: `Não comprou na ${conta.name}. ${err.message}`,
      }))
      .finally(() => setOcupado(false));
  };

  const abrirDm = (conta) => {
    setEscolhendoDm(false);
    setOcupado(true);
    setMsg({ tipo: 'espera', texto: `Abrindo a DM na ${conta.name}…` });
    abrirDmAnuncio(conta.slot, alvo.anuncioId, alvo.nome)
      .then(() => {
        setMsg({ tipo: 'ok', texto: `DM aberta no jogo da ${conta.name}.` });
        onVerNoJogo?.();
      })
      .catch((err) => setMsg({ tipo: 'erro', texto: err.message }))
      .finally(() => setOcupado(false));
  };

  const abrir = (conta) => {
    setOcupado(true);
    setMsg({ tipo: 'espera', texto: `Abrindo na ${conta.name}…` });
    abrirAnuncioNoJogo(conta.slot, alvo.anuncioId)
      .then(() => {
        setMsg({ tipo: 'ok', texto: `Ficha aberta no jogo da ${conta.name}.` });
        if (ehPoke) onVerNoJogo?.();
      })
      .catch((err) => setMsg({ tipo: 'erro', texto: err.message }))
      .finally(() => setOcupado(false));
  };

  const contaConfirmando = confirmando ? contas.find((c) => c.slot === confirmando.slot) : null;
  const popupConfirmacao = contaConfirmando && (
    <div className="merc__confirma" role="alertdialog" aria-modal="true" aria-label="Confirmar a compra"
      onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmando(null); }}>
      <div className="confirm__card">
        <h3 className="confirm__titulo">Confirmar a compra</h3>
        <div className="confirm__texto">
          Confirmar a compra pelo valor <b>{fmtPreco(total, gema ? 'orb' : 'gold')} {moedaTxt}</b>?
          <div className="merc__confirma-det">{`${qtdOk > 1 ? `${qtdOk.toLocaleString('pt-BR')} × ` : ''}${alvo.nome} · ${contaConfirmando.name}`}</div>
        </div>
        <div className="confirm__acoes">
          <button type="button" className="confirm__btn" autoFocus onClick={() => setConfirmando(null)}>Cancelar</button>
          <button type="button" className="confirm__btn confirm__btn--primary" onClick={() => comprar(contaConfirmando)}>Confirmar</button>
        </div>
      </div>
    </div>
  );

  if (ehPoke) {
    return (
      <>
        <div className="merc__menu-fundo" onClick={onFechar} aria-hidden="true" />
        <div className="merc__menu merc__menu--poke" role="dialog" aria-label={`Anúncio de ${alvo.nome}`}>
          <div className="merc__menu-topo merc__menu-topo--poke">
            <div>
              <b className="merc__menu-nome">{alvo.shiny && <span className="merc__shiny">★</span>}{alvo.nome}</b>
              {alvo.vendedor && <div className="merc__menu-sub">Vendedor: {alvo.vendedor}</div>}
            </div>
            <button className="sniper__fechar" onClick={onFechar} aria-label="Fechar">✕</button>
          </div>

          <div className="merc__menu-corpo">
            <FichaPokemon f={alvo.ficha} />

            <div className="merc__menu-preco">
              <span>Preço</span>
              <b className={gema ? 'merc__gemas' : ''}>{fmtPreco(alvo.preco, gema ? 'orb' : 'gold')} {moedaTxt}</b>
              {lib && <small>{lib}</small>}
            </div>

            {contas.length > 1 && (
              <div className="merc__menu-conta">
                <span>Conta</span>
                <div className="merc__menu-contas-chips">
                  {contas.map((c) => <ChipConta key={c.slot} conta={c} ativa={c.slot === contaSel?.slot} onClick={(x) => { setSlotSel(x.slot); setConfirmando(null); setMsg(null); }} />)}
                </div>
              </div>
            )}

            {msg && <p className={`merc__menu-msg merc__menu-msg--${msg.tipo}`}>{msg.texto}</p>}
          </div>

          <div className="merc__menu-rodape">
            <button type="button" className="sniper__btn merc__rodape-btn" disabled={!contaSel || ocupado || (contas.length === 1 && !contaPronta)} title="Abrir a conversa (DM) com o vendedor no jogo" onClick={() => (contas.length > 1 ? setEscolhendoDm(true) : abrirDm(contaSel))}>Abrir DM</button>
            <button type="button" className="sniper__btn sniper__btn--primario merc__rodape-btn merc__rodape-btn--comprar" disabled={!contaSel || !contaPronta || ocupado} title={contaPronta ? undefined : 'Esta conta ainda não está conectada ao jogo.'} onClick={() => pedirConfirmacao(contaSel)}>Comprar</button>
          </div>
        </div>
        {popupConfirmacao}
        {escolhendoDm && (
          <div className="merc__confirma" role="dialog" aria-modal="true" aria-label="Escolher a conta da DM"
            onMouseDown={(e) => { if (e.target === e.currentTarget) setEscolhendoDm(false); }}>
            <div className="confirm__card">
              <h3 className="confirm__titulo">Mandar DM por qual conta?</h3>
              <div className="confirm__texto">Vendedor: <b>{alvo.vendedor || 'do anúncio'}</b></div>
              <div className="merc__menu-contas">
                {contas.map((c) => <BotaoConta key={c.slot} conta={c} precisaJogo desabilitar={ocupado} onClick={abrirDm} />)}
              </div>
              <div className="confirm__acoes">
                <button type="button" className="confirm__btn" autoFocus onClick={() => setEscolhendoDm(false)}>Cancelar</button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="merc__menu-fundo" onClick={onFechar} aria-hidden="true" />
      <div className="merc__menu" role="dialog" aria-label={`Ações para ${alvo.nome}`}>
        <div className="merc__menu-topo">
          <div>
            <b>{alvo.nome}</b>
            <div className="merc__menu-sub">
              {fmtPreco(alvo.preco, gema ? 'orb' : 'gold')} {moedaTxt}{alvo.tipo === 'item' ? ' por unidade' : ''}
              {lib ? ` · ${lib}` : ''}
            </div>
          </div>
          <button className="sniper__fechar" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>

        <section className="merc__menu-sec">
          <h4>Comprar</h4>
          {maxQtdAnuncio > 1 && (
            <label className="merc__menu-campo">
              Quantidade (máx. {maxQtdAnuncio.toLocaleString('pt-BR')})
              <input className="sniper__input" type="number" min={1} max={maxQtdAnuncio} value={qtd} onChange={(e) => { setQtd(e.target.value); setConfirmando(null); }} />
            </label>
          )}
          <div className="merc__menu-contas">
            {contas.map((c) => (
              <BotaoConta key={c.slot} conta={c} precisaJogo desabilitar={ocupado} onClick={pedirConfirmacao} />
            ))}
          </div>
        </section>

        <section className="merc__menu-sec">
          <h4>Abrir DM com o vendedor</h4>
          <div className="merc__menu-contas">
            {contas.map((c) => <BotaoConta key={c.slot} conta={c} precisaJogo desabilitar={ocupado} onClick={abrirDm} />)}
          </div>
        </section>

        <section className="merc__menu-sec">
          <h4>Abrir no jogo</h4>
          <div className="merc__menu-contas">
            {contas.map((c) => <BotaoConta key={c.slot} conta={c} precisaJogo desabilitar={ocupado} onClick={abrir} />)}
          </div>
        </section>

        {msg && <p className={`merc__menu-msg merc__menu-msg--${msg.tipo}`}>{msg.texto}</p>}
      </div>

      {popupConfirmacao}
    </>
  );
}
import React, { useEffect, useState } from 'react';
import { adicionarRegra, useSniperStatus } from '../../sniper/sniperStore';
import { abrirAnuncioNoJogo, comprarAnuncio } from '../mercadoStore';
import { fmtPreco, textoLiberacao } from '../mercadoUtils';

const ehGema = (m) => ['orb', 'orbs', 'gemas', 'gema', 'gems'].includes(String(m || '').toLowerCase());

// Botão de uma conta; some o clique se a conta ainda não está ligada ao jogo (quando a ação precisa do jogo)
function BotaoConta({ conta, precisaJogo, destaque, desabilitar, onClick, children }) {
  const status = useSniperStatus(conta.slot);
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

// Menu que abre ao clicar num anúncio (Pokémon ou oferta de item): comprar, configurar sniper ou abrir no jogo, em qualquer conta.
// alvo: { tipo: 'pokemon' | 'item', anuncioId, nome, speciesId?, itemId?, preco, moeda, qtd, compravelEm }
export default function MenuAnuncio({ alvo, contas, agora, onFechar }) {
  const gema = ehGema(alvo.moeda);
  const maxQtdAnuncio = Math.max(1, Number(alvo.qtd) || 1);
  const [qtd, setQtd] = useState(1);
  const [confirmando, setConfirmando] = useState(null);       // slot da conta que espera o 2º clique para comprar
  const [teto, setTeto] = useState(String(Math.floor(Number(alvo.preco) || 0)));
  const [limite, setLimite] = useState('1');
  const [msg, setMsg] = useState(null);                       // { tipo: 'ok' | 'erro' | 'aviso' | 'espera', texto }
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    // captura o Esc antes do painel RMT, para fechar só o menu
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onFechar(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onFechar]);

  const qtdOk = Math.min(maxQtdAnuncio, Math.max(1, Math.floor(Number(qtd)) || 1));
  const total = (Number(alvo.preco) || 0) * qtdOk;
  const lib = textoLiberacao(alvo.compravelEm, agora);
  const moedaTxt = gema ? 'gemas' : 'ouro';

  const comprar = (conta) => {
    if (confirmando !== conta.slot) { setConfirmando(conta.slot); setMsg(null); return; }   // 1º clique pede confirmação
    setOcupado(true);
    setConfirmando(null);
    setMsg({ tipo: 'espera', texto: `Comprando na ${conta.name}…` });
    comprarAnuncio(conta.slot, { id: alvo.anuncioId, qtd: qtdOk, preco: alvo.preco, moeda: alvo.moeda })
      .then((r) => setMsg(r.semConfirmacao
        ? { tipo: 'aviso', texto: `Pedido enviado na ${conta.name}, mas o jogo não confirmou. Confira o saldo e o inventário da conta para saber se comprou.` }
        : { tipo: 'ok', texto: `Compra confirmada na ${conta.name}.` }))
      .catch((err) => setMsg({ tipo: 'erro', texto: err.message }))
      .finally(() => setOcupado(false));
  };

  const configurarSniper = (conta) => {
    const max = Math.floor(Number(teto));
    if (!(max > 0)) { setMsg({ tipo: 'erro', texto: 'Informe um preço máximo maior que zero.' }); return; }
    const regra = alvo.tipo === 'pokemon'
      ? { tipo: 'pokemon', alvoNome: alvo.nome, alvoId: alvo.speciesId ?? null }
      : { tipo: 'item', alvoNome: alvo.nome, alvoId: alvo.itemId };
    adicionarRegra(conta.slot, {
      ...regra,
      maxOuro: gema ? 0 : max,
      maxGemas: gema ? max : 0,
      maxQtd: Math.max(1, Math.floor(Number(limite)) || 1),
    });
    setMsg({ tipo: 'ok', texto: `Regra adicionada na ${conta.name}. Ligue o sniper dessa conta no painel do sniper para ela comprar.` });
  };

  const abrir = (conta) => {
    setOcupado(true);
    setMsg({ tipo: 'espera', texto: `Abrindo na ${conta.name}…` });
    abrirAnuncioNoJogo(conta.slot, alvo.anuncioId)
      .then(() => setMsg({ tipo: 'ok', texto: `Aberto no jogo da ${conta.name}.` }))
      .catch((err) => setMsg({ tipo: 'erro', texto: err.message }))
      .finally(() => setOcupado(false));
  };

  const contaConfirmando = contas.find((c) => c.slot === confirmando);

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
              <BotaoConta key={c.slot} conta={c} precisaJogo desabilitar={ocupado} destaque={confirmando === c.slot} onClick={comprar}>
                {confirmando === c.slot ? `Confirmar ${c.name}` : c.name}
              </BotaoConta>
            ))}
          </div>
          {contaConfirmando && (
            <p className="merc__menu-aviso">Comprar {qtdOk > 1 ? `${qtdOk.toLocaleString('pt-BR')} × ` : ''}{alvo.nome} na {contaConfirmando.name} por {fmtPreco(total, gema ? 'orb' : 'gold')} {moedaTxt}? Clique de novo para confirmar.</p>
          )}
        </section>

        <section className="merc__menu-sec">
          <h4>Configurar sniper</h4>
          <div className="merc__menu-linha">
            <label className="merc__menu-campo">
              Preço máx. ({moedaTxt})
              <input className="sniper__input" type="number" min={1} value={teto} onChange={(e) => setTeto(e.target.value)} />
            </label>
            <label className="merc__menu-campo">
              Quantidade
              <input className="sniper__input" type="number" min={1} value={limite} onChange={(e) => setLimite(e.target.value)} />
            </label>
          </div>
          <div className="merc__menu-contas">
            {contas.map((c) => <BotaoConta key={c.slot} conta={c} onClick={configurarSniper} />)}
          </div>
          {alvo.tipo === 'pokemon' && <p className="merc__menu-nota">A regra vale para qualquer {alvo.nome} até esse preço, não só para este anúncio.</p>}
        </section>

        <section className="merc__menu-sec">
          <h4>Abrir no jogo</h4>
          <div className="merc__menu-contas">
            {contas.map((c) => <BotaoConta key={c.slot} conta={c} precisaJogo desabilitar={ocupado} onClick={abrir} />)}
          </div>
        </section>

        {msg && <p className={`merc__menu-msg merc__menu-msg--${msg.tipo}`}>{msg.texto}</p>}
      </div>
    </>
  );
}

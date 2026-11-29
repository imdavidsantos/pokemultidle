import React, { useEffect, useState } from 'react';
import { adicionarRegra, useSniperStatus, INFINITO } from '../../sniper/sniperStore';
import { abrirAnuncioNoJogo, comprarAnuncio } from '../mercadoStore';
import { fmtPreco, textoLiberacao } from '../mercadoUtils';
import '../../../shared/components/ConfirmDialog/ConfirmDialog.css';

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
  const [confirmando, setConfirmando] = useState(null);       // popup de confirmação aberto: { acao: 'comprar' | 'sniper', slot }
  const [teto, setTeto] = useState(String(Math.floor(Number(alvo.preco) || 0)));
  const [limite, setLimite] = useState('1');
  const [infinito, setInfinito] = useState(false);              // sniper sem limite de quantidade
  const [msg, setMsg] = useState(null);                       // { tipo: 'ok' | 'erro' | 'aviso' | 'espera', texto }
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    // captura o Esc antes do painel RMT: com o popup aberto fecha só o popup; senão fecha só o menu
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (confirmando) setConfirmando(null); else onFechar();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onFechar, confirmando]);

  const qtdOk = Math.min(maxQtdAnuncio, Math.max(1, Math.floor(Number(qtd)) || 1));
  const total = (Number(alvo.preco) || 0) * qtdOk;
  const lib = textoLiberacao(alvo.compravelEm, agora);
  const moedaTxt = gema ? 'gemas' : 'ouro';

  const pedirConfirmacao = (conta) => { setConfirmando({ acao: 'comprar', slot: conta.slot }); setMsg(null); };   // abre o popup de confirmação

  const comprar = (conta) => {
    setOcupado(true);
    setConfirmando(null);
    setMsg({ tipo: 'espera', texto: `Comprando na ${conta.name}…` });
    comprarAnuncio(conta.slot, {
      id: alvo.anuncioId, qtd: qtdOk, preco: alvo.preco, moeda: alvo.moeda,
      nome: alvo.nome, tipo: alvo.tipo, itemId: alvo.itemId, compravelEm: alvo.compravelEm,
    })
      .then(() => setMsg({ tipo: 'ok', texto: `Compra confirmada na ${conta.name}.` }))
      // não confirmou: a mensagem diz o motivo (ainda não liberado / outra pessoa comprou / saldo / erro do jogo)
      .catch((err) => setMsg({
        tipo: err.motivo === 'erro' || !err.motivo ? 'erro' : 'aviso',
        texto: `Não comprou na ${conta.name}. ${err.message}`,
      }))
      .finally(() => setOcupado(false));
  };

  // valida e abre o popup de confirmação do sniper
  const pedirConfirmacaoSniper = (conta) => {
    if (!(Math.floor(Number(teto)) > 0)) { setMsg({ tipo: 'erro', texto: 'Informe um preço máximo maior que zero.' }); return; }
    setConfirmando({ acao: 'sniper', slot: conta.slot });
    setMsg(null);
  };

  const configurarSniper = (conta) => {
    const max = Math.floor(Number(teto));
    setConfirmando(null);
    if (!(max > 0)) { setMsg({ tipo: 'erro', texto: 'Informe um preço máximo maior que zero.' }); return; }
    const regra = alvo.tipo === 'pokemon'
      ? { tipo: 'pokemon', alvoNome: alvo.nome, alvoId: alvo.speciesId ?? null }
      : { tipo: 'item', alvoNome: alvo.nome, alvoId: alvo.itemId };
    adicionarRegra(conta.slot, {
      ...regra,
      maxOuro: gema ? 0 : max,
      maxGemas: gema ? max : 0,
      // sem limite: mesmo formato do botão ∞ do painel do sniper (Infinity não sobrevive ao JSON)
      ...(infinito ? { infinito: true, maxQtd: INFINITO } : { infinito: false, maxQtd: Math.max(1, Math.floor(Number(limite)) || 1) }),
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

  const contaConfirmando = confirmando ? contas.find((c) => c.slot === confirmando.slot) : null;
  const ehSniper = confirmando?.acao === 'sniper';
  const tetoOk = Math.floor(Number(teto)) || 0;
  const limiteOk = Math.max(1, Math.floor(Number(limite)) || 1);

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
          <h4>Configurar sniper</h4>
          <div className="merc__menu-linha">
            <label className="merc__menu-campo">
              Preço máx. ({moedaTxt})
              <input className="sniper__input" type="number" min={1} value={teto} onChange={(e) => setTeto(e.target.value)} />
            </label>
            <div className="merc__menu-campo">
              <span>Quantidade</span>
              <div className="merc__menu-qtd">
                <input
                  className="sniper__input" type="number" min={1} aria-label="Quantidade do sniper"
                  value={infinito ? '' : limite} disabled={infinito} placeholder={infinito ? '∞' : ''}
                  onChange={(e) => setLimite(e.target.value)}
                />
                <button
                  type="button"
                  className={`sniper__btn merc__inf ${infinito ? 'is-active' : ''}`}
                  aria-pressed={infinito}
                  onClick={() => setInfinito((v) => !v)}
                  title={infinito ? 'Sem limite de quantidade. Clique para voltar a usar a quantidade.' : 'Clique para comprar sem limite de quantidade, até você desativar a regra.'}
                >
                  ∞
                </button>
              </div>
            </div>
          </div>
          <div className="merc__menu-contas">
            {contas.map((c) => <BotaoConta key={c.slot} conta={c} onClick={pedirConfirmacaoSniper} />)}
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

      {contaConfirmando && (
        <div className="merc__confirma" role="alertdialog" aria-modal="true" aria-label={ehSniper ? 'Confirmar o sniper' : 'Confirmar a compra'}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmando(null); }}>
          <div className="confirm__card">
            <h3 className="confirm__titulo">{ehSniper ? 'Confirmar o sniper' : 'Confirmar a compra'}</h3>
            <div className="confirm__texto">
              {ehSniper
                ? <>Agendar no sniper com preço máximo de <b>{fmtPreco(tetoOk, gema ? 'orb' : 'gold')} {moedaTxt}</b> por unidade?</>
                : <>Confirmar a compra pelo valor <b>{fmtPreco(total, gema ? 'orb' : 'gold')} {moedaTxt}</b>?</>}
              <div className="merc__confirma-det">
                {ehSniper
                  ? (infinito ? `${alvo.nome} · quantidade ilimitada · ${contaConfirmando.name}` : `até ${limiteOk.toLocaleString('pt-BR')} × ${alvo.nome} · ${contaConfirmando.name}`)
                  : `${qtdOk > 1 ? `${qtdOk.toLocaleString('pt-BR')} × ` : ''}${alvo.nome} · ${contaConfirmando.name}`}
              </div>
            </div>
            <div className="confirm__acoes">
              <button type="button" className="confirm__btn" autoFocus onClick={() => setConfirmando(null)}>Cancelar</button>
              <button type="button" className="confirm__btn confirm__btn--primary" onClick={() => (ehSniper ? configurarSniper(contaConfirmando) : comprar(contaConfirmando))}>Confirmar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

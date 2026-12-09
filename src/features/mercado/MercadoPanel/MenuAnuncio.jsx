import React, { useEffect, useState } from 'react';
import { adicionarRegra, useSniperStatus, INFINITO } from '../../sniper/sniperStore';
import { abrirAnuncioNoJogo, abrirDmAnuncio, comprarAnuncio } from '../mercadoStore';
import { fmtPreco, textoLiberacao } from '../mercadoUtils';
import FichaPokemon from './PokeFicha';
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

// Escolha da conta que vai comprar / abrir (popup de Pokémon). Conta sem jogo conectado fica apagada.
function ChipConta({ conta, ativa, onClick }) {
  const status = useSniperStatus(conta.slot);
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

// Menu que abre ao clicar num anúncio (Pokémon ou oferta de item): comprar, configurar sniper ou abrir no jogo, em qualquer conta.
// alvo: { tipo: 'pokemon' | 'item', anuncioId, nome, speciesId?, itemId?, preco, moeda, qtd, compravelEm }
// "Configurar sniper" do popup de Pokémon está escondido por enquanto (o código continua aqui). Mude para true para voltar.
const MOSTRAR_SNIPER_POKE = false;

export default function MenuAnuncio({ alvo, contas, slotInicial, agora, onFechar, onVerNoJogo }) {
  const gema = ehGema(alvo.moeda);
  const maxQtdAnuncio = Math.max(1, Number(alvo.qtd) || 1);
  const [qtd, setQtd] = useState(1);
  const [confirmando, setConfirmando] = useState(null);       // popup de confirmação aberto: { acao: 'comprar' | 'sniper', slot }
  const [teto, setTeto] = useState(String(Math.floor(Number(alvo.preco) || 0)));
  const [tetoAg, setTetoAg] = useState('');                 // preço máximo do agendamento deste anúncio (popup de Pokémon)
  const [limite, setLimite] = useState('1');
  const [infinito, setInfinito] = useState(false);              // sniper sem limite de quantidade
  const [msg, setMsg] = useState(null);                       // { tipo: 'ok' | 'erro' | 'aviso' | 'espera', texto }
  const [ocupado, setOcupado] = useState(false);
  const ehPoke = alvo.tipo === 'pokemon';
  const [escolhendoDm, setEscolhendoDm] = useState(false);     // popup "por qual conta mandar a DM"
  const [slotSel, setSlotSel] = useState(() => (contas.some((c) => c.slot === slotInicial) ? slotInicial : contas[0]?.slot));
  const contaSel = contas.find((c) => c.slot === slotSel) ?? contas[0];
  const statusSel = useSniperStatus(contaSel?.slot);
  const contaPronta = !!statusSel.socket;

  useEffect(() => {
    // captura o Esc antes do painel RMT: com o popup aberto fecha só o popup; senão fecha só o menu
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

  // Agendar a compra DESTE anúncio de Pokémon: regra do sniper presa ao id do anúncio (não vale para outros da mesma espécie).
  // Se o dono editar o preço, o anúncio volta para "adicionados recentemente", o sniper o revê e compra quando liberar e couber no teto.
  const tetoAgOk = Math.floor(Number(tetoAg)) || 0;
  const pedirAgendar = (conta) => {
    if (!(tetoAgOk > 0)) { setMsg({ tipo: 'erro', texto: 'Informe o preço máximo para agendar a compra.' }); return; }
    setConfirmando({ acao: 'agendar', slot: conta.slot });
    setMsg(null);
  };
  const agendarAnuncio = (conta) => {
    setConfirmando(null);
    if (!(tetoAgOk > 0)) { setMsg({ tipo: 'erro', texto: 'Informe o preço máximo para agendar a compra.' }); return; }
    adicionarRegra(conta.slot, {
      tipo: 'pokemon', alvoNome: `${alvo.nome} (anúncio ${alvo.anuncioId})`, alvoId: null, anuncioId: Number(alvo.anuncioId),
      maxOuro: gema ? 0 : tetoAgOk, maxGemas: gema ? tetoAgOk : 0, maxQtd: 1, infinito: false,
    });
    setMsg({ tipo: 'ok', texto: `Agendado na ${conta.name}: compra este ${alvo.nome} se o preço ficar até ${fmtPreco(tetoAgOk, gema ? 'orb' : 'gold')} ${moedaTxt}. Ligue o sniper dessa conta no painel do sniper para ele comprar.` });
  };

  // abre a conversa (DM) com o vendedor no jogo da conta; o painel RMT fecha para a conversa ficar visível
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
        // só o popup de Pokémon fecha o painel RMT, para a ficha do jogo ficar visível (o painel cobria o jogo)
        if (ehPoke) onVerNoJogo?.();
      })
      .catch((err) => setMsg({ tipo: 'erro', texto: err.message }))
      .finally(() => setOcupado(false));
  };

  const contaConfirmando = confirmando ? contas.find((c) => c.slot === confirmando.slot) : null;
  const ehSniper = confirmando?.acao === 'sniper';
  const ehAgendar = confirmando?.acao === 'agendar';
  const tetoOk = Math.floor(Number(teto)) || 0;
  const limiteOk = Math.max(1, Math.floor(Number(limite)) || 1);

  const popupConfirmacao = contaConfirmando && (
    <div className="merc__confirma" role="alertdialog" aria-modal="true" aria-label={ehAgendar ? 'Confirmar o agendamento' : ehSniper ? 'Confirmar o sniper' : 'Confirmar a compra'}
      onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmando(null); }}>
      <div className="confirm__card">
        <h3 className="confirm__titulo">{ehAgendar ? 'Confirmar o agendamento' : ehSniper ? 'Confirmar o sniper' : 'Confirmar a compra'}</h3>
        <div className="confirm__texto">
          {ehAgendar
            ? <>Comprar este anúncio se o preço ficar até <b>{fmtPreco(tetoAgOk, gema ? 'orb' : 'gold')} {moedaTxt}</b>?</>
            : ehSniper
            ? <>Agendar no sniper com preço máximo de <b>{fmtPreco(tetoOk, gema ? 'orb' : 'gold')} {moedaTxt}</b> por unidade?</>
            : <>Confirmar a compra pelo valor <b>{fmtPreco(total, gema ? 'orb' : 'gold')} {moedaTxt}</b>?</>}
          <div className="merc__confirma-det">
            {ehAgendar
              ? `${alvo.nome} · só este anúncio · ${contaConfirmando.name}`
              : ehSniper
              ? (infinito ? `${alvo.nome} · quantidade ilimitada · ${contaConfirmando.name}` : `até ${limiteOk.toLocaleString('pt-BR')} × ${alvo.nome} · ${contaConfirmando.name}`)
              : `${qtdOk > 1 ? `${qtdOk.toLocaleString('pt-BR')} × ` : ''}${alvo.nome} · ${contaConfirmando.name}`}
          </div>
        </div>
        <div className="confirm__acoes">
          <button type="button" className="confirm__btn" autoFocus onClick={() => setConfirmando(null)}>Cancelar</button>
          <button type="button" className="confirm__btn confirm__btn--primary" onClick={() => (ehAgendar ? agendarAnuncio(contaConfirmando) : ehSniper ? configurarSniper(contaConfirmando) : comprar(contaConfirmando))}>Confirmar</button>
        </div>
      </div>
    </div>
  );

  // Pokémon: ficha no corpo; "Comprar" no canto inferior direito.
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

            <div className="merc__menu-agendar">
              <span>Agendar compra deste anúncio</span>
              <div className="merc__menu-agendar-linha">
                <input
                  className="sniper__input" type="number" min={1} aria-label={`Preço máximo (${moedaTxt})`}
                  placeholder={`preço máx. em ${moedaTxt}`} value={tetoAg}
                  onChange={(e) => { setTetoAg(e.target.value); setConfirmando(null); }}
                />
                <button type="button" className="sniper__btn" disabled={!contaSel || ocupado} onClick={() => pedirAgendar(contaSel)}>
                  Agendar{contas.length > 1 && contaSel ? ` em ${contaSel.name}` : ''}
                </button>
              </div>
              <p className="merc__menu-nota">Compra só este anúncio, se o preço dele ficar até esse valor (inclusive o preço de agora). Ligue o sniper da conta no painel do sniper.</p>
            </div>

            {MOSTRAR_SNIPER_POKE && (
            <details className="merc__menu-det">
              <summary>Configurar sniper</summary>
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
                    <button type="button" className={`sniper__btn merc__inf ${infinito ? 'is-active' : ''}`} aria-pressed={infinito} onClick={() => setInfinito((v) => !v)}
                      title={infinito ? 'Sem limite de quantidade. Clique para voltar a usar a quantidade.' : 'Clique para comprar sem limite de quantidade, até você desativar a regra.'}>
                      ∞
                    </button>
                  </div>
                </div>
              </div>
              <button type="button" className="sniper__btn" disabled={!contaSel} onClick={() => pedirConfirmacaoSniper(contaSel)}>Adicionar regra{contas.length > 1 && contaSel ? ` em ${contaSel.name}` : ''}</button>
              <p className="merc__menu-nota">A regra vale para qualquer {alvo.nome} até esse preço, não só para este anúncio.</p>
            </details>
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
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSniperStatus } from '../../sniper/sniperStore';
import { comprarAnuncio } from '../mercadoStore';
import { fmtDecimal, fmtPreco, urlIcone } from '../mercadoUtils';
import '../../../shared/components/ConfirmDialog/ConfirmDialog.css';
import './ComprarQuantidade.css';

const nf = (n) => Number(n).toLocaleString('pt-BR');
const liberado = (l, agora) => !(Number(l.compravelEm) - agora > 0);   // anúncio em carência (compravelEm no futuro) ninguém compra ainda

// Monta a compra como o jogo: junta os anúncios mais baratos (só os já liberados), cada um pelo preço dele.
// Devolve os anúncios usados, os grupos por preço ("10× 7 — 7 anúncios"), o total e quantas unidades existem para comprar.
export function planejarCompra(linhas, qtd, agora, excluir) {
  const disp = (linhas || [])
    .filter((l) => Number(l.preco) > 0 && Math.floor(Number(l.qtd)) > 0 && liberado(l, agora) && !(excluir && excluir.has(l.id)))
    .sort((a, b) => Number(a.preco) - Number(b.preco) || Number(a.id) - Number(b.id));
  const disponivel = disp.reduce((s, l) => s + Math.floor(Number(l.qtd)), 0);
  const itens = [];
  const grupos = [];
  let falta = Math.max(0, qtd);
  let total = 0;
  for (const l of disp) {
    if (falta <= 0) break;
    const q = Math.min(falta, Math.floor(Number(l.qtd)));
    const preco = Number(l.preco);
    itens.push({ id: l.id, vendedor: l.vendedor, preco, qtd: q, moeda: l.moeda, compravelEm: l.compravelEm });
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.preco === preco) { ultimo.qtd += q; ultimo.anuncios += 1; } else grupos.push({ preco, qtd: q, anuncios: 1 });
    total += q * preco;
    falta -= q;
  }
  return { itens, grupos, total, disponivel };
}

const Moeda = ({ gema }) => <span className={`merc__moeda ${gema ? 'merc__moeda--gema' : 'merc__moeda--ouro'}`} aria-label={gema ? 'gemas' : 'ouro'} />;

// Tela "Comprar em quantidade" (igual à do jogo): quantidade, preço por faixa, custo total, saldo e saldo após.
// linhas: ofertas do item na moeda escolhida (já filtradas), atualizadas a cada 3 s pelo painel.
export default function ComprarQuantidade({ oferta, linhas, contas, agora, onFechar }) {
  const gema = oferta.moeda === 'orb';
  const moedaTxt = gema ? 'gemas' : 'ouro';
  const [texto, setTexto] = useState('0');
  const [slot, setSlot] = useState(() => contas[0]?.slot);
  const [ver, setVer] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [exec, setExec] = useState(null);   // { comprado, falta, gasto } enquanto compra
  const [msg, setMsg] = useState(null);     // { tipo: 'ok' | 'aviso' | 'erro', texto }
  const [iconeFalhou, setIconeFalhou] = useState(false);
  const ocupado = !!exec;
  const status = useSniperStatus(slot);
  const conta = contas.find((c) => c.slot === slot);

  const linhasRef = useRef(linhas);
  linhasRef.current = linhas;

  const { disponivel } = useMemo(() => planejarCompra(linhas, 0, agora), [linhas, agora]);
  const qtd = Math.min(disponivel, Math.max(0, Math.floor(Number(texto)) || 0));
  const plano = useMemo(() => planejarCompra(linhas, qtd, agora), [linhas, qtd, agora]);
  const mostrarAVenda = disponivel;   // unidades já liberadas na lista de ofertas lida do jogo

  const saldoBruto = status.saldo?.[gema ? 'gemas' : 'gold'];
  const saldo = Number.isFinite(saldoBruto) && saldoBruto >= 0 ? saldoBruto : null;
  const faltaSaldo = saldo !== null && plano.total > saldo;
  const podeComprar = !ocupado && qtd > 0 && !!status.socket && !faltaSaldo;

  useEffect(() => {
    // captura o Esc antes do painel RMT: fecha só este popup (e nunca no meio de uma compra)
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (confirmando) setConfirmando(false); else if (!ocupado) onFechar();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onFechar, confirmando, ocupado]);

  const somar = (n) => setTexto(String(Math.min(disponivel, qtd + n)));

  // Compra anúncio por anúncio (o jogo só aceita uma compra por vez na conta). Se um anúncio sair antes, completa com o
  // próximo, sem nunca passar do preço mais alto do plano mostrado.
  const comprar = async () => {
    setConfirmando(false);
    setMsg(null);
    const teto = Math.max(...plano.itens.map((i) => i.preco));
    let falta = qtd;
    let comprado = 0;
    let gasto = 0;
    let fim = null;
    let errosSeguidos = 0;
    const usados = new Set();
    setExec({ comprado, falta, gasto });
    for (let guarda = 0; falta > 0 && guarda < 80; guarda += 1) {
      const proximo = planejarCompra(linhasRef.current, falta, Date.now(), usados).itens.find((i) => i.preco <= teto);
      if (!proximo) { fim = { tipo: 'acabou' }; break; }
      usados.add(proximo.id);
      try {
        // eslint-disable-next-line no-await-in-loop
        await comprarAnuncio(slot, {
          id: proximo.id, qtd: proximo.qtd, preco: proximo.preco, moeda: proximo.moeda || oferta.moeda,
          nome: oferta.nome, tipo: 'item', itemId: oferta.itemId, compravelEm: proximo.compravelEm,
        });
        comprado += proximo.qtd; gasto += proximo.qtd * proximo.preco; falta -= proximo.qtd; errosSeguidos = 0;
      } catch (err) {
        if (err.motivo === 'saldo') { fim = { tipo: 'saldo', texto: err.message }; break; }
        if (err.motivo === 'erro' || !err.motivo) {
          errosSeguidos += 1;
          if (errosSeguidos >= 3) { fim = { tipo: 'erro', texto: err.message }; break; }
        }
        // 'vendido' / 'liberacao': pula este anúncio e tenta o próximo
      }
      setExec({ comprado, falta, gasto });
    }
    setExec(null);
    const preco = (n) => `${fmtPreco(n, oferta.moeda)} ${moedaTxt}`;
    if (falta <= 0) {
      setMsg({ tipo: 'ok', texto: `Compra confirmada na ${conta?.name}: ${nf(comprado)}× ${oferta.nome} por ${preco(gasto)}.` });
    } else {
      const motivo = fim?.tipo === 'saldo' ? `Saldo insuficiente. ${fim.texto || ''}`
        : fim?.tipo === 'erro' ? `O jogo recusou. ${fim.texto || ''}`
          : 'Os anúncios mais baratos acabaram ou saíram do mercado antes (outra pessoa comprou).';
      setMsg({ tipo: comprado > 0 ? 'aviso' : 'erro', texto: `Comprou ${nf(comprado)} de ${nf(qtd)}${comprado > 0 ? ` por ${preco(gasto)}` : ''} na ${conta?.name}. ${motivo}`.trim() });
    }
  };

  const icone = urlIcone(oferta.icone);

  return (
    <>
      <div className="merc__menu-fundo" onClick={() => { if (!ocupado) onFechar(); }} aria-hidden="true" />
      <div className="merc__menu cq" role="dialog" aria-label={`Comprar ${oferta.nome} em quantidade`}>
        <div className="cq__topo">
          <b>Comprar em quantidade</b>
          <button className="sniper__fechar" onClick={onFechar} disabled={ocupado} aria-label="Fechar">✕</button>
        </div>

        <div className="cq__vitrine">
          <div className="cq__toldo" aria-hidden="true" />
          <span className="cq__selo">{nf(mostrarAVenda)} à venda</span>
          <div className="cq__preco-un"><Moeda gema={gema} /> {fmtPreco(plano.grupos[0]?.preco ?? linhas.find((l) => liberado(l, agora))?.preco, oferta.moeda)} <small>/un.</small></div>
          <div className="cq__item">
            {icone && !iconeFalhou && <img src={icone} alt="" draggable={false} onError={() => setIconeFalhou(true)} />}
            <b>{oferta.nome}</b>
            <span>pago em {gema ? 'Gemas' : 'Ouro'}</span>
          </div>
        </div>

        <p className="cq__dica">Digite quantas você quer: junta os anúncios mais baratos, cada um pelo preço dele, e mostra o total antes de comprar.</p>

        <div className="cq__campo-rot"><span>Quantas você quer?</span><span>{nf(mostrarAVenda)} à venda</span></div>
        <input
          className="sniper__input cq__qtd" inputMode="numeric" aria-label="Quantidade" value={texto} disabled={ocupado}
          onChange={(e) => setTexto(e.target.value.replace(/\D/g, '').slice(0, 7))}
          onBlur={() => setTexto(String(qtd))}
        />
        <div className="cq__atalhos">
          {[10, 100, 1000].map((n) => <button key={n} type="button" className="sniper__btn" disabled={ocupado} onClick={() => somar(n)}>+{nf(n)}</button>)}
          <button type="button" className="sniper__btn" disabled={ocupado} onClick={() => setTexto(String(disponivel))}>Tudo</button>
        </div>

        <div className="cq__grupos" aria-label="Unidades por preço">
          {plano.grupos.length === 0 && <span className="cq__vazio">{disponivel === 0 ? 'Nenhum anúncio liberado para compra agora.' : 'Digite uma quantidade.'}</span>}
          {plano.grupos.map((g) => (
            <div key={g.preco} className="cq__grupo">
              <b>{nf(g.qtd)}×</b>
              <span><Moeda gema={gema} /> {fmtPreco(g.preco, oferta.moeda)}</span>
              <small>{nf(g.anuncios)} {g.anuncios === 1 ? 'anúncio' : 'anúncios'}</small>
            </div>
          ))}
        </div>

        <button type="button" className="cq__ver" onClick={() => setVer((v) => !v)} aria-expanded={ver} disabled={plano.itens.length === 0}>
          {ver ? '▼' : '▶'} Ver quem ({nf(plano.itens.length)} {plano.itens.length === 1 ? 'anúncio' : 'anúncios'})
        </button>
        {ver && (
          <div className="cq__quem">
            {plano.itens.map((i) => (
              <div key={i.id}><span title={i.vendedor}>{i.vendedor}</span><span>{nf(i.qtd)}×</span><b>{fmtPreco(i.preco, oferta.moeda)}</b></div>
            ))}
          </div>
        )}

        <div className="cq__resumo">
          <div className="cq__custo">
            <Moeda gema={gema} />
            <div><small>CUSTA</small><span>{qtd > 0 ? `média de ${fmtDecimal(plano.total / qtd, 2)} por unidade` : '—'}</span></div>
            <strong>{qtd > 0 ? nf(plano.total) : '—'}</strong>
          </div>
          {contas.length > 1 && (
            <div className="cq__contas" role="radiogroup" aria-label="Conta que compra">
              {contas.map((c) => (
                <button key={c.slot} type="button" role="radio" aria-checked={c.slot === slot} disabled={ocupado}
                  className={`sniper__btn ${c.slot === slot ? 'sniper__btn--primario' : ''}`} onClick={() => setSlot(c.slot)}>{c.name}</button>
              ))}
            </div>
          )}
          <div className="cq__linha"><small>SEU SALDO{conta ? ` · ${conta.name}` : ''}</small><span><Moeda gema={gema} /> {saldo !== null ? nf(saldo) : '—'}</span></div>
          <div className={`cq__linha cq__linha--apos ${faltaSaldo ? 'is-falta' : ''}`}>
            <small>SALDO APÓS</small>
            <span><Moeda gema={gema} /> {saldo !== null && qtd > 0 ? nf(saldo - plano.total) : '—'}</span>
          </div>
        </div>

        <p className="cq__nota">Você paga o preço de cada anúncio, dos mais baratos aos mais caros. Se algum sair antes, o app completa com o próximo até {plano.grupos.length ? fmtPreco(plano.grupos[plano.grupos.length - 1].preco, oferta.moeda) : 'o preço mostrado'} por unidade — e nunca passa do total acima.</p>

        {!status.socket && <p className="merc__menu-msg merc__menu-msg--aviso">Esta conta ainda não está conectada ao jogo.</p>}
        {faltaSaldo && <p className="merc__menu-msg merc__menu-msg--erro">Saldo insuficiente para {nf(qtd)} unidades. Diminua a quantidade.</p>}
        {exec && <p className="merc__menu-msg merc__menu-msg--espera">Comprando… {nf(exec.comprado)} de {nf(qtd)} ({fmtPreco(exec.gasto, oferta.moeda)} gastos)</p>}
        {msg && <p className={`merc__menu-msg merc__menu-msg--${msg.tipo}`}>{msg.texto}</p>}

        <button type="button" className="cq__comprar" disabled={!podeComprar} onClick={() => { setMsg(null); setConfirmando(true); }}>
          {ocupado ? 'Comprando…' : `Comprar ${nf(qtd)}`}
        </button>
      </div>

      {confirmando && (
        <div className="merc__confirma" role="alertdialog" aria-modal="true" aria-label="Confirmar a compra"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmando(false); }}>
          <div className="confirm__card">
            <h3 className="confirm__titulo">Confirmar a compra</h3>
            <div className="confirm__texto">
              Confirmar a compra pelo valor <b>{fmtPreco(plano.total, oferta.moeda)} {moedaTxt}</b>?
              <div className="merc__confirma-det">{nf(qtd)}× {oferta.nome} · {nf(plano.itens.length)} {plano.itens.length === 1 ? 'anúncio' : 'anúncios'} · {conta?.name}</div>
            </div>
            <div className="confirm__acoes">
              <button type="button" className="confirm__btn" autoFocus onClick={() => setConfirmando(false)}>Cancelar</button>
              <button type="button" className="confirm__btn confirm__btn--primary" onClick={comprar}>Confirmar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

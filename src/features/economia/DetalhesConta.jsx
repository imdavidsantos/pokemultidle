import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PLATAFORMAS_BONUS, formatarResta, tiposDoBonus } from './bonus.js';

const num = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR'));

// Os dados só são pedidos com a janela aberta. O inventário é a foto do momento do clique.
const compacto = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 2 });
const curto = (v) => (v == null ? '—' : compacto.format(v));
const falta = (horas) => (horas == null ? '—' : horas > 999 ? 'mais de 999 h' : formatarResta(Math.max(1, horas * 3600000)));
const quando = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const moedaDe = (m) => (/^(orbs?|gemas?|gems)$/i.test(m) ? 'gemas' : 'ouro');

// Vendas ou compras da conta no mercado, uma página por vez (pedida ao jogo ao abrir, ao trocar de lista e de página).
function HistoricoMercado({ slot }) {
  const [tipo, setTipo] = useState('vendas');
  const [pagina, setPagina] = useState(0);
  const [hist, setHist] = useState(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;
    setHist(null);
    Promise.resolve(window.farm?.historico(slot, pagina, tipo))
      .then((r) => { if (ativo) setHist(r || { erro: true }); })
      .catch(() => { if (ativo) setHist({ erro: true }); });
    return () => { ativo = false; };
  }, [slot, tipo, pagina, tentativa]);

  const paginas = hist?.porPagina ? Math.max(1, Math.ceil(hist.total / hist.porPagina)) : null;

  return (
    <div style={{ margin: '16px auto 0', borderTop: '1px solid #3a2d5c' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '14px 0 6px' }}>
        <h4 style={{ margin: 0 }}>{tipo === 'compras' ? 'Compras' : 'Vendas'} no mercado</h4>
        <div style={{ display: 'flex', gap: 3 }}>
          {[['vendas', 'Vendas'], ['compras', 'Compras']].map(([id, rotulo]) => (
            <button key={id} type="button" disabled={tipo === id} onClick={() => { setHist(null); setPagina(0); setTipo(id); }}>{rotulo}</button>
          ))}
        </div>
      </div>
      {!hist && <p>Buscando…</p>}
      {hist?.erro && <p>O jogo não respondeu. <button type="button" onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</button></p>}
      {hist && !hist.erro && (
        <ul>
          {!hist.linhas.length && <li>Nada nesta página.</li>}
          {hist.linhas.map((l) => (
            <li key={l.id}>
              <span>{l.compra ? '🔵 Compra' : '🟢 Venda'} · {quando(l.em)} · {l.descricao}{l.outro ? ` · ${l.compra ? 'de' : 'para'} ${l.outro}` : ''}</span>
              <b title={l.compra ? 'Valor pago' : `Preço ${num(l.bruto)}, taxa ${num(Math.max(0, l.bruto - l.valor))}`}>
                {l.compra ? `−${num(l.bruto || l.valor)}` : `+${num(l.valor)}`} {moedaDe(l.moeda)}
              </b>
            </li>
          ))}
        </ul>
      )}
      <p>
        <button type="button" disabled={pagina === 0 || !hist} onClick={() => setPagina((p) => p - 1)}>Anterior</button>
        {' '}Página {pagina + 1}{paginas ? ` de ${paginas}` : ''}{' '}
        <button type="button" disabled={!paginas || pagina + 1 >= paginas} onClick={() => setPagina((p) => p + 1)}>Próxima</button>
      </p>
    </div>
  );
}

export default function DetalhesConta({ conta }) {
  const { slot, nome, bonus } = conta;
  const [aberto, setAberto] = useState(false);
  const [dados, setDados] = useState(null);

  useEffect(() => {
    if (!aberto) return undefined;
    let ativo = true;
    setDados(null);
    window.farm?.detalhes(slot).then((r) => { if (ativo) setDados(r || { erro: true }); })
      .catch(() => { if (ativo) setDados({ erro: true }); });
    const onKey = (e) => e.key === 'Escape' && setAberto(false);
    window.addEventListener('keydown', onKey);
    return () => { ativo = false; window.removeEventListener('keydown', onKey); };
  }, [aberto, slot]);

  const linha = (rotulo, valor, i) => <li key={`${rotulo}-${i ?? 0}`}><span>{rotulo}</span><b>{num(valor)}</b></li>;
  const texto = (rotulo, valor) => <li key={rotulo}><span>{rotulo}</span><b>{valor}</b></li>;
  const nivel = (n) => (n?.nivel == null ? '—' : `${num(n.nivel)}${n.pct == null ? '' : ` (${n.pct}%)`}`);

  return (
    <>
      <button type="button" className="semjogo__detalhes-btn" onClick={() => setAberto(true)}>Detalhes</button>
      {aberto && createPortal(
        <div className="pontos-centro" onClick={(e) => e.target === e.currentTarget && setAberto(false)}>
          <div className="detalhes" role="dialog" aria-label={`Detalhes de ${nome}`}>
            <header><h3>Detalhes de {nome}</h3><button type="button" onClick={() => setAberto(false)}>Fechar</button></header>
            {!dados && <p>Buscando…</p>}
            {dados?.erro && <p>Não consegui ler os dados desta conta.</p>}
            {dados && !dados.erro && (
              <div className="detalhes__colunas">
                <section>
                <h4>Conta</h4>
                <ul>{linha('Ouro', dados.ouro)}{linha('Gemas', dados.gemas)}{linha('Diamantes', dados.diamonds)}</ul>
                <h4>Bônus da Twitch e da Kick</h4>
                <ul>
                  {PLATAFORMAS_BONUS.flatMap((p) => {
                    const info = bonus?.[p.id];
                    if (!info) return [<li key={p.id}><span>{p.nome}</span><b>aguardando o jogo</b></li>];
                    if (info.vinculado === false && !tiposDoBonus(info).some((t) => t.resta)) return [<li key={p.id}><span>{p.nome}</span><b>conta não vinculada</b></li>];
                    return tiposDoBonus(info).map((t) => (
                      <li key={`${p.id}-${t.id}`}><span>{p.nome} · {t.nome}</span><b className={t.resta ? 'detalhes__on' : 'detalhes__off'}>{t.resta ? `falta ${formatarResta(t.resta)}` : 'desativado'}</b></li>
                    ));
                  })}
                </ul>
                <h4>Progresso</h4>
                <ul>
                  {texto('Hunt', conta.hunt ? conta.hunt.replace(/_/g, ' ') : '—')}
                  {texto('Nível do treinador', nivel(dados.niveis.treinador))}
                  {texto('Próximo nível do treinador', falta(dados.niveis.treinador.horas))}
                  {dados.niveis.pokemon && (
                    <>
                      {texto('Pokémon em campo', `${dados.niveis.pokemon.shiny ? '✨ ' : ''}${dados.niveis.pokemon.nome}`)}
                      {texto('Nível do Pokémon', nivel(dados.niveis.pokemon))}
                      {texto('Próximo nível do Pokémon', falta(dados.niveis.pokemon.horas))}
                    </>
                  )}
                </ul>
                <h4>Ritmo por hora</h4>
                <ul>
                  {texto('XP do Pokémon', curto(conta.xpH))}{texto('XP do treinador', curto(conta.xpTreinadorH))}
                  {linha('Kills', conta.abatesH)}{linha('Capturas', conta.capturasH)}
                </ul>
                <h4>Desde a entrada no Só farm</h4>
                <ul>
                  {texto('XP do Pokémon', curto(dados.sessao.xpPokemon))}{texto('XP do treinador', curto(dados.sessao.xpTreinador))}
                  {linha('Saldo de ouro', dados.sessao.ouro)}
                  {linha('Kills', dados.abates)}{linha('Capturas', dados.capturas)}{linha('Shiny vistos', conta.shiny)}
                  {linha('Pokébolas jogadas', dados.arremessos)}{linha('Poções usadas', dados.pocoesUsadas)}
                </ul>
                </section>
                <section>
                <h4>PvP</h4>
                <ul>
                  {!dados.pvpInfo && <li>O servidor não respondeu ao pedido de histórico e formação.</li>}
                  {!dados.pvp && <li>Sem dados de ranking.</li>}
                  {dados.pvp && (
                    <>
                      <li><span>Ranking</span><b>#{num(dados.pvp.posicao)}</b></li>
                      <li><span>Liga</span><b className="detalhes__liga">{dados.pvp.tierId} {dados.pvp.divisaoNum}</b></li>
                      {linha('Pontos', dados.pvp.pontos)}{linha('Recorde de pontos', dados.pvp.pico)}
                      {linha('Vitórias', dados.pvp.vitorias)}{linha('Derrotas', dados.pvp.derrotas)}
                      {linha('Partidas', dados.pvp.partidas)}
                    </>
                  )}
                </ul>
                {dados.pvpInfo && (
                  <>
                    <h4>Formação em uso</h4>
                    <ul>
                      {!dados.pvpInfo.formacao && <li>Equipe atual não está salva como formação</li>}
                      {dados.pvpInfo.formacao && (
                        <li><span>{dados.pvpInfo.formacao.nome}{dados.pvpInfo.rodizio ? ` (rodízio: ${dados.pvpInfo.rodizio})` : ''}</span><b>{num(dados.pvpInfo.formacao.v)}V / {num(dados.pvpInfo.formacao.d)}D</b></li>
                      )}
                    </ul>
                    <h4>Últimas {dados.pvpInfo.historico.length} partidas: {dados.pvpInfo.historico.filter((h) => h.venci).length} vitórias, {dados.pvpInfo.historico.filter((h) => !h.venci).length} derrotas</h4>
                    <ul>
                      {dados.pvpInfo.historico.map((h, i) => (
                        <li key={i}><span>{h.venci ? '🟢 Vitória' : '🔴 Derrota'} · {h.oponente}</span><b>{h.delta > 0 ? `+${h.delta}` : h.delta}</b></li>
                      ))}
                    </ul>
                  </>
                )}
                <h4>Pokébolas no inventário</h4>
                <ul>{dados.bolas.length ? dados.bolas.map((d, i) => linha(d.nome, d.qtd, i)) : <li>Nenhuma</li>}</ul>
                <h4>Drops</h4>
                <ul>{dados.drops.length ? dados.drops.map((d) => linha(d.nome, d.qtd)) : <li>Nenhum ainda</li>}</ul>
                <h4>Itens no inventário</h4>
                <ul>{dados.inventario.length ? dados.inventario.map((d) => linha(d.nome, d.qtd)) : <li>Nenhum item</li>}</ul>
                </section>
              </div>
            )}
            <HistoricoMercado slot={slot} />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

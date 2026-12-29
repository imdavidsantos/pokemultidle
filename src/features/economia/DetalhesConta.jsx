import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const num = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR'));

// Os dados só são pedidos com a janela aberta. O inventário é a foto do momento do clique.
export default function DetalhesConta({ slot, nome }) {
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
              <>
                <h4>Conta</h4>
                <ul>{linha('Ouro', dados.ouro)}{linha('Gemas', dados.gemas)}{linha('Diamantes', dados.diamonds)}</ul>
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
                <h4>Desde a entrada no Só farm</h4>
                <ul>
                  {linha('Kills', dados.abates)}{linha('Capturas', dados.capturas)}
                  {linha('Pokébolas jogadas', dados.arremessos)}{linha('Poções usadas', dados.pocoesUsadas)}
                </ul>
                <h4>Drops</h4>
                <ul>{dados.drops.length ? dados.drops.map((d) => linha(d.nome, d.qtd)) : <li>Nenhum ainda</li>}</ul>
                <h4>Itens no inventário</h4>
                <ul>{dados.inventario.length ? dados.inventario.map((d) => linha(d.nome, d.qtd)) : <li>Nenhum item</li>}</ul>
              </>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

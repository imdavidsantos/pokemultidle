import React, { useMemo } from 'react';
import { evolucaoFinal } from '../evolucaoFinal';
import { BANDAS_NOTA, faixaNota, fmtDecimal } from '../mercadoUtils';

export const IVS = [['hp', 'HP'], ['atk', 'ATK'], ['def', 'DEF'], ['spAtk', 'SpA'], ['spDef', 'SpD'], ['speed', 'SPD']];

// Nota de 0 a 10 em 10 barrinhas (uma por ponto): as já alcançadas acesas, a atual preenchida até a fração
export function Nota({ nota }) {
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

// Stats do Pokémon na evolução final (mesmo nível, qualidade, potência e IVs)
function GradeStats({ stats, total }) {
  return (
    <div className={total ? 'merc__evo-grade merc__evo-grade--total' : 'merc__evo-grade'}>
      {stats.map((s) => {
        // no "Stats total": passar o mouse mostra o stat na evolução final e nas megas
        const formas = total ? [...(s.evo ? [{ ...s.evo, extra: false }] : []), ...(s.megas || []).map((m) => ({ ...m, extra: true }))] : [];
        return (
          <div key={s.chave} className={formas.length ? 'merc__evo-stat merc__evo-stat--hov' : 'merc__evo-stat'} tabIndex={formas.length ? 0 : undefined}>
            <i>{s.rot}</i>
            <b>{s.valor.toLocaleString('pt-BR')}</b>
            {formas.length > 0 && (
              <div className="merc__evo-dica" role="tooltip">
                <i>{s.rot}</i>
                {formas.map((m) => (
                  <div key={m.nome} className={m.extra ? 'merc__evo-dica-linha merc__evo-dica-linha--mega' : 'merc__evo-dica-linha'} title={m.nome}>
                    <span>{m.curto || m.nome}</span>
                    <b>{m.valor.toLocaleString('pt-BR')}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function EvoFinal({ f }) {
  const evo = useMemo(() => evolucaoFinal(f), [f]);
  if (!evo) return null;
  return (
    <div className="merc__evo-blocos">
      {evo.atuais && (
        <div className="merc__evo merc__evo--total">
          <div className="merc__evo-topo">
            <span className="merc__evo-titulo">Stats total</span>
            <small title="Stats reais do Pokémon no nível atual">Nv {evo.nivel.toLocaleString('pt-BR')}</small>
          </div>
          <GradeStats stats={evo.atuais} total />
        </div>
      )}
      <div className="merc__evo">
        <div className="merc__evo-topo">
          <span className="merc__evo-titulo">{evo.jaFinal ? 'Stat base final (já na forma final)' : `Stat base final: ${evo.nomeFinal}`}</span>
          {!evo.jaFinal && <small title="Caminho de evolução">{evo.caminho.join(' → ')}</small>}
        </div>
        <GradeStats stats={evo.stats} />
      </div>
      {evo.megas.map((m) => (
        <div key={m.nome} className={evo.atuais && evo.megas.length === 1 ? 'merc__evo merc__evo--mega-unica' : 'merc__evo'}>
          <div className="merc__evo-topo"><span className="merc__evo-titulo merc__evo-titulo--mega">{m.nome}</span></div>
          <GradeStats stats={m.stats} />
        </div>
      ))}
    </div>
  );
}

// Caixas de potência, qualidade e IV somado, com as cores de raridade do jogo: cinza, verde, azul, roxo e dourado (faixa 0 a 4).
// Qualidade: cortes tirados das fichas do jogo (Q 1,095 cinza; 1,103 verde; 1,308 azul; 1,533 roxo; 1,711 dourado; 1,269 e 1,479 não passam para a faixa de cima).
// IV somado: 98 cinza; 99 verde; 133 verde / 136 azul; 160 azul / 169 roxo. O corte do dourado (IV) não apareceu nos prints, ajuste aqui se precisar.
const CORTES_QUALIDADE = [1.1, 1.3, 1.5, 1.7];
const CORTES_IV = [99, 135, 164, 180];
const faixaPorCortes = (valor, cortes) => cortes.filter((c) => valor >= c).length;
// potência: P1 cinza, P2 verde, P3 azul, P4 roxo, P5 dourado
const faixaPotencia = (p) => Math.max(0, Math.min(4, Math.round(Number(p)) - 1));

function CaixaStat({ rotulo, faixa, children }) {
  return (
    <div className={`merc__caixa merc__caixa--f${faixa}`}>
      <i>{rotulo}</i>
      <b>{children}</b>
    </div>
  );
}

// Ficha do Pokémon no popup do anúncio: nível, nota, tipos, caixas (potência, qualidade, IV somado) e IVs.
// f = { nivel, pot, nota, ivs: [[rotulo, valor]], ivTotal, quality, tipos: [] }
export default function FichaPokemon({ f }) {
  if (!f) return null;
  return (
    <div className="merc__ficha">
      <div className="merc__ficha-linha">
        {f.nivel != null && <span className="merc__chip">Nv {Number(f.nivel).toLocaleString('pt-BR')}</span>}
        {f.nota != null && <Nota nota={f.nota} />}
        {f.tipos?.length > 0 && (
          <span className="merc__tipos">
            {f.tipos.map((t) => <span key={t} className={`merc__tipo merc__tipo--${t.toLowerCase()}`}>{t}</span>)}
          </span>
        )}
      </div>
      {(f.pot != null || f.quality != null || f.ivTotal != null) && (
        <div className="merc__ficha-caixas">
          {f.pot != null && <CaixaStat rotulo="Potência" faixa={faixaPotencia(f.pot)}>P{f.pot}</CaixaStat>}
          {f.quality != null && <CaixaStat rotulo="Qualidade" faixa={faixaPorCortes(Number(f.quality), CORTES_QUALIDADE)}>{fmtDecimal(f.quality)}</CaixaStat>}
          {f.ivTotal != null && <CaixaStat rotulo="IV somado" faixa={faixaPorCortes(Number(f.ivTotal), CORTES_IV)}>{f.ivTotal}<small>/192</small></CaixaStat>}
        </div>
      )}
      {f.ivs?.length > 0 && (
        <div className="merc__ficha-ivs">
          {f.ivs.map(([rot, v]) => (
            <span key={rot} className={Number(v) < 16 ? 'merc__iv merc__iv--baixo' : 'merc__iv merc__iv--alto'}><i>{rot}</i><b className="merc__iv-n">{v}</b></span>
          ))}
        </div>
      )}
      <EvoFinal f={f} />
    </div>
  );
}
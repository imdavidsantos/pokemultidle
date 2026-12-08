import React, { useMemo } from 'react';
import { evolucaoFinal } from '../evolucaoFinal';
import { BANDAS_NOTA, corPotencia, faixaNota, fmtDecimal } from '../mercadoUtils';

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
function GradeStats({ stats }) {
  return (
    <div className="merc__evo-grade">
      {stats.map((s) => (
        <div key={s.chave} className="merc__evo-stat">
          <i>{s.rot}</i>
          <b>{s.valor.toLocaleString('pt-BR')}</b>
        </div>
      ))}
    </div>
  );
}

function EvoFinal({ f }) {
  const evo = useMemo(() => evolucaoFinal(f), [f]);
  if (!evo) return null;
  return (
    <div className="merc__evo">
      <div className="merc__evo-topo">
        <span className="merc__evo-titulo">{evo.jaFinal ? 'Stat base final (já na forma final)' : `Stat base final: ${evo.nomeFinal}`}</span>
        {!evo.jaFinal && <small title="Caminho de evolução">{evo.caminho.join(' → ')}</small>}
      </div>
      <GradeStats stats={evo.stats} />
      {evo.megas.map((m) => (
        <React.Fragment key={m.nome}>
          <div className="merc__evo-topo"><span className="merc__evo-titulo merc__evo-titulo--mega">{m.nome}</span></div>
          <GradeStats stats={m.stats} />
        </React.Fragment>
      ))}
    </div>
  );
}

// Ficha do Pokémon no popup do anúncio: nível, potência, nota, IVs, IV total, quality e tipos.
// f = { nivel, pot, nota, ivs: [[rotulo, valor]], ivTotal, quality, tipos: [] }
export default function FichaPokemon({ f }) {
  if (!f) return null;
  return (
    <div className="merc__ficha">
      <div className="merc__ficha-linha">
        {f.nivel != null && <span className="merc__chip">Nv {Number(f.nivel).toLocaleString('pt-BR')}</span>}
        {f.pot != null && <span className="merc__pot" style={{ '--cp': corPotencia(f.pot) }}>P{f.pot}</span>}
        {f.nota != null && <Nota nota={f.nota} />}
        {f.tipos?.length > 0 && (
          <span className="merc__tipos">
            {f.tipos.map((t) => <span key={t} className={`merc__tipo merc__tipo--${t.toLowerCase()}`}>{t}</span>)}
          </span>
        )}
      </div>
      {f.ivs?.length > 0 && (
        <div className="merc__ficha-ivs">
          {f.ivs.map(([rot, v]) => (
            <span key={rot} className="merc__iv"><i>{rot}</i><b className={Number(v) < 16 ? 'merc__iv-n merc__iv-n--baixo' : 'merc__iv-n merc__iv-n--alto'}>{v}</b></span>
          ))}
        </div>
      )}
      {(f.ivTotal != null || f.quality != null) && (
        <div className="merc__ficha-linha merc__poke-det">
          {f.ivTotal != null && <span className="merc__poke-dest"><i>IV total</i>{f.ivTotal}</span>}
          {f.quality != null && <span className="merc__poke-dest"><i>Quality</i>{fmtDecimal(f.quality)}</span>}
        </div>
      )}
      <EvoFinal f={f} />
    </div>
  );
}

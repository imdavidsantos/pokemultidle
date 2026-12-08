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

// Caixas de potência, qualidade e IV somado, como na ficha do jogo: verde quando é bom, cinza quando é baixo.
// Os cortes são estimados a partir das fichas do jogo (P2, Q 1,136 e IV 115 verdes; P1 e Q 1,005 cinza); ajuste aqui se precisar.
const BOM_POT = 2;
const BOM_QUALIDADE = 1.1;
const BOM_IV = 96;

function CaixaStat({ rotulo, bom, children }) {
  return (
    <div className={bom ? 'merc__caixa merc__caixa--bom' : 'merc__caixa'}>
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
          {f.pot != null && <CaixaStat rotulo="Potência" bom={Number(f.pot) >= BOM_POT}>P{f.pot}</CaixaStat>}
          {f.quality != null && <CaixaStat rotulo="Qualidade" bom={Number(f.quality) >= BOM_QUALIDADE}>{fmtDecimal(f.quality)}</CaixaStat>}
          {f.ivTotal != null && <CaixaStat rotulo="IV somado" bom={Number(f.ivTotal) >= BOM_IV}>{f.ivTotal}<small>/192</small></CaixaStat>}
        </div>
      )}
      {f.ivs?.length > 0 && (
        <div className="merc__ficha-ivs">
          {f.ivs.map(([rot, v]) => (
            <span key={rot} className="merc__iv"><i>{rot}</i><b className={Number(v) < 16 ? 'merc__iv-n merc__iv-n--baixo' : 'merc__iv-n merc__iv-n--alto'}>{v}</b></span>
          ))}
        </div>
      )}
      <EvoFinal f={f} />
    </div>
  );
}

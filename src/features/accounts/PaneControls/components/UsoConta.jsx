import React from 'react';
import { formatarCpu, formatarMb, nivelUso, useRecargaAuto, useUsoConta } from '../../recargaAuto';

export default function UsoConta({ slot }) {
  const uso = useUsoConta(slot);
  const { mostrarUso, limiteMb } = useRecargaAuto();
  const visivel = mostrarUso && uso;
  const nivel = visivel ? nivelUso(uso.mb, limiteMb) : 'ok';

  return (
    <span className="controls__uso-area">
      {visivel && (
        <span
          className={`controls__uso controls__uso--${nivel}`}
          title={`Jogo desta conta: ${formatarMb(uso.mb)} de RAM (recarrega em ${formatarMb(limiteMb)})${uso.cpu == null ? '' : ` · CPU ${formatarCpu(uso.cpu)} do PC`}`}
        >
          <span className="controls__uso-ram">RAM {formatarMb(uso.mb)}</span>
          {uso.cpu != null && <span className="controls__uso-cpu">CPU {formatarCpu(uso.cpu)}</span>}
        </span>
      )}
    </span>
  );
}

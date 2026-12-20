import React, { useEffect, useState } from 'react';
import { INTERVALO_USO_MS, INTERVALO_USO_ULTRA_MS, definirEcoUltra, formatarCpu, formatarMb, useRecargaAuto } from '../../features/accounts/recargaAuto';

export default function ConsumoGeral({ eco }) {
  const { mostrarUso } = useRecargaAuto();
  const [uso, setUso] = useState(null);
  const ultra = eco === 'ultra';

  useEffect(() => { definirEcoUltra(ultra); }, [ultra]);

  useEffect(() => {
    const ler = window.pokemultidle?.memoriaTotal;
    if (!mostrarUso || !ler) { setUso(null); return undefined; }
    let cancelado = false;
    const tick = async () => {
      try {
        const r = await ler();
        if (!cancelado) setUso(r?.ok ? r : null);
      } catch { if (!cancelado) setUso(null); }
    };
    tick();
    const timer = setInterval(tick, ultra ? INTERVALO_USO_ULTRA_MS : INTERVALO_USO_MS);
    return () => { cancelado = true; clearInterval(timer); };
  }, [mostrarUso, ultra]);

  if (!mostrarUso || !uso) return null;
  const temCpu = Number.isFinite(uso.cpu);
  return (
    <span
      className="topbar__uso"
      title={`App inteiro (${uso.processos} processos: janela, jogos e GPU): ${formatarMb(uso.mb)} de RAM${temCpu ? ` · CPU ${formatarCpu(uso.cpu)} do PC` : ''}`}
    >
      <span>RAM {formatarMb(uso.mb)}</span>
      {temCpu && <span className="topbar__uso-cpu">CPU {formatarCpu(uso.cpu)}</span>}
    </span>
  );
}

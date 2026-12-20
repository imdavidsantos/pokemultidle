import { useEffect } from 'react';
import { temLojaPendente } from '../sniper/sniperStore';
import { temPedidoPendente } from '../mercado/mercadoStore';
import { INTERVALO_USO_MS, INTERVALO_USO_ULTRA_MS, lerEcoUltra, lerRecargaAuto, limparUso, publicarUso } from './recargaAuto';

// Mede o consumo do jogo de uma conta (RAM/CPU, a cada 5 s) e recarrega a página quando:
//   - ele está carregado há mais horas do que o configurado, ou
//   - o processo dele passou do limite de memória configurado (medido pelo processo principal).
// Cuidados: espera a conta ficar sem compra/anúncio em andamento (no máximo 5 min), nunca recarrega duas
// contas juntas (1 a cada 90 s no app todo) e não repete por memória antes de 15 min depois de carregar.

const TICK_MS = INTERVALO_USO_MS;   // também alimenta o indicador de RAM/CPU de cada conta (no modo ultra economia, só a cada 1 min: ver tick)
const ESPERA_OCIOSO_MS = 5 * 60 * 1000;
const ENTRE_RECARGAS_MS = 90 * 1000;
const MIN_POR_MEMORIA_MS = 15 * 60 * 1000;

let ultimaRecargaEm = 0;   // do app inteiro: escalona as contas

export default function useRecargaAutomatica(slot, webviewRef, ativo, resetKey) {
  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv || !ativo) return undefined;

    let cancelado = false;
    let rodando = false;
    let carregadoEm = Date.now();
    let ultimoTickEm = 0;   // para espaçar as medições (1 min) no modo ultra economia
    let devidoDesde = 0;   // desde quando a recarga está "vencida" mas esperando a conta ficar livre

    const onCarregou = () => { carregadoEm = Date.now(); devidoDesde = 0; };
    wv.addEventListener('dom-ready', onCarregou);

    const tick = async () => {
      if (rodando || cancelado) return;
      if (lerEcoUltra() && Date.now() - ultimoTickEm < INTERVALO_USO_ULTRA_MS) return;   // ultra economia: 1 medição por minuto
      ultimoTickEm = Date.now();
      rodando = true;
      try {
        let id;
        try { id = wv.getWebContentsId(); } catch { return; }   // o jogo ainda não carregou

        let mb = null;
        try {
          const r = await window.pokemultidle?.memoriaWebview?.(id);
          if (r?.ok) { mb = r.mb; publicarUso(slot, mb, Number.isFinite(r.cpu) ? r.cpu : null); }   // cpu null = o processo principal não mandou (app aberto com versão antiga)
        } catch { /* sem a medição: só vale o tempo */ }
        if (cancelado) return;

        const cfg = lerRecargaAuto();
        if (!cfg.ativo) { devidoDesde = 0; return; }

        const agora = Date.now();
        const noAr = agora - carregadoEm;
        const porTempo = noAr >= cfg.horas * 3600 * 1000;
        const porMemoria = mb != null && mb >= cfg.limiteMb && noAr >= MIN_POR_MEMORIA_MS;
        if (!porTempo && !porMemoria) { devidoDesde = 0; return; }

        if (!devidoDesde) devidoDesde = agora;
        const ocupada = temPedidoPendente(slot) || temLojaPendente(slot);
        if (ocupada && agora - devidoDesde < ESPERA_OCIOSO_MS) return;   // espera a compra/anúncio terminar
        if (agora - ultimaRecargaEm < ENTRE_RECARGAS_MS) return;         // outra conta acabou de recarregar

        ultimaRecargaEm = agora;
        carregadoEm = agora;
        devidoDesde = 0;
        console.info(`[recarga-auto] conta ${slot}: recarregando (${porMemoria ? `memória ${mb} MB` : `${Math.round(noAr / 3600000)} h no ar`})`);
        wv.reload();
      } finally {
        rodando = false;
      }
    };

    const timer = setInterval(tick, TICK_MS);
    return () => {
      cancelado = true;
      clearInterval(timer);
      wv.removeEventListener('dom-ready', onCarregou);
      limparUso(slot);
    };
  }, [slot, webviewRef, ativo, resetKey]);
}

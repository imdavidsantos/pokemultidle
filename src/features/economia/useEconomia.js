import { useCallback, useEffect, useRef, useState } from 'react';

// Modo economia: 'off' (normal), 'leve' (telas normais; só liga o modo ultra economia do próprio jogo em todas as contas), 'on' (telas escondidas, fps baixo, sem som) ou 'ultra' (igual ao 'on' + janela oculta na bandeja).
// Sempre começa desligado: não é salvo, para o app nunca abrir escondido.
export default function useEconomia() {
  const [eco, setEcoState] = useState('off');
  const ecoRef = useRef('off');

  const aplicar = useCallback((modo) => {
    ecoRef.current = modo;
    setEcoState(modo);
  }, []);

  const setEco = useCallback(async (modo) => {
    const anterior = ecoRef.current;
    if (modo === anterior) return;

    if (modo === 'ultra') {
      const api = window.economia;
      if (!api) { aplicar('on'); return; }
      aplicar('ultra');
      try {
        const r = await api.ultra(true);
        if (!r?.ok) aplicar('on');
      } catch (err) {
        console.warn('Não consegui ligar o modo ultra economia:', err);
        aplicar('on');
      }
      return;
    }

    if (anterior === 'ultra') {
      try { await window.economia?.ultra(false); } catch (err) { console.warn('Não consegui sair do modo ultra economia:', err); }
    }
    aplicar(modo);
  }, [aplicar]);

  useEffect(() => {
    if (eco !== 'on' && eco !== 'ultra') return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setEco('off'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [eco, setEco]);

  useEffect(() => window.economia?.aoSair?.(() => aplicar('off')), [aplicar]);

  return { eco, setEco };
}

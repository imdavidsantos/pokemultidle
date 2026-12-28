import { useCallback, useEffect, useRef, useState } from 'react';

// Modo economia: 'off' (normal), 'leve' (telas normais; só liga o modo ultra economia do próprio jogo em todas as contas), 'on' (telas escondidas, fps baixo, sem som) ou 'ultra' (igual ao 'on' + janela oculta na bandeja).
// Sempre começa desligado: não é salvo, para o app nunca abrir escondido.
export default function useEconomia() {
  const [eco, setEcoState] = useState('off');
  const ecoRef = useRef('off');
  const [carregando, setCarregando] = useState('');
  const ocupadoRef = useRef(false);
  const tentativaRef = useRef(0);

  const aplicar = useCallback((modo) => {
    ecoRef.current = modo;
    setEcoState(modo);
  }, []);

  const setEco = useCallback(async (pedido) => {
    if (ocupadoRef.current) return;
    const fechar = pedido === 'fechado'; // Sem jogo + fecha a janela
    const modo = fechar ? 'farm' : pedido;
    const anterior = ecoRef.current;
    if (modo === anterior) return;

    if (anterior === 'farm') await window.farm?.parar();

    if (modo === 'farm') {
      const aviso = fechar
        ? 'App fechado: o app encerra por completo e o Node, com um ícone perto do relógio, mantém as contas, a Kick e a Twitch (os miners reiniciam na troca). Para voltar, abra o app de novo.'
        : 'Sem jogo: fecha os jogos e mantém as contas conectadas. Kick e Twitch continuam; RMT e telas não funcionam neste modo.';
      if (!window.confirm(`${aviso}\n\nContinuar?`)) return;
      ocupadoRef.current = true;
      const id = ++tentativaRef.current;
      const cancelado = () => id !== tentativaRef.current;
      try {
        if (anterior === 'ultra') { await window.economia?.ultra(false); aplicar('off'); }
        setCarregando('Lendo o login das contas…');
        const p = await window.farm?.preparar();
        if (cancelado()) return;
        if (!p?.ok) { window.alert(p?.erro || 'Não consegui iniciar o modo Sem jogo.'); return; }
        setCarregando('Fechando os jogos e conectando…');
        aplicar('farm');
        const c = await window.farm.conectar();
        if (cancelado()) return;
        if (!c?.ok) { window.alert(c?.erro || 'Não consegui conectar.'); aplicar('off'); }
        else if (fechar) {
          const r = await window.farm.fecharApp();
          if (!r?.ok) window.alert(r?.erro || 'Não consegui fechar o app.');
        }
      } catch (err) {
        if (cancelado()) return;
        console.warn('Sem jogo:', err);
        aplicar('off');
        window.alert('Não consegui iniciar o modo Sem jogo.');
      } finally {
        if (!cancelado()) {
          ocupadoRef.current = false;
          setCarregando('');
        }
      }
      return;
    }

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

  // Desiste da entrada no Sem jogo: o que ainda responder depois é ignorado.
  const cancelar = useCallback(() => {
    tentativaRef.current += 1;
    ocupadoRef.current = false;
    setCarregando('');
    if (ecoRef.current === 'farm') aplicar('off');
    window.farm?.parar();
  }, [aplicar]);

  useEffect(() => {
    if (!carregando) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') cancelar(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [carregando, cancelar]);

  useEffect(() => {
    if (eco !== 'on' && eco !== 'ultra') return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setEco('off'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [eco, setEco]);

  useEffect(() => window.economia?.aoSair?.(() => aplicar('off')), [aplicar]);

  return { eco, setEco, carregando, cancelar };
}

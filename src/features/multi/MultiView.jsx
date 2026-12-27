import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { MULTI_URL } from '../../config';
import { SCRIPT_BARRA } from './barraMulti';
import { scriptFicha, scriptRaio } from './acoesMulti';
import { scriptLeve } from './ecoMulti';
import { aplicarLimiteFps } from '../accounts/fpsLimit';
import { ECONOMIA_FPS } from '../../config';
import './MultiView.css';
import { registrarEvento } from '../jogo/jogoStore';
import { registrarEnviadorMercado, registrarMercado } from '../mercado/mercadoStore';
import { slotMulti } from './slotMulti';

// Modo Multi: a página oficial do jogo, com sessão própria (o login fica salvo).
// onBarra recebe o estado da barra do jogo (null enquanto ela não existir).
const MultiView = forwardRef(function MultiView({ onBarra, onPainel, eco }, ref) {
  const view = useRef(null);
  const rodar = (codigo) => {
    try { return view.current.executeJavaScript(codigo).catch(() => null); } catch { return Promise.resolve(null); }
  };

  // cliques nos botões extras das barras de conta
  const executar = async ({ acao, n }) => {
    if (acao === 'twitch' || acao === 'kick') { onPainel(acao, n); return; }
    let ok = false;
    try {
      if (acao === 'raio') {
        await view.current.executeJavaScript(scriptRaio(n), true);
      } else {
        const texto = await view.current.executeJavaScript(scriptFicha(n), true);
        if (!texto) throw new Error('Ficha vazia');
        view.current.blur(); window.focus(); // o clique foi no webview: devolve o foco ao app
        await navigator.clipboard.writeText(texto);
      }
      ok = true;
    } catch (err) { console.warn(`Ação "${acao}" falhou:`, err); }
    rodar(`window.__pmm?.avisar(${Number(n)}, ${JSON.stringify(acao)}, ${ok})`);
  };

  // RMT: liga cada quadro do Multi ao mercado, como o GameView faz com cada conta
  useEffect(() => {
    const wv = view.current;
    const remover = [1, 2, 3, 4].map((n) => registrarEnviadorMercado(slotMulti(n), (pedido) => wv.send('pm-mercado', { ...pedido, quadro: n })));
    const onIpc = (e) => {
      const ev = e.args[0];
      if (e.channel !== 'pm-tap' || !ev?.quadro) return;
      const slot = slotMulti(ev.quadro);
      if (ev.tipo === 'instalado') registrarEvento(slot, { tipo: 'preload' }); // o quadro (re)carregou
      registrarEvento(slot, ev);
      registrarMercado(slot, ev);
    };
    wv.addEventListener('ipc-message', onIpc);
    return () => {
      wv.removeEventListener('ipc-message', onIpc);
      remover.forEach((r) => r());
    };
  }, []);

  useImperativeHandle(ref, () => ({
    clicar: (id) => rodar(`window.__pmm?.clicar(${JSON.stringify(id)})`),
  }));

  useEffect(() => {
    let vivo = true;
    const sincronizar = async () => {
      await rodar(SCRIPT_BARRA);
      const estado = await rodar('window.__pmm?.estado() ?? null');
      if (vivo) onBarra(estado);
      for (const p of (await rodar('window.__pmm?.pedidos() ?? []')) || []) executar(p);
    };
    const timer = setInterval(sincronizar, 700);
    return () => { vivo = false; clearInterval(timer); onBarra(null); };
  }, [onBarra]);

  // Ligado e Ultra: esconde a tela, limita o fps e tira o som
  const escondido = eco === 'on' || eco === 'ultra';
  useEffect(() => {
    const wv = view.current;
    const aplicar = () => {
      try { aplicarLimiteFps(wv, escondido ? ECONOMIA_FPS : 0); wv.setAudioMuted(escondido); } catch { /* ainda carregando */ }
    };
    aplicar();
    wv.addEventListener('dom-ready', aplicar);
    return () => wv.removeEventListener('dom-ready', aplicar);
  }, [escondido]);

  // Leve: repete a cada 5 s para pegar as contas que logarem depois
  useEffect(() => {
    let ocupado = false;
    const tentar = async () => {
      if (ocupado) return;
      ocupado = true;
      await rodar(scriptLeve(eco === 'leve'));
      ocupado = false;
    };
    tentar();
    const timer = setInterval(tentar, 5000);
    return () => clearInterval(timer);
  }, [eco]);

  return (
    <main className="multi">
      <webview ref={view} preload={window.pokemultidle?.webviewPreload} allowpopups="true" className="multi__webview" style={escondido ? { visibility: 'hidden' } : undefined} src={MULTI_URL} partition="persist:pokemultidle-multi" />
    </main>
  );
});

export default MultiView;

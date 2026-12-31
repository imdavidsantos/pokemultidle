import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { MULTI_URL } from '../../config';
import { SCRIPT_BARRA } from './barraMulti';
import { scriptFicha, scriptRaio } from './acoesMulti';
import { scriptLeve } from './ecoMulti';
import { aplicarLimiteFps } from '../accounts/fpsLimit';
import { ECONOMIA_FPS } from '../../config';
import './MultiView.css';
import preloadJogo from '../../../electron/webview-preload.js?raw';
import { registrarEvento } from '../jogo/jogoStore';
import { registrarEnviadorMercado, registrarMercado } from '../mercado/mercadoStore';
import { montarLeitor, slotMulti } from './rmtMulti';
import { SCRIPT_BONUS } from './bonusMulti';
import { lerBonus, limparBonus, registrarBonus } from '../jogo/bonusStore';
import { resumoBonus } from '../economia/bonus';
import { atualizarParceirosKick, definirAtualizadorParceirosKick } from '../stream/adapters/kick';
import { atualizarParceirosTwitch, definirAtualizadorParceirosTwitch } from '../stream/adapters/twitch';

const ATUALIZAR_PARCEIROS = { kick: atualizarParceirosKick, twitch: atualizarParceirosTwitch };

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
        await window.pokemultidle.copiarTexto(texto);
      }
      ok = true;
    } catch (err) { console.warn(`Ação "${acao}" falhou:`, err); }
    rodar(`window.__pmm?.avisar(${Number(n)}, ${JSON.stringify(acao)}, ${ok})`);
  };

  // o intervalo da barra usa sempre a versão atual de executar, sem reiniciar a cada render
  const executarRef = useRef(executar);
  useEffect(() => { executarRef.current = executar; });

  // RMT: liga o leitor nos quadros desde a abertura do jogo
  useEffect(() => {
    const script = montarLeitor(preloadJogo);
    const remover = [1, 2, 3, 4].map((n) => registrarEnviadorMercado(slotMulti(n),
      (pedido) => rodar(`window.__pmmRmt?.pedir(${n}, ${JSON.stringify(pedido)})`)));
    let ocupado = false;
    const ler = async () => {
      if (ocupado) return;
      ocupado = true;
      let eventos = await rodar('window.__pmmRmt ? window.__pmmRmt.ler() : null');
      if (eventos === null) { await rodar(script); eventos = await rodar('window.__pmmRmt?.ler() ?? null'); }
      for (const ev of eventos || []) {
        const slot = slotMulti(ev.n);
        if (ev.tipo === 'instalado') registrarEvento(slot, { tipo: 'preload' });
        if (ev.tipo === 'conectado' || ev.tipo === 'saldo') registrarEvento(slot, ev);
        registrarMercado(slot, ev);
      }
      ocupado = false;
    };
    ler();
    view.current?.addEventListener('dom-ready', ler);
    const wv = view.current;
    const timer = setInterval(ler, 300);
    return () => { clearInterval(timer); wv?.removeEventListener('dom-ready', ler); remover.forEach((r) => r()); };
  }, []);

  // verificação diária de streamer novo: recarrega o jogo para ele mandar a lista de novo
  useEffect(() => definirAtualizadorParceirosKick(() => { try { view.current?.reload(); } catch { } }), []);
  useEffect(() => definirAtualizadorParceirosTwitch(() => { try { view.current?.reload(); } catch { } }), []);

  useImperativeHandle(ref, () => ({
    clicar: (id) => rodar(`window.__pmm?.clicar(${JSON.stringify(id)})`),
  }));

  useEffect(() => {
    let vivo = true;
    const sincronizar = async () => {
      await rodar(SCRIPT_BARRA);
      const estado = await rodar('window.__pmm?.estado() ?? null');
      if (vivo) onBarra(estado);
      for (const p of (await rodar('window.__pmm?.pedidos() ?? []')) || []) executarRef.current(p);
    };
    const timer = setInterval(sincronizar, 700);
    return () => { vivo = false; clearInterval(timer); onBarra(null); };
  }, [onBarra]);

  useEffect(() => {
    const wv = view.current;
    const instalar = () => { rodar(SCRIPT_BONUS); };
    wv.addEventListener('dom-ready', instalar);
    const timer = setInterval(async () => {
      await rodar(SCRIPT_BONUS);
      for (const ev of (await rodar('window.__pmmBonus?.ler() ?? []')) || []) {
        if (ev.parceiros) ATUALIZAR_PARCEIROS[ev.parceiros.plat]({ oficiais: ev.parceiros.oficiais });
        else if (ev.novo) limparBonus(slotMulti(ev.n));
        else registrarBonus(slotMulti(ev.n), ev.dados);
      }
      const barras = [1, 2, 3, 4].map((n) => [n, resumoBonus(lerBonus(slotMulti(n)))]);
      rodar(`for (const [n, itens] of ${JSON.stringify(barras)}) window.__pmm?.boost(n, itens)`);
    }, 1000);
    return () => {
      clearInterval(timer);
      wv.removeEventListener('dom-ready', instalar);
      [1, 2, 3, 4].forEach((n) => limparBonus(slotMulti(n)));
    };
  }, []);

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
      <webview ref={view} allowpopups="true" className="multi__webview" style={escondido ? { visibility: 'hidden' } : undefined} src={MULTI_URL} partition="persist:pokemultidle-multi" />
    </main>
  );
});

export default MultiView;

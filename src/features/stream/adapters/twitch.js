import { createStreamAutoStart } from '../createStreamAutoStart';
import { createStreamStore, saldoSubiuComAproximacao } from '../createStreamStore';

// Adaptador da Twitch: só o que é específico dela. A lógica comum está em ../stream/createStreamStore.js.
// Config por conta (salva no localStorage) + estado ao vivo vindo do processo principal (window.twitch).
// O token (OPCIONAL: cookie auth-token do twitch.tv, só para ver pontos/resgatar recompensas; o miner não usa) NÃO fica na
// config: vai para o cofre criptografado do processo principal (ver createStreamStore: salvarToken / useTemToken).

export const configPadrao = () => ({
  username: '',
  prioridade: [],
  desativados: [],
  seguidores: false,
  chat: 'ONLINE',
  drops: false,
  moments: true,
  streak: true,
  raid: false,
  assistidos: 2,
});

export const twitch = createStreamStore({
  id: 'twitch',
  nome: 'Twitch',
  reSlug: /^[A-Za-z0-9_]{1,25}$/,
  configPadrao,
  idDoParceiro: (o) => o.slug || o.login,
  saldoSubiu: saldoSubiuComAproximacao,
  temCredencial: (cfg) => !!String(cfg.username).trim(),
  msgSemTokenRecompensas: 'Cole o token da Twitch no painel Twitch (campo opcional) para ver e resgatar recompensas.',
  exigeCanalId: true,
  montarResgate: ({ slug, rec, texto, canalId }) => [
    slug, rec.id, texto, canalId, rec.custo, { titulo: rec.tituloOriginal, prompt: rec.promptOriginal },
  ],
});

export const autoIniciarAtivo = twitch.autoIniciarAtivo;
export const useTwitchAutoIniciar = twitch.useAutoIniciar;
export const definirAutoIniciar = twitch.definirAutoIniciar;
export const useTwitchSaldos = twitch.useSaldos;
export const limparSaldosTwitch = twitch.limparSaldos;
export const twitchDisponivel = twitch.disponivel;
export const useTwitchConfig = twitch.useConfig;
export const useTwitchEstado = twitch.useEstado;
export const useTwitchChecagem = twitch.useChecagem;
export const useTwitchPip = twitch.usePip;
export const salvarTwitch = twitch.salvar;
export const useTwitchParceiros = twitch.useParceiros;
export const streamersDaConta = twitch.streamersDaConta;
export const prioridadeDaConta = twitch.prioridadeDaConta;
export const alternarStreamerTwitch = twitch.alternarStreamer;
export const definirTodosTwitch = twitch.definirTodos;
export const alternarPrioridadeTwitch = twitch.alternarPrioridade;
export const moverPrioridadeTwitch = twitch.moverPrioridade;
export const atualizarParceirosTwitch = twitch.atualizarParceiros;
export const definirAtualizadorParceirosTwitch = twitch.definirAtualizadorParceiros;
export const iniciarVerificacaoParceirosTwitch = twitch.iniciarVerificacaoParceiros;
export const iniciarPonteTwitch = twitch.iniciarPonte;
export const checarTwitch = twitch.checar;
export const instalarTwitch = twitch.instalar;
export const iniciarTwitch = twitch.iniciar;
export const pararTwitch = twitch.parar;
export const pararTodasTwitch = twitch.pararTodas;
export const iniciarTodasTwitch = twitch.iniciarTodas;
export const iniciarAutomaticoTwitch = twitch.iniciarAutomatico;
export const useTwitchPontosStatus = twitch.usePontosStatus;
export const buscarPontosTwitch = twitch.buscarPontos;
export const useTwitchRecompensas = twitch.useRecompensas;
export const buscarRecompensasTwitch = twitch.buscarRecompensas;
export const useTwitchResgate = twitch.useResgate;
export const resgatarTwitch = twitch.resgatar;
export const useTwitchTemToken = twitch.useTemToken;

export const useTwitchAutoStart = createStreamAutoStart(twitch);

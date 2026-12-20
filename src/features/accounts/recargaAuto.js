import { createStore } from '../../shared/createStore';
import { gravarVersionado, lerVersionado } from '../../shared/storage';

// Recarga automática dos jogos: de tempos em tempos (ou quando o jogo de uma conta passa de um limite de memória)
// a página da conta é recarregada. Isso descarta tudo que a página foi acumulando durante horas ligada.
// A config fica salva (versionada) e vale para todas as contas.

const CHAVE = 'pokemultidle-recarga-auto';
const VERSAO = 1;

export const OPCOES_HORAS = [2, 4, 6, 8, 12];
export const OPCOES_LIMITE_MB = [800, 1000, 1500, 2000, 3000];
export const PADRAO = { ativo: true, horas: 6, limiteMb: 1500, mostrarUso: true };   // mostrarUso: RAM/CPU no topo de cada conta

const escolher = (valor, opcoes, padrao) => (opcoes.includes(Number(valor)) ? Number(valor) : padrao);

function carregar() {
  const salvo = lerVersionado(CHAVE, { versao: VERSAO, padrao: null });
  if (!salvo || typeof salvo !== 'object') return { ...PADRAO };
  return {
    ativo: salvo.ativo !== false,
    horas: escolher(salvo.horas, OPCOES_HORAS, PADRAO.horas),
    limiteMb: escolher(salvo.limiteMb, OPCOES_LIMITE_MB, PADRAO.limiteMb),
    mostrarUso: salvo.mostrarUso !== false,
  };
}

const store = createStore(carregar());

export const useRecargaAuto = () => store.use();
export const lerRecargaAuto = () => store.get();
export function definirRecargaAuto(patch) {
  const novo = { ...store.get(), ...patch };
  store.set(novo);
  gravarVersionado(CHAVE, VERSAO, novo);
}

// Último consumo medido de cada jogo ({ mb, cpu } por conta), só em memória: o indicador de cada conta e o menu de configurações mostram.
const uso = createStore({});
export const useUsoContas = () => uso.use();
export const useUsoConta = (slot) => uso.use((u) => u[slot] ?? null);
export const publicarUso = (slot, mb, cpu) => uso.set((u) => (u[slot]?.mb === mb && u[slot]?.cpu === cpu ? u : { ...u, [slot]: { mb, cpu } }));
export const limparUso = (slot) => uso.set((u) => {
  if (!(slot in u)) return u;
  const { [slot]: _fora, ...resto } = u;
  return resto;
});

// Modo ULTRA economia ligado? Nele a medição de consumo (RAM/CPU) cai de 5 s para 1 min: ninguém está olhando a janela.
// Quem sabe o modo (TopBar/ConsumoGeral) publica aqui; os medidores só leem.
export const INTERVALO_USO_MS = 5 * 1000;
export const INTERVALO_USO_ULTRA_MS = 60 * 1000;
const ecoUltra = createStore(false);
export const useEcoUltra = () => ecoUltra.use();
export const lerEcoUltra = () => ecoUltra.get();
export const definirEcoUltra = (ligado) => ecoUltra.set(!!ligado);

// ---- formatação e nível de alerta (usados pelo indicador de cada conta e pelo menu de configurações) ----
export const formatarMb = (mb) => (mb >= 1000 ? `${(mb / 1000).toFixed(1).replace('.', ',')} GB` : `${mb} MB`);
export const formatarCpu = (cpu) => (Number.isFinite(cpu) ? `${cpu < 10 ? cpu.toFixed(1).replace('.', ',') : Math.round(cpu)}%` : '–');
// 'ok' | 'alto' (perto do limite de recarga) | 'critico' (passou do limite)
export const nivelUso = (mb, limiteMb) => (mb >= limiteMb ? 'critico' : mb >= limiteMb * 0.75 ? 'alto' : 'ok');

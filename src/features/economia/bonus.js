export const PLATAFORMAS_BONUS = [{ id: 'twitch', nome: 'Twitch' }, { id: 'kick', nome: 'Kick' }];
const TIPOS = [{ id: 'xp', nome: 'XP' }, { id: 'captura', nome: 'Captura' }, { id: 'shiny', nome: 'Shiny' }];

// Todos os tipos de uma plataforma, com o tempo que falta (0 = desligado).
export const tiposDoBonus = (info, agora = Date.now()) => TIPOS.map((t) => ({ ...t, resta: Math.max(0, (info?.fim?.[t.id] || 0) - agora) }));

export function formatarResta(ms) {
  const min = Math.ceil(ms / 60000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

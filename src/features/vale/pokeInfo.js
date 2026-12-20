const BONUS_POT = [0, 0.05, 0.10, 0.25, 1];
const RARIDADES_LENDARIAS = new Set(['LEGENDARY', 'MYTHIC']);
const PODER_MAX_GOLPE = 500;

const ICONE = { ok: '✅', warn: '⚠️', no: '❌' };

const VEREDITO = {
  bom:   { icone: '🟢', titulo: 'NASCEU BOM',          sub: 'vale usar no time' },
  medio: { icone: '🟡', titulo: 'USÁVEL COM RESSALVA', sub: 'funciona, mas tem ponto fraco' },
  ruim:  { icone: '🔴', titulo: 'FRACO',               sub: 'guarda pra troca ou espera um melhor' },
};

const norm = (s) => String(s).trim().toLowerCase();

export {BONUS_POT, RARIDADES_LENDARIAS, PODER_MAX_GOLPE, ICONE, VEREDITO, norm}

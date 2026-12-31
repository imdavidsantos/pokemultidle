import especiesNota from './especiesNota.json';
import { norm } from '../vale/pokeInfo.js';

const limpar = (nome) => norm(String(nome || '').replace(/^\s*(shiny|★)\s*/i, ''));

export function filtroFamilia(busca) {
  const texto = String(busca || '').trim();
  if (!/^\+|\+$/.test(texto)) return null;
  const q = norm(texto.replace(/^\++|\++$/g, '').trim());
  if (!q) return null;

  const todas = Object.entries(especiesNota).map(([id, e]) => ({ id: Number(id), ...e }));
  const exatas = todas.filter((e) => norm(e.n) === q);
  const achadas = exatas.length ? exatas : todas.filter((e) => norm(e.n).includes(q));

  const ids = new Set();
  const juntar = (id) => {
    const e = especiesNota[id];
    if (!e) return;
    ids.add(Number(id));
    (e.f || []).forEach((x) => ids.add(Number(x)));
  };
  // formas anteriores = quem alcança a achada; juntando as delas entram também os ramos (Eevee)
  for (const e of achadas) {
    juntar(e.id);
    todas.filter((x) => (x.f || []).includes(e.id)).forEach((x) => juntar(x.id));
  }

  const nomes = new Set([...ids].map((id) => especiesNota[id]).filter(Boolean).map((e) => norm(e.n)));
  return (nome) => nomes.has(limpar(nome));
}

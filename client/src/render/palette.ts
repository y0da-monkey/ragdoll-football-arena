/** The game's colours. Everything on screen should come from here. */
export const COLORS = {
  mat: '#1d7f62',
  matLine: '#3fa987',
  ink: '#2a1838',
  dusk: '#5b2f73',
  duskGlow: '#c0598f',
  thread: '#fff6e6',
  tape: '#ffc928',
  wood: '#e3ad63',
  woodDark: '#b9793a',
  table: '#8a4f35',
  gold: '#f2b134',
};

/** Home = the Buttons, away = the Bobbins. Orange-red and blue stay distinct for colour-blind players. */
export const TEAMS = [
  { name: 'Buttons', color: '#ff5136', dark: '#c22a17', light: '#ff9a7f' },
  { name: 'Bobbins', color: '#2f62ff', dark: '#1a3cc0', light: '#8fb0ff' },
] as const;

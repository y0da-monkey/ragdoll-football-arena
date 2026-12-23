/** The eight dolls. Every player in a match gets a different one. */
export type Hair = 'mop' | 'puff' | 'plaits' | 'threads' | 'thimble' | 'mohawk' | 'fringe' | 'beanie';

export interface Look {
  name: string;
  skin: string;
  hair: Hair;
  hairColor: string;
  accent: string;
  boots: string;
  /** Tilt of the eyebrows: positive is fierce, negative is worried. */
  brow: number;
  /** Curve of the mouth: positive smiles. */
  smile: number;
}

export const LOOKS: Look[] = [
  { name: 'Toggle', skin: '#f0c79a', hair: 'mop', hairColor: '#e2572b', accent: '#ffd76a', boots: '#ffc928', brow: 0.15, smile: 0.09 },
  { name: 'Tassel', skin: '#7d4a30', hair: 'puff', hairColor: '#42253b', accent: '#ffc928', boots: '#ff7ab8', brow: -0.1, smile: 0.1 },
  { name: 'Pleat', skin: '#cf9460', hair: 'plaits', hairColor: '#4a2436', accent: '#7fe0c2', boots: '#7fe0c2', brow: 0.35, smile: 0.03 },
  { name: 'Moth', skin: '#c4a4ea', hair: 'threads', hairColor: '#5b2f73', accent: '#ff9bd0', boots: '#fff6e6', brow: -0.4, smile: -0.06 },
  { name: 'Thimble', skin: '#e3a57c', hair: 'thimble', hairColor: '#b9c1d9', accent: '#8d97b8', boots: '#c79bff', brow: 0.45, smile: -0.04 },
  { name: 'Bramble', skin: '#54321f', hair: 'mohawk', hairColor: '#8be04e', accent: '#ff7ab8', boots: '#8be04e', brow: 0.4, smile: 0.08 },
  { name: 'Fray', skin: '#f6d9bd', hair: 'fringe', hairColor: '#f4cf5d', accent: '#ff9a7f', boots: '#2a1838', brow: 0, smile: 0.05 },
  { name: 'Nub', skin: '#a9693f', hair: 'beanie', hairColor: '#ff7ab8', accent: '#fff6e6', boots: '#ff9f43', brow: -0.2, smile: 0.12 },
];

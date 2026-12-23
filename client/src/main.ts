import { loadPhysics } from '../../shared/sim/physics.ts';
import { App } from './App.ts';

const canvas = document.querySelector('canvas')!;
const loading = document.querySelector<HTMLElement>('#loading')!;

try {
  const fonts = ['400 40px "Bagel Fat One"', '500 40px "Barlow Semi Condensed"', '700 40px "Barlow Semi Condensed"'];
  await Promise.all([loadPhysics(), ...fonts.map((f) => document.fonts.load(f))]);
  const app = new App(canvas, document.querySelector('#ui')!);
  Object.assign(window, { app });
  loading.remove();
} catch (error) {
  console.error(error);
  loading.textContent = 'The game could not start. It needs a browser with WebGL 2, such as a recent Chrome, Edge, Firefox or Safari.';
}

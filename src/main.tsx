import { createRoot } from 'react-dom/client';
import { Game } from './app/game';
import { App } from './ui/App';
import './ui/style.css';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const game = new Game(canvas);
(window as unknown as { game: Game }).game = game;
createRoot(document.getElementById('ui')!).render(<App game={game} />);
(window as unknown as { __ready: boolean }).__ready = true;

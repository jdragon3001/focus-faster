import { createRoot } from 'react-dom/client';
import { Overlay } from './Overlay';
import { initStore } from '../lib/store';
import { initTheme, initThemeSync } from '../lib/theme';
import '../styles.css';

initThemeSync();
initTheme();
initStore().then(() => {
  createRoot(document.getElementById('root')!).render(<Overlay />);
});

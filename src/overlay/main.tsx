import { createRoot } from 'react-dom/client';
import { Overlay } from './Overlay';
import { initStore } from '../lib/store';
import '../styles.css';

initStore().then(() => {
  createRoot(document.getElementById('root')!).render(<Overlay />);
});

import { createRoot } from 'react-dom/client';
import { VoiceCommandPill } from './VoiceCommandPill';
import { initTheme, initThemeSync } from '../lib/theme';
import '../styles.css';

initThemeSync();
initTheme();
createRoot(document.getElementById('root')!).render(<VoiceCommandPill />);

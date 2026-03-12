import { createRoot } from 'react-dom/client';
import { Overlay } from './Overlay';
import '../styles.css';

const root = createRoot(document.getElementById('root')!);
root.render(<Overlay />);

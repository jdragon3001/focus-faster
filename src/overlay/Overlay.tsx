import { useEffect } from 'react';
import { useStore } from '../lib/store';
import { ipc } from '../lib/ipc';
import { TaskOverlay } from './TaskOverlay';
import { NewTaskMode } from './NewTaskMode';
import { SineWave } from './SineWave';

export function Overlay() {
  const overlayMode = useStore((s) => s.overlayMode);
  const isRecording = useStore((s) => s.isRecording);

  // Save position when overlay hides (captures any drag movement)
  useEffect(() => {
    if (overlayMode === 'hidden') {
      ipc.saveOverlayPosition({ x: window.screenX, y: window.screenY });
    }
  }, [overlayMode]);

  // Esc to dismiss (stop recording first if needed)
  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isRecording) {
          await ipc.setRecording(false);
          try {
            const { stopRecording } = await import('../lib/audio');
            await stopRecording();
          } catch { /* ignore */ }
        }
        ipc.setOverlayMode('hidden');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRecording]);

  if (overlayMode === 'hidden') {
    return null;
  }

  return (
    <div
      className="select-none"
      style={{
        position: 'relative',
        WebkitAppRegion: 'drag',
        background: 'rgba(10, 10, 12, 0.72)',
        backdropFilter: 'blur(40px)',
        WebkitBackdropFilter: 'blur(40px)',
        borderRadius: '14px',
        border: '1px solid rgba(255, 255, 255, 0.06)',
        boxShadow: '0 24px 48px -12px rgba(0, 0, 0, 0.6)',
        minWidth: '300px',
        maxWidth: '380px',
        overflow: 'hidden',
      } as React.CSSProperties}
    >
      <div style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        <SineWave isActive={isRecording} />
        {overlayMode === 'task' && <TaskOverlay />}
        {overlayMode === 'new-task' && <NewTaskMode />}
      </div>
    </div>
  );
}

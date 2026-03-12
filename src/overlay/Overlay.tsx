import { useEffect, useRef, useCallback } from 'react';
import { useStore } from '../lib/store';
import { ipc } from '../lib/ipc';
import { TaskOverlay } from './TaskOverlay';
import { NewTaskMode } from './NewTaskMode';

export function Overlay() {
  const overlayMode = useStore((s) => s.overlayMode);
  const containerRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0 });

  // Esc to dismiss
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        ipc.setOverlayMode('hidden');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Drag to reposition
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    // Don't start drag on interactive elements
    const target = e.target as HTMLElement;
    if (
      target.tagName === 'BUTTON' ||
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.closest('button') ||
      target.closest('input')
    ) {
      return;
    }

    isDragging.current = true;
    dragStart.current = { x: e.screenX, y: e.screenY };
    e.preventDefault();
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return;

      const dx = e.screenX - dragStart.current.x;
      const dy = e.screenY - dragStart.current.y;

      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        // Move the window by the delta
        const currentX = window.screenX + dx;
        const currentY = window.screenY + dy;

        dragStart.current = { x: e.screenX, y: e.screenY };

        ipc.saveOverlayPosition({ x: currentX, y: currentY });
      }
    };

    const handleMouseUp = () => {
      if (isDragging.current) {
        isDragging.current = false;
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  if (overlayMode === 'hidden') {
    return null;
  }

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      className="select-none"
      style={{
        background: 'rgba(15, 23, 42, 0.88)',
        backdropFilter: 'blur(24px)',
        WebkitBackdropFilter: 'blur(24px)',
        borderRadius: '16px',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.03)',
        minWidth: '320px',
        maxWidth: '400px',
        overflow: 'hidden',
      }}
    >
      {overlayMode === 'task' && <TaskOverlay />}
      {overlayMode === 'new-task' && <NewTaskMode />}
    </div>
  );
}

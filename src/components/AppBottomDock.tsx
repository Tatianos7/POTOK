import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import AppBottomNavigation from './AppBottomNavigation';

const DockActionsTarget = createContext<HTMLDivElement | null>(null);

export function BottomDockActions({ children }: { children: ReactNode }) {
  const target = useContext(DockActionsTarget);
  return target ? createPortal(children, target) : null;
}

export default function AppBottomDock({
  children,
  showNavigation,
  hasPremiumAccess,
}: {
  children: ReactNode;
  showNavigation: boolean;
  hasPremiumAccess: boolean;
}) {
  const dockRef = useRef<HTMLDivElement>(null);
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(null);
  const [dockHeight, setDockHeight] = useState(0);
  const [editorKeyboardInset, setEditorKeyboardInset] = useState<number | null>(null);
  const dockVisible = showNavigation && editorKeyboardInset === null;

  useLayoutEffect(() => {
    if (!showNavigation) return;
    const viewport = window.visualViewport;
    const height = () => viewport?.height ?? window.innerHeight;
    let restingHeight = height();
    let restingWidth = viewport?.width ?? window.innerWidth;
    let frame = 0;
    let positionFrame = 0;

    const update = () => {
      const field = document.activeElement;
      const isEditorInput = field instanceof HTMLInputElement && field.type === 'text' &&
        !field.readOnly && Boolean(field.closest('[data-keyboard-clear-dock]'));
      const width = viewport?.width ?? window.innerWidth;
      const current = height();
      // Rotation and software keyboard are different events; don't hide controls for rotation or zoom.
      if (Math.abs(width - restingWidth) > 40 || !isEditorInput) {
        restingWidth = width;
        restingHeight = current;
      } else {
        restingHeight = Math.max(restingHeight, current);
      }
      const keyboardOpen = isEditorInput && (viewport?.scale ?? 1) === 1 && restingHeight - current >= 100;
      setEditorKeyboardInset(keyboardOpen ? Math.max(0, Math.ceil(window.innerHeight - current)) : null);
      cancelAnimationFrame(positionFrame);
      if (keyboardOpen && field instanceof HTMLInputElement) {
        positionFrame = requestAnimationFrame(() => {
          if (document.activeElement !== field) return;
          const inputRect = field.getBoundingClientRect();
          const labelTop = field.labels?.[0]?.getBoundingClientRect().top ?? inputRect.top;
          const visibleTop = (viewport?.offsetTop ?? 0) + 10;
          const visibleBottom = (viewport?.offsetTop ?? 0) + height() - 12;
          const adjustment = labelTop < visibleTop ? labelTop - visibleTop :
            (inputRect.bottom > visibleBottom ? inputRect.bottom - visibleBottom : 0);
          if (adjustment) window.scrollBy({ top: adjustment, behavior: 'instant' });
        });
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    window.addEventListener('resize', schedule);
    viewport?.addEventListener('resize', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(positionFrame);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
      window.removeEventListener('resize', schedule);
      viewport?.removeEventListener('resize', schedule);
    };
  }, [showNavigation]);

  useLayoutEffect(() => {
    if (!dockVisible || !dockRef.current) return;
    const dock = dockRef.current;
    const updateHeight = () => setDockHeight(dock.getBoundingClientRect().height);
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(dock);
    return () => observer.disconnect();
  }, [dockVisible]);

  return (
    <DockActionsTarget.Provider value={dockVisible ? actionsTarget : null}>
      <div className="min-h-screen" style={showNavigation ? { paddingBottom: editorKeyboardInset ?? dockHeight } : undefined}>
        {children}
      </div>
      {dockVisible ? (
        <div ref={dockRef} data-app-bottom-dock className="fixed inset-x-0 bottom-0 z-40">
          <div ref={setActionsTarget} />
          <AppBottomNavigation hasPremiumAccess={hasPremiumAccess} />
        </div>
      ) : null}
    </DockActionsTarget.Provider>
  );
}

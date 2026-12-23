import { useEffect, useRef } from 'react';

/**
 * Position an exercise-card overlay inside the visible part of the layout
 * viewport. Mobile browser controls and pinch zoom can make that area smaller
 * than the fixed-position layout viewport. CSS uses dvh (or vh on older
 * browsers) before these measurements are available.
 */
export function useExerciseCardViewport(isRendered: boolean) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!isRendered || !element) return;

    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;

    const update = () => {
      if (viewport.width <= 0 || viewport.height <= 0) return;
      element.style.setProperty('--exercise-card-viewport-left', `${viewport.offsetLeft}px`);
      element.style.setProperty('--exercise-card-viewport-top', `${viewport.offsetTop}px`);
      element.style.setProperty('--exercise-card-viewport-width', `${viewport.width}px`);
      element.style.setProperty('--exercise-card-viewport-height', `${viewport.height}px`);
    };
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('resize', schedule);
    viewport.addEventListener('resize', schedule);
    viewport.addEventListener('scroll', schedule);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      viewport.removeEventListener('resize', schedule);
      viewport.removeEventListener('scroll', schedule);
    };
  }, [isRendered]);

  return ref;
}

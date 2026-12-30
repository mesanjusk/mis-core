import { useEffect, useRef } from 'react';
import { DATA_CHANGED } from '../utils/dataChanged';

const EVERY = 120_000;

/**
 * Runs `reload` shortly after anything is saved, when the window is looked at
 * again, and every two minutes, so counts on screen stay right.
 */
export function useReloadOnChange(reload, enabled = true) {
  const latest = useRef(reload);
  useEffect(() => { latest.current = reload; });
  useEffect(() => {
    if (!enabled) return undefined;
    let timer;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!document.hidden) latest.current(); }, 1000);
    };
    const every = setInterval(soon, EVERY);
    window.addEventListener(DATA_CHANGED, soon);
    document.addEventListener('visibilitychange', soon);
    return () => {
      clearTimeout(timer);
      clearInterval(every);
      window.removeEventListener(DATA_CHANGED, soon);
      document.removeEventListener('visibilitychange', soon);
    };
  }, [enabled]);
}

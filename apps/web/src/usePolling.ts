import { useEffect, useRef } from 'react';

/** Executa `task` ao montar e depois a cada `intervalMs`, enquanto `active`. */
export function usePolling(
  task: (isCurrent: () => boolean) => Promise<void>,
  intervalMs: number,
  active = true,
): void {
  const latest = useRef(task);
  useEffect(() => {
    latest.current = task;
  });
  useEffect(() => {
    if (!active) return;
    let current = true;
    const run = () => void latest.current(() => current);
    run();
    const timer = setInterval(run, intervalMs);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [intervalMs, active]);
}

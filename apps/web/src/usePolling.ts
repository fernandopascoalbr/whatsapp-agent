import { useEffect, useRef } from 'react';

/**
 * Executa `task` a cada `intervalMs` enquanto `active`, e também ao ativar se `immediate`.
 * `isCurrent` fica falso quando a consulta é desativada, para descartar respostas atrasadas.
 */
export function usePolling(
  task: (isCurrent: () => boolean) => Promise<void>,
  intervalMs: number,
  { active = true, immediate = true } = {},
): void {
  const latest = useRef({ task, immediate });
  useEffect(() => {
    latest.current = { task, immediate };
  });
  useEffect(() => {
    if (!active) return;
    let current = true;
    const run = () => void latest.current.task(() => current);
    if (latest.current.immediate) run();
    const timer = setInterval(run, intervalMs);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [intervalMs, active]);
}

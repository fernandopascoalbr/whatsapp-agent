import { useCallback, useEffect, useState } from 'react';
import { checkAccess } from './api';

/** Situação do acesso de operador; começa conferindo se um acesso anterior ainda vale. */
export function useAccess() {
  const [access, setAccess] = useState<'checking' | 'anonymous' | 'authenticated'>('checking');
  const enter = useCallback(() => setAccess('authenticated'), []);
  const leave = useCallback(() => setAccess('anonymous'), []);

  useEffect(() => {
    checkAccess().then(enter, leave);
  }, [enter, leave]);

  return { access, enter, leave };
}

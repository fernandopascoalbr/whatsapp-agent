import type { ComponentProps } from 'react';
import { cn } from './cn';

/** Envolve o campo: o texto vira o nome acessível dele. */
export function Label({ className, ...props }: ComponentProps<'label'>) {
  return <label className={cn('flex flex-col gap-1 text-sm font-medium', className)} {...props} />;
}

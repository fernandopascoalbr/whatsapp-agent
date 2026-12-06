import type { ComponentProps } from 'react';
import { cn } from './cn';

/** Bloco de conteúdo. É uma `section`: com `aria-label`, vira uma região com nome. */
export function Card({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-3 text-card-foreground md:p-6',
        className,
      )}
      {...props}
    />
  );
}

export function CardTitle({ className, children, ...props }: ComponentProps<'h2'>) {
  return (
    <h2 className={cn('text-lg font-semibold', className)} {...props}>
      {children}
    </h2>
  );
}

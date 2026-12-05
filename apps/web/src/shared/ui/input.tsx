import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'min-h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-base text-card-foreground md:min-h-9',
        className,
      )}
      {...props}
    />
  );
}

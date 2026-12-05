import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn';

const alert = cva('rounded-md border px-3 py-2 text-sm break-words', {
  variants: {
    variant: {
      destructive: 'border-destructive bg-destructive text-destructive-foreground',
      warning: 'border-warning-foreground bg-warning text-warning-foreground',
    },
  },
  defaultVariants: { variant: 'warning' },
});

// `role` é obrigatório: é o que faz a mensagem ser anunciada.
type Props = ComponentProps<'p'> & VariantProps<typeof alert> & { role: 'alert' | 'status' };

export function Alert({ className, variant, ...props }: Props) {
  return <p className={cn(alert({ variant }), className)} {...props} />;
}

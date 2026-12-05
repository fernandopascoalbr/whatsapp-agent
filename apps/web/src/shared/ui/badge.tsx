import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn';

/** Um estado: sempre com texto; a cor só reforça (FR-014). */
const badge = cva('inline-block max-w-full rounded-md px-2 py-1 text-sm font-medium break-words', {
  variants: {
    variant: {
      success: 'bg-success text-success-foreground',
      destructive: 'bg-destructive text-destructive-foreground',
      warning: 'bg-warning text-warning-foreground',
      muted: 'bg-muted text-muted-foreground',
    },
  },
  defaultVariants: { variant: 'muted' },
});

export type BadgeVariant = NonNullable<VariantProps<typeof badge>['variant']>;

type Props = ComponentProps<'span'> & VariantProps<typeof badge>;

export function Badge({ className, variant, ...props }: Props) {
  return <span className={cn(badge({ variant }), className)} {...props} />;
}

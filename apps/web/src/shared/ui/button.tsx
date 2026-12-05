import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn';

// Componentes no padrão shadcn/ui, copiados para o repositório. Abaixo de 768 px todo controle tem
// ao menos 44 px de altura (FR-018); o anel de foco vem de shared/theme/base.css.
const button = cva(
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border px-4 py-2 text-center text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 md:min-h-9',
  {
    variants: {
      variant: {
        primary: 'border-primary bg-primary text-primary-foreground',
        secondary: 'border-input bg-secondary text-secondary-foreground',
      },
    },
    defaultVariants: { variant: 'primary' },
  },
);

type Props = ComponentProps<'button'> & VariantProps<typeof button>;

export function Button({ className, variant, type = 'button', ...props }: Props) {
  return <button type={type} className={cn(button({ variant }), className)} {...props} />;
}

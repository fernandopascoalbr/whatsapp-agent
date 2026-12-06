import type { ComponentProps } from 'react';
import { cn } from './cn';

// Tabela semântica que quebra o texto em vez de rolar: legível em 320 px.
export function Table({ className, ...props }: ComponentProps<'table'>) {
  return <table className={cn('w-full border-collapse text-left text-sm', className)} {...props} />;
}

export const TableHeader = (props: ComponentProps<'thead'>) => <thead {...props} />;

export const TableBody = (props: ComponentProps<'tbody'>) => <tbody {...props} />;

export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  return <tr className={cn('border-b border-border', className)} {...props} />;
}

export function TableHead({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      scope="col"
      className={cn('px-1 py-2 align-bottom font-semibold wrap-anywhere md:px-3', className)}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('px-1 py-2 align-top wrap-anywhere md:px-3', className)} {...props} />;
}

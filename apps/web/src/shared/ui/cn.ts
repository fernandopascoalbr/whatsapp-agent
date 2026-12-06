import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Junta classes; entre duas do mesmo papel, vale a última. */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

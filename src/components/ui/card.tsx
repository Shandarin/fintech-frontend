import type { ComponentProps } from 'react';
import { cn } from '../../lib/utils';

export function Card({ className, ...props }: ComponentProps<'section'>) {
  return <section data-slot="card" data-size="sm" className={cn('group/card rounded-lg border border-border bg-card text-card-foreground', className)} {...props}/>;
}

export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('group/card-header flex items-center justify-between gap-3', className)} {...props}/>;
}

export function CardTitle({ className, ...props }: ComponentProps<'h3'>) {
  return <h3 data-slot="card-title" className={cn('text-sm leading-snug font-semibold', className)} {...props}/>;
}

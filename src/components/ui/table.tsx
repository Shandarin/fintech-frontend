import type { ComponentProps } from 'react';
import { cn } from '../../lib/utils';

export function Table({ className, ...props }: ComponentProps<'table'>) {
  return <table {...props} data-slot="table" className={cn('w-full caption-bottom text-sm tabular-nums', className)}/>;
}

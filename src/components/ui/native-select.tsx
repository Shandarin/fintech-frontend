import type { ComponentProps } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';

export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return <span data-slot="native-select-wrapper" className="relative inline-flex max-w-full min-w-0 items-center">
    <select {...props} data-slot="native-select" className={cn(
      'h-8 w-full min-w-0 appearance-none rounded-md border border-input bg-background py-1 pr-8 pl-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 aria-invalid:border-destructive',
      className,
    )}/>
    <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 size-3.5 text-muted-foreground"/>
  </span>;
}

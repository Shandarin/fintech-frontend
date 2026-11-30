import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import { cn } from '../../lib/utils';

export function Switch({ className, ...props }: Omit<SwitchPrimitive.Root.Props, 'className'> & { className?: string }) {
  return <SwitchPrimitive.Root data-slot="switch"
    className={cn('group/switch relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full bg-input p-0.5 outline-none transition-colors data-checked:bg-primary data-disabled:cursor-not-allowed data-disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring', className)} {...props}>
    <SwitchPrimitive.Thumb data-slot="switch-thumb" className="pointer-events-none block size-4 rounded-full bg-background shadow-xs transition-transform data-checked:translate-x-4"/>
  </SwitchPrimitive.Root>;
}

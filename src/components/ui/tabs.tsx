import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import { cn } from '../../lib/utils';

export function Tabs(props: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root data-slot="tabs" {...props}/>;
}

export function TabsList({ className, ...props }: Omit<TabsPrimitive.List.Props, 'className'> & { className?: string }) {
  return <TabsPrimitive.List data-slot="tabs-list" data-variant="line"
    className={cn('group/tabs-list flex items-center', className)} {...props}/>;
}

export function TabsTrigger({ className, ...props }: Omit<TabsPrimitive.Tab.Props, 'className'> & { className?: string }) {
  return <TabsPrimitive.Tab data-slot="tabs-trigger"
    className={cn('relative inline-flex items-center justify-center gap-1.5 border-b-2 border-transparent bg-transparent whitespace-nowrap text-muted-foreground data-active:border-primary data-active:text-primary focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50', className)} {...props}/>;
}

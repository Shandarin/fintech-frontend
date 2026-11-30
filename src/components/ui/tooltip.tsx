import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';

export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent(props: TooltipPrimitive.Popup.Props) {
  return <TooltipPrimitive.Portal>
    <TooltipPrimitive.Positioner side="top" sideOffset={6} align="center" className="isolate z-[90]">
      <TooltipPrimitive.Popup data-slot="tooltip-content"
        className="w-max max-w-[min(270px,75vw)] rounded-md bg-foreground px-3 py-2 text-left text-xs leading-relaxed font-normal whitespace-normal text-background shadow-md" {...props}/>
    </TooltipPrimitive.Positioner>
  </TooltipPrimitive.Portal>;
}

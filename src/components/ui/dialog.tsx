import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { cn } from '../../lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogClose = DialogPrimitive.Close;
export const DialogTitle = DialogPrimitive.Title;

export function DialogContent({ className, drawer, ...props }:
  Omit<DialogPrimitive.Popup.Props, 'className'> & { className?: string; drawer?: boolean }) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" className="fixed inset-0 z-[70] isolate">
    <DialogPrimitive.Backdrop data-slot="dialog-overlay" className="fixed inset-0 bg-black/35"/>
    <DialogPrimitive.Viewport className={cn('fixed inset-0 flex items-center justify-center p-3 sm:p-6', drawer && 'justify-end p-0 sm:p-0')}>
      <DialogPrimitive.Popup data-slot="dialog-content"
        className={cn('modal bg-popover text-popover-foreground outline-none', drawer && 'drawer', className)} {...props}/>
    </DialogPrimitive.Viewport>
  </DialogPrimitive.Portal>;
}

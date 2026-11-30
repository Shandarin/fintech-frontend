import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox';
import { Check } from 'lucide-react';

export function Checkbox(props: CheckboxPrimitive.Root.Props) {
  return <CheckboxPrimitive.Root {...props} data-slot="checkbox"
    className="inline-flex size-4 shrink-0 items-center justify-center rounded border border-input bg-background align-middle text-primary-foreground data-checked:border-primary data-checked:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
    <CheckboxPrimitive.Indicator><Check aria-hidden="true" size={13} strokeWidth={3}/></CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>;
}

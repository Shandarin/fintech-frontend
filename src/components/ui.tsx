import React, { useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Icon } from './Icon';
import { Button as ShadcnButton } from './ui/button';
import { Badge as ShadcnBadge } from './ui/badge';
import { Card as ShadcnCard, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogClose, DialogContent, DialogTitle } from './ui/dialog';
import { Switch } from './ui/switch';
import { Input } from './ui/input';
import { Tabs as ShadcnTabs, TabsList, TabsTrigger } from './ui/tabs';
import { Tooltip, TooltipTrigger, TooltipContent } from './ui/tooltip';
import { cn } from '../lib/utils';

const buttonStyles = { primary: 'default', secondary: 'outline', ghost: 'ghost', danger: 'destructive', neutral: 'secondary' } as const;
type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: string; variant?: keyof typeof buttonStyles; busy?: boolean;
};

export function Button({ children, icon, variant = 'secondary', busy = false, className, disabled, ...props }: ButtonProps) {
  return <ShadcnButton type="button" {...props} variant={buttonStyles[variant]} disabled={disabled || busy}
    aria-busy={busy} className={cn('btn', 'btn-' + variant, className)}>
    {(icon || busy) && <Icon name={busy ? 'refresh' : icon!} size={16} className={busy ? 'spin' : ''}/>}
    {children}
  </ShadcnButton>;
}

export function IconButton({ icon, label, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string }) {
  return <ShadcnButton type="button" {...props} variant="ghost" size="icon" className={cn('icon-btn', className)}
    title={label} aria-label={label}><Icon name={icon}/></ShadcnButton>;
}

export function Info({ label = '查看说明', children }: { label?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const description = useId();
  return <span className="info-tip"><Tooltip open={open} onOpenChange={setOpen}>
    <TooltipTrigger data-slot="tooltip-trigger" type="button" delay={0} closeOnClick={false} aria-label={label}
      aria-describedby={open ? description : undefined} aria-expanded={open}
      onClick={() => setOpen(true)}><Icon name="info" size={16}/></TooltipTrigger>
    <TooltipContent id={description} role="tooltip">{children}</TooltipContent>
  </Tooltip></span>;
}

export function Badge({ children, tone = 'neutral', dot = false }: { children: React.ReactNode; tone?: string; dot?: boolean }) {
  return <ShadcnBadge className={cn('badge', 'badge-' + tone)}>{dot && <span className="status-dot"/>}{children}</ShadcnBadge>;
}

export function Card({ title, subtitle, action, children, className, ...props }:
  React.HTMLAttributes<HTMLElement> & { title?: string; subtitle?: string; action?: React.ReactNode }) {
  return <ShadcnCard className={cn('card', className)} {...props}>
    {title && <CardHeader className="card-head"><div className="card-title"><CardTitle>{title}</CardTitle>
      {subtitle && <Info label={title + '说明'}>{subtitle}</Info>}</div>{action}</CardHeader>}
    {children}
  </ShadcnCard>;
}

export function PageHead({ title, actions }: { title: string; actions?: React.ReactNode }) {
  return <div className="page-head"><h1>{title}</h1>{actions && <div className="head-actions">{actions}</div>}</div>;
}

export function Tabs({ items, value, onChange, local }: { local?: boolean; items: { id: string; label: string; count?: number }[]; value: string; onChange: (id: string) => void }) {
  return <ShadcnTabs value={value} onValueChange={next => { if (typeof next === 'string') onChange(next); }}>
    <TabsList className={local?'tabs local-tabs':'tabs'} activateOnFocus>{items.map(item => <TabsTrigger key={item.id} value={item.id}
      className={value === item.id ? 'active' : undefined}>{item.label}
      {item.count !== undefined && item.count > 0 && <span>{item.count}</span>}</TabsTrigger>)}</TabsList>
  </ShadcnTabs>;
}

export function Empty(_props: { title?: string; description?: string; action?: React.ReactNode }) { return null; }

export function Notice({ children, tone = 'info' }: { children: React.ReactNode; tone?: 'info' | 'warning' | 'success' }) {
  return <div className={'notice notice-' + tone} role={tone === 'warning' ? 'alert' : 'status'}>
    <Icon name={tone === 'warning' ? 'warning' : tone === 'success' ? 'check' : 'info'} size={17}/><div>{children}</div>
  </div>;
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  const id = useId();
  return <div className="field"><div className="field-heading"><label htmlFor={id} className="field-label">{label}</label>
    {hint && <Info label={label + '说明'}>{hint}</Info>}</div>
    {React.isValidElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }>(children)
      ? React.cloneElement(children, { id, ...(error ? { 'aria-invalid': true, 'aria-describedby': id + '-error' } : {}) })
      : children}
    {error && <small id={id + '-error'} className="field-error">{error}</small>}
  </div>;
}

export function Toggle({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return <Switch checked={checked} aria-label={label} disabled={disabled} onCheckedChange={onChange}/>;
}

export function Modal({ title, children, onClose, footer, wide = false, drawer = false }: {
  title: string; children: React.ReactNode; onClose: () => void; footer?: React.ReactNode; wide?: boolean; drawer?: boolean;
}) {
  const popup = useRef<HTMLDivElement>(null);
  const [opener] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent ref={popup} drawer={drawer} className={wide ? 'modal-wide' : undefined}
      initialFocus={() => popup.current?.querySelector<HTMLElement>('.modal-content input:not([type=hidden]):not(:disabled), .modal-content textarea:not(:disabled), .modal-content select:not(:disabled)') ?? true}
      finalFocus={() => opener?.isConnected ? opener : true}>
      <header><DialogTitle data-slot="dialog-title">{title}</DialogTitle>
        <DialogClose data-slot="dialog-close" className="icon-btn" aria-label="关闭弹窗" title="关闭弹窗"><X size={18}/></DialogClose>
      </header>
      <div className="modal-content">{children}</div>{footer && <footer>{footer}</footer>}
    </DialogContent>
  </Dialog>;
}

export function Stat({ label, value, detail, icon, tone = '' }: { label: string; value: React.ReactNode; detail?: React.ReactNode; icon?: string; tone?: string }) {
  return <div className={cn('stat-card', tone)}><div className="stat-label">{label}{icon && <Icon name={icon} size={17}/>}</div>
    <div className="stat-value">{value}</div>{detail && <div className="stat-detail">{detail}</div>}</div>;
}

export function SearchBox({ value, onChange, placeholder = '搜索…', inputRef }: {
  value: string; onChange: (value: string) => void; placeholder?: string; inputRef?: React.Ref<HTMLInputElement>;
}) {
  return <div className="search-box"><Icon name="search" size={17}/>
    <Input ref={inputRef} aria-label={placeholder} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)}
      className="h-auto flex-1 rounded-none border-0 bg-transparent p-0 focus-visible:ring-0"/>
    {value && <ShadcnButton variant="ghost" size="icon" type="button" aria-label="清空搜索" onClick={() => onChange('')}><X size={14}/></ShadcnButton>}
  </div>;
}

export function ProgressBar({ value, color = 'var(--accent)' }: { value: number; color?: string }) {
  return <div className="progress"><span style={{ width: Math.max(0, Math.min(100, value)) + '%', background: color }}/></div>;
}

export function CopyButton({value,label}:{value:string;label:string}) {
  const [feedback,setFeedback]=useState('');
  return <Button variant="ghost" icon="copy" onClick={async()=>{
    try { await navigator.clipboard.writeText(value); setFeedback('已复制'); }
    catch { setFeedback('请手动复制'); }
  }}>{feedback || label}</Button>;
}

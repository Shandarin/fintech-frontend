import React from 'react';
import {
  Activity, ArrowDown, ArrowRight, ArrowUp, Bell, BookOpen, CalendarDays, ChartLine,
  Check, ChevronDown, ChevronRight, Clock, CodeXml, Copy,
  Database, Download, Ellipsis, ExternalLink, FileChartColumn, FileText, Funnel, Globe,
  GripVertical, Info, Layers, LayoutGrid, LockKeyhole, LogOut, Menu, Minus, Network,
  Pause, Pencil, Play, Plus, RefreshCw, Search, Server, ShieldCheck, SkipBack, SkipForward,
  SlidersHorizontal, Sparkles, Square, Star, Trash2, TriangleAlert, Upload, UserRound,
  UsersRound, Wifi, X, type LucideIcon,
} from 'lucide-react';

const icons: Record<string, LucideIcon> = {
  activity: Activity, arrow: ArrowRight, arrowdown: ArrowDown, arrowup: ArrowUp,
  bell: Bell, book: BookOpen, branch: Network, calendar: CalendarDays, chart: ChartLine,
  check: Check, chevron: ChevronRight, clock: Clock, close: X, code: CodeXml, copy: Copy,
  database: Database, down: ChevronDown, download: Download, edit: Pencil,
  external: ExternalLink, file: FileText, financials: FileChartColumn, filter: Funnel,
  globe: Globe, grid: LayoutGrid, grip: GripVertical, info: Info, layers: Layers,
  lock: LockKeyhole, logout: LogOut, menu: Menu, minus: Minus, more: Ellipsis,
  next: SkipForward, pause: Pause, play: Play, plus: Plus, refresh: RefreshCw,
  rewind: SkipBack, search: Search, server: Server, settings: SlidersHorizontal,
  shield: ShieldCheck, spark: Sparkles, star: Star, stop: Square, trash: Trash2,
  upload: Upload, user: UserRound, users: UsersRound, warning: TriangleAlert, wifi: Wifi,
};

export function Icon({ name, size = 18, ...props }: { name: string; size?: number } & React.SVGProps<SVGSVGElement>) {
  const Glyph = icons[name] || LayoutGrid;
  return <Glyph size={size} strokeWidth={1.7} aria-hidden="true" focusable="false" {...props}/>;
}

export function Brand({ large = false }: { large?: boolean }) {
  return <span className={large ? 'brand brand-large' : 'brand'}>
    <img className="brand-symbol" alt="" src={document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href ?? './marketdots.png'}/>
    <strong>MarketDots</strong>
  </span>;
}

import React from 'react';
import { Card, IconButton } from '../../components/ui';
import { DASHBOARD_WIDGETS, type DashboardWidgetId } from './widgets';

export const ChartHeight=React.createContext(232);

export interface WidgetProps {
  id: DashboardWidgetId;
  title?: string;
  editing: boolean;
  position: number;
  count: number;
  onRemove: (id: DashboardWidgetId) => void;
  onMove: (id: DashboardWidgetId, direction: -1 | 1) => void;
  span?: 'narrow' | 'wide' | 'full';
  action?: React.ReactNode;
  children: React.ReactNode;
}
export function WidgetActions({id,editing,position,count,onRemove,onMove,action}:WidgetProps) {
  const definition = DASHBOARD_WIDGETS.find(item => item.id === id)!;
  return <div className="dashboard-card-actions">{!editing && action}{editing && <>
      <IconButton className="widget-move" icon="arrowup" label={`上移${definition.title}`} onClick={() => onMove(id, -1)} disabled={position === 0}/>
      <IconButton className="widget-move" icon="arrowdown" label={`下移${definition.title}`} onClick={() => onMove(id, 1)} disabled={position === count - 1}/>
      <IconButton icon="close" label={`移除${definition.title}卡片`} onClick={() => onRemove(id)}/>
    </>}</div>;
}
export function DashboardWidget(props:WidgetProps) {
  const {id,editing,children,span}=props;
  const definition = DASHBOARD_WIDGETS.find(item => item.id === id)!;
  return <Card title={props.title??definition.title} className={`dashboard-widget dashboard-span-${span || definition.span} ${editing ? 'dashboard-editing' : ''}`}
    data-widget-id={id}
    action={<WidgetActions {...props}/>}
  ><div className="widget-content" inert={editing}>{children}</div></Card>;
}

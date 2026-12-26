import { useRef } from 'react';
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { MarketAsset } from './assets';
import type { Quote } from './quotes';

type Column = ColumnDef<MarketAsset>;
type Props<T> = {
  label: string;
  rows: T[];
  columns: ColumnDef<T>[];
  sortByReturn?: boolean;
};

export function quoteColumn(field:string, quote:(a:MarketAsset)=>Quote|undefined):Column {
  const price=field==='price';
  return {
    id:field, header:price?'最新值':'单日涨跌幅',
    accessorFn:a=>{
      const q=quote(a);
      return price ? q?.value==null ? undefined : Number(q.value) : q?.daily_return??undefined;
    },
    sortingFn:'basic', sortUndefined:'last', sortDescFirst:true,
    cell:({row})=>{
      const q=quote(row.original);
      const change=q?.daily_return;
      return <span title={q?.business_date}>{price ? q?.value??'—' : change==null ? '—' :
        (change>0?'+':'')+(change*100).toFixed(2)+'%'}</span>;
    }
  };
}

export function FinancialDataGrid<T extends {id:string}>({label,rows,columns,sortByReturn}:Props<T>) {
  const scroll=useRef<HTMLDivElement>(null);
  const table=useReactTable({
    data:rows,columns,getRowId:a=>a.id,
    getCoreRowModel:getCoreRowModel(),getSortedRowModel:getSortedRowModel(),
    initialState:{sorting:sortByReturn?[{id:'return',desc:true}]:[]},
  });
  const sorted=table.getRowModel().rows;
  const large=sorted.length>80;
  const rowHeight=36;
  const virtual=useVirtualizer({
    count:sorted.length,getScrollElement:()=>scroll.current,enabled:large,
    estimateSize:()=>rowHeight,overscan:8,
  });
  const items=virtual.getVirtualItems();
  const start=items[0]?.index??0;
  const end=items.length?items[items.length-1].index+1:large?Math.min(30,sorted.length):sorted.length;
  const spacer=(height:number)=>height>0?<tr aria-hidden="true"><td style={{height,padding:0,border:0}} colSpan={columns.length}/></tr>:null;
  const numeric=(id:string)=>id==='price'||id==='return'||id.startsWith('series-')?'numeric':'';
  return <div className="table-scroll financial-grid" ref={scroll} role="region" aria-label={label} tabIndex={0}>
    <table className="screen-results" style={{'--grid-row-height':rowHeight+'px'} as React.CSSProperties} aria-rowcount={sorted.length+1}>
      <thead>{table.getHeaderGroups().map(group=><tr key={group.id}>{group.headers.map(header=>{
        const column=header.column;
        const direction=column.getIsSorted();
        const content=flexRender(column.columnDef.header,header.getContext());
        return <th key={header.id} scope="col" className={numeric(column.id)}
          aria-sort={direction==='asc'?'ascending':direction==='desc'?'descending':undefined}>
          {column.getCanSort()?<button type="button" title="点击排序，按住 Shift 可组合排序"
            onClick={e=>{column.getToggleSortingHandler()?.(e);if(scroll.current)scroll.current.scrollTop=0;}}>
            {content}<span aria-hidden="true">{direction==='asc'?'↑':direction==='desc'?'↓':'↕'}</span>
          </button>:content}
        </th>;
      })}</tr>)}</thead>
      <tbody>
        {spacer(start*rowHeight)}
        {sorted.slice(start,end).map((row,i)=><tr key={row.id} aria-rowindex={start+i+2}>
          {row.getVisibleCells().map(cell=><td key={cell.id} className={numeric(cell.column.id)}>
            {flexRender(cell.column.columnDef.cell,cell.getContext())}
          </td>)}
        </tr>)}
        {spacer((sorted.length-end)*rowHeight)}
      </tbody>
    </table>
  </div>;
}

import React, { useEffect, useRef, useState } from 'react';
import { NativeSelect } from './ui/native-select';
import Highcharts from 'highcharts/highstock.js';
import { PRIMARY_SERIES_COLOR } from '../styles/palette';
import { instrumentName, type Intraday } from '../services/realtimeMarket';

export default function MinuteChart({data}:{data:Intraday}) {
  const host=useRef<HTMLDivElement>(null);
  const [point,setPoint]=useState(data.points.at(-1));
  useEffect(()=>{
    setPoint(data.points.at(-1));if(!host.current)return;
    const chart=Highcharts.chart(host.current,{
      chart:{height:300,animation:false},title:{text:undefined},credits:{enabled:false},legend:{enabled:false},
      time:{timezone:data.timezone},xAxis:{type:'datetime',dateTimeLabelFormats:{hour:'%H:%M',minute:'%H:%M'}},
      yAxis:{title:{text:data.currency},plotLines:data.previous_close?[{value:Number(data.previous_close),color:'#89949d',width:1,dashStyle:'Dash',label:{text:'昨收 '+data.previous_close}}]:[]},
      tooltip:{xDateFormat:'%Y-%m-%d %H:%M',valueSuffix:' '+data.currency},
      plotOptions:{series:{animation:false}},
      series:[{type:'line',name:data.price_kind==='INDEX_VALUE'?'指数值':'分钟价格',data:data.points.map(p=>[Date.parse(p.time),Number(p.price)]),color:PRIMARY_SERIES_COLOR,lineWidth:2,marker:{enabled:false},point:{events:{click(){setPoint(data.points.find(p=>Date.parse(p.time)===this.x));}}}}],
    });return ()=>chart.destroy();
  },[data]);
  return <><div ref={host} role="img" aria-label={`${instrumentName(data.instrument_id)} ${data.trading_date} 分时走势图`}/>
    <label className="field">查看分钟数据<NativeSelect value={point?.time||''} onChange={e=>setPoint(data.points.find(p=>p.time===e.target.value))}>{data.points.map(p=><option key={p.time} value={p.time}>{new Date(p.time).toLocaleTimeString('zh-CN',{timeZone:data.timezone,hour:'2-digit',minute:'2-digit'})} · {p.price} {data.currency}</option>)}</NativeSelect></label>
  </>;
}

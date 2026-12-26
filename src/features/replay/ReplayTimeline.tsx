import React, {useEffect, useRef} from 'react';
import Highcharts from 'highcharts/highstock.js';
import {CHART_COLORS, STATE_COLORS} from '../../styles/palette';
import {featureLabels, featureTitle, timelineDays, type Observation, type Prediction} from './model';

type Props = {
  rows: Prediction[];
  observations: Observation[];
  metric: string;
  date: string;
  onPick: (day:string)=>void;
};

export function ReplayTimeline({rows,observations,metric,date,onPick}:Props) {
  const host=useRef<HTMLDivElement>(null);
  const chart=useRef<Highcharts.Chart | null>(null);
  const pick=useRef(onPick);
  pick.current=onPick;
  const prices=rows.length>0;
  const indicator=!!metric;
  useEffect(()=>{
    if(!host.current)return;
    const instance=Highcharts.chart(host.current,{
      chart:{animation:false,height:prices && indicator?410:290,spacing:[10,12,8,8],style:{fontFamily:'inherit'}},
      title:{text:undefined},credits:{enabled:false},legend:{enabled:false},accessibility:{enabled:false},
      xAxis:{categories:[],crosshair:{color:'#64748b',width:1},labels:{autoRotation:[-35],style:{fontSize:'10px'}}},
      yAxis:[
        {visible:prices,title:{text:'收盘'},height:indicator?'51%':'85%',gridLineDashStyle:'ShortDot'},
        {visible:false,top:indicator?'55%':'90%',height:'7%',min:0,max:1,offset:0},
        {visible:indicator,title:{text:Object.hasOwn(featureLabels,metric)?'%':featureTitle(metric)},top:prices?'68%':'0%',height:prices?'32%':'100%',offset:0,gridLineDashStyle:'ShortDot'}
      ],
      tooltip:{shared:true,split:false,animation:false},
      plotOptions:{series:{animation:false,cursor:'pointer',point:{events:{
        click(){pick.current(String(this.category));}
      }}},line:{lineWidth:1.8,marker:{radius:2.5},connectNulls:false}},
      series:[
        {type:'line',name:'收盘',color:CHART_COLORS[0],data:[]},
        {type:'column',name:'市场状态',yAxis:1,groupPadding:0,pointPadding:0,borderWidth:0,
          tooltip:{pointFormat:'市场状态 · {point.name}<br/>'},data:[]},
        {type:'line',name:featureTitle(metric),yAxis:2,color:CHART_COLORS[1],data:[],
          tooltip:{valueDecimals:Object.hasOwn(featureLabels,metric)?2:6,valueSuffix:Object.hasOwn(featureLabels,metric)?'%':''}}
      ]
    });
    chart.current=instance;
    return ()=>{instance.destroy();chart.current=null;};
  },[prices,indicator,metric]);

  useEffect(()=>{
    const instance=chart.current;
    if(!instance)return;
    const points=timelineDays(rows,observations);
    const scale=Object.hasOwn(featureLabels,metric)?100:1;
    const axis=instance.xAxis[0];
    const i=points.findIndex(p=>p.day===date);
    axis.update({categories:points.map(p=>p.day),plotLines:i<0?[]:[
      {value:i,width:1,color:'#475569',dashStyle:'Dash',zIndex:5}
    ]},false);
    instance.series[0].setData(points.map(p=>p.prediction?Number(p.prediction.close):null),false);
    instance.series[1].setData(points.map(({prediction:p})=>p?
      {y:1,name:p.state_name+(typeof p.probabilities[p.state_id]==='number'?' · '+(p.probabilities[p.state_id]!*100).toFixed(2)+'%':''),color:STATE_COLORS[p.state_id%STATE_COLORS.length]}:null),false);
    instance.series[2].setData(points.map(p=>{
      const v=p.features?.[metric];
      return typeof v==='number'?v*scale:null;
    }),false);
    instance.redraw(false);
  },[rows,observations,metric,date,prices,indicator]);
  return <div className="linked-timeline" ref={host} role="img"
    aria-label={['按交易日联动',prices?'收盘价与市场状态':'',indicator?featureTitle(metric):'',date].filter(Boolean).join(' · ')}/>;
}

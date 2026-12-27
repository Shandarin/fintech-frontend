import React, { useEffect, useRef, useState } from 'react';
import { Button, Card, PageHead } from '../components/ui';

const settings = {
  dataSource: 'SPX500',
  grouping: 'sector',
  blockSize: 'market_cap_basic',
  blockColor: 'change',
  colorTheme: 'dark',
  hasTopBar: true,
  isDataSetEnabled: true,
  isZoomEnabled: true,
  hasSymbolTooltip: true,
};
const source = 'https://www.tradingview-widget.com/embed-widget/stock-heatmap/?locale=zh_CN#' +
  encodeURIComponent(JSON.stringify(settings));

const external='https://www.tradingview.com/heatmap/stock/';

export default function StockHeatmap() {
  const [attempt, retry] = useState(0);
  const panel=useRef<HTMLDivElement>(null);
  const [expanded,setExpanded]=useState(false);
  const [loading,setLoading]=useState(true);
  const [delayed,setDelayed]=useState(false);
  useEffect(()=>{
    const sync=()=>setExpanded(document.fullscreenElement===panel.current);
    document.addEventListener('fullscreenchange',sync);
    return ()=>document.removeEventListener('fullscreenchange',sync);
  },[]);
  useEffect(()=>{
    if(!loading)return;
    const timer=setTimeout(()=>setDelayed(true),12000);
    return ()=>clearTimeout(timer);
  },[attempt,loading]);
  return <div ref={panel} className="stock-map-panel">
    <PageHead title="股票热力图" actions={<>
      <Button icon="refresh" onClick={()=>{setDelayed(false);setLoading(true);retry(n=>n+1);}}>刷新</Button>
      {document.fullscreenEnabled && <Button onClick={()=>expanded?document.exitFullscreen():panel.current?.requestFullscreen()}>{
        expanded?'退出全屏':'放大'}</Button>}
    </>}/>
    <Card title="市场分布" action={<a className="text-link" href={external} target="_blank" rel="noopener nofollow noreferrer">外部打开 ↗</a>}>
      <div className="heatmap-legend">
        <span>TradingView 配色</span><strong>绿涨 ↑</strong><strong>红跌 ↓</strong>
      </div>
      {delayed ? <p role="status" className="heatmap-legend">图表加载较慢<a href={external} target="_blank" rel="noopener noreferrer">前往 TradingView ↗</a></p>
        : loading && <small role="status" className="heatmap-legend">正在加载热力图…</small>}
      <iframe key={attempt} className="stock-heatmap" title="按行业分组的股票涨跌热力图"
        onLoad={()=>{setLoading(false);setDelayed(false);}} onError={()=>setDelayed(true)}
        src={source} allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
    </Card>
  </div>;
}

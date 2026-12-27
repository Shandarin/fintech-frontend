import React, { useState } from 'react';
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

export default function StockHeatmap() {
  const [attempt, retry] = useState(0);
  return <>
    <PageHead title="股票热力图"/>
    <Card title="市场分布" action={<Button onClick={() => retry(n => n + 1)}>重新加载</Button>}>
      <div className="heatmap-legend">
        <span>TradingView 配色</span><strong>绿涨 ↑</strong><strong>红跌 ↓</strong>
        <a href="https://www.tradingview.com/heatmap/stock/" target="_blank" rel="noopener nofollow noreferrer">打开大图 ↗</a>
      </div>
      <iframe key={attempt} className="stock-heatmap" title="按行业分组的股票涨跌热力图"
        src={source} allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
    </Card>
  </>;
}

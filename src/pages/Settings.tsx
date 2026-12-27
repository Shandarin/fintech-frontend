import { Table } from '../components/ui/table';
import { Icon } from '../components/Icon';
import { useCatalog } from '../features/market/queries';
import { useLatestQuotes } from '../features/market/useLatestQuotes';
import { visibleAssets } from '../features/market/assets';
import { signedPercent } from '../lib/format';
import { RetryNotice } from '../components/RequestStatus';
import React, { useState } from 'react';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { Toggle as ColorOption } from '@base-ui/react/toggle';
import { useApp } from '../state/AppContext';
import { Button, Card, Info, Modal, PageHead, Toggle } from '../components/ui';

export default function Settings() {
  const app = useApp();
  const catalog=useCatalog();
  const assets=visibleAssets(catalog.data??[],app.user).filter(a=>a.metric==='close');
  const ids=new Set([...app.state.watchlist,...app.state.benchmarks]);
  const preview=assets.filter(a=>ids.has(a.id)).concat(assets.filter(a=>!ids.has(a.id))).slice(0,3);
  const latest=useLatestQuotes(preview);
  const [resetOpen, setResetOpen] = useState(false);
  const setPreference = (key: 'compact' | 'positiveGreen', value: boolean) => {
    app.update(s => ({ ...s, prefs: { ...s.prefs, [key]: value } }), undefined, 'self');
  };
  return <>
    <PageHead title="显示设置"/>
    <div className="preferences-layout">
      <Card title="行情显示" className="preferences-card">
        <div className="preference-row preference-row-colors">
          <div className="preference-label">涨跌颜色</div>
          <ToggleGroup className="color-options" aria-label="涨跌颜色"
            value={[app.state.prefs.positiveGreen ? 'green' : 'red']}
            onValueChange={([color]) => { if (color) setPreference('positiveGreen', color === 'green'); }}>
            <ColorOption value="red" className={({ pressed }) => pressed ? 'selected' : ''}>
              <span className="price-color price-color-red">涨</span><span className="price-color price-color-green">跌</span>红涨绿跌{!app.state.prefs.positiveGreen && <Icon name="check" size={15}/>}
            </ColorOption>
            <ColorOption value="green" className={({ pressed }) => pressed ? 'selected' : ''}>
              <span className="price-color price-color-green">涨</span><span className="price-color price-color-red">跌</span>绿涨红跌{app.state.prefs.positiveGreen && <Icon name="check" size={15}/>}
            </ColorOption>
          </ToggleGroup>
        </div>
        <div className="preference-row"><div className="preference-label">紧凑布局</div><Toggle label="紧凑布局" checked={app.state.prefs.compact} onChange={v => setPreference('compact', v)}/></div>
        <div className="settings-preview">
          <small>站内行情预览 · 第三方热力图使用独立配色</small>
          {catalog.isError && <RetryNotice message="行情目录加载失败" onRetry={()=>void catalog.refetch()}/>}
          {!!latest.data?.failures.length && <RetryNotice message="部分报价读取失败" onRetry={latest.retry}/>}
          {(catalog.isPending || (!!preview.length && !latest.data)) && <p role="status">正在读取预览行情…</p>}
          {!!latest.data?.quotes.size && <Table className="data-table" aria-label="行情显示预览">
            <thead><tr><th>标的 / 交易日</th><th className="numeric">收盘价</th><th className="numeric">单日涨跌幅</th></tr></thead>
            <tbody>{preview.map(a=>{
            const row=latest.data?.quotes.get(a.id);
            if(!row) return null;
            const pct=row.daily_return;
            return <tr key={a.id}><td>{a.name||a.id} <small>{row.business_date}</small></td>
              <td className="numeric">{row.value??'—'}</td>
              <td className={'numeric '+(!pct?'':pct>0?'positive':'negative')}>{pct==null?'—':signedPercent(pct)}</td></tr>;
          })}</tbody></Table>}
        </div>
      </Card>
      <div className="preferences-actions"><Button onClick={() => setResetOpen(true)}>恢复默认显示</Button><Info label="偏好保存位置">显示偏好保存在当前浏览器。</Info></div>
    </div>
    {resetOpen && <Modal title="恢复默认显示？" onClose={() => setResetOpen(false)} footer={<><Button onClick={() => setResetOpen(false)}>取消</Button><Button variant="primary" onClick={() => {
      app.update(s => ({ ...s, prefs: { ...s.prefs, positiveGreen: false, compact: false } }), undefined, 'self');
      setResetOpen(false); app.notify('已恢复默认显示');
    }}>恢复默认</Button></>}><p>涨跌颜色将恢复为红涨绿跌，布局恢复为标准间距。</p></Modal>}
  </>;
}

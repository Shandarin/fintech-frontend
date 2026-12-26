import { Card } from '../../components/ui';
import { Table } from '../../components/ui/table';
import React from 'react';
import { dupont, sourceLink, type Period } from './model';

const pct = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '%';
const times = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 3 }) + ' 倍';

export function FinancialBreakdown({ selected, periods, scale, unit }: { selected: Period; periods: Period[]; scale:number; unit:string }) {
  const ratios = dupont(selected, periods);
  const sections = [['segment/', '业务分部收入'], ['product/', '产品与服务收入']] as const;
  return <>
    {ratios && <Card title="杜邦分析" action={<span className="filings-meta">{selected.end_date} · {ratios.parent ? '归母权益' : '合并权益'}</span>}
      subtitle="净利率乘以总资产周转率及权益乘数得到净资产收益率。总资产及权益使用期初、期末平均值。">
      <dl className="filings-dupont">
        <div><dt>净利率</dt><dd>{pct(ratios.margin)}</dd></div>
        <div><dt>总资产周转率</dt><dd>{times(ratios.turnover)}</dd></div>
        <div><dt>权益乘数</dt><dd>{times(ratios.leverage)}</dd></div>
        <div><dt>净资产收益率</dt><dd>{pct(ratios.roe)}</dd></div>
      </dl>
    </Card>}
    {sections.map(([prefix, label]) => {
      const rows = Object.entries(selected.facts).filter(([key]) => key.startsWith(prefix))
        .sort((a,b) => Number(b[1].value) - Number(a[1].value));
      if (!rows.length) return null;
      const max = Math.max(...rows.map(([,fact]) => Math.abs(Number(fact.value))));
      return <Card key={prefix} className="filings-breakdown" title={label}
        action={<span className="filings-meta">{selected.end_date} · {unit}</span>}
        subtitle="条形长度按披露项目的收入绝对值绘制。部分原件同时披露大类及其子项目，两者存在重叠。">
        <div className="table-scroll"><Table className="data-table"><thead><tr><th>{prefix === 'product/' ? '产品或服务' : '分部'}</th><th>收入规模</th><th className="numeric">收入</th></tr></thead>
          <tbody>{rows.map(([key, fact]) => <tr key={key}><td><a href={sourceLink(selected.filing, fact)} target="_blank" rel="noopener noreferrer">{fact.label}</a></td>
            <td><meter min={0} max={max || 1} value={Math.abs(Number(fact.value))} aria-label={fact.label + '收入绝对值'}/></td>
            <td className="numeric">{(Number(fact.value)/scale).toLocaleString('zh-CN', {maximumFractionDigits:3})}</td></tr>)}</tbody>
        </Table></div>
      </Card>;
    })}
  </>;
}

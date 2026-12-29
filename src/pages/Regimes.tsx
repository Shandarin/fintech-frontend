import React, { useEffect, useState } from 'react';
import { PageHead, Tabs } from '../components/ui';
import Evidence from '../features/replay/EvidencePanel';
import LiveReplay from './LiveReplay';
import RegimeHeatmap from '../features/replay/RegimeHeatmap';

const sections = [
  { id: '历史回放', label: '历史回放' }, { id: 'features', label: '市场研究' }, { id: '状态热力图', label: '状态热力图' }, { id: '研究证据', label: '研究证据' }, { id: '模型详情', label: '模型详情' },
];
function requestedSection() {
  const tab = new URLSearchParams(location.hash.split('?')[1]).get('tab');
  return tab === 'research' ? 'features' : tab === 'evidence' ? '研究证据' : tab === 'states' ? '状态热力图' : tab === 'model' ? '模型详情' : '历史回放';
}
export default function Regimes(): React.ReactElement {
  const [section, setSection] = useState(requestedSection);
  useEffect(() => {
    const changed = () => setSection(requestedSection());
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  function change(next: string) {
    const params = new URLSearchParams(location.hash.split('?')[1]);
    if (next === '历史回放') params.delete('tab');
    else params.set('tab', next === 'features' ? 'research' : next === '研究证据' ? 'evidence' : next === '状态热力图' ? 'states' : 'model');
    const nextHash = '#/regimes' + (params.size ? '?' + params : '');
    location.hash = nextHash;
    setSection(next);
  }
  return <>
    <PageHead title="市场回放"/>
    <Tabs items={sections} value={section} onChange={change}/>
    {section === '研究证据' ? <Evidence/> : section === '状态热力图' ? <RegimeHeatmap/> : <LiveReplay section={section}/>}
  </>;
}

import React, { useEffect, useRef, useState } from 'react';
import AccountPanel from './AccountPanel';
import { Menu } from '@base-ui/react/menu';
import notices from '../../THIRD_PARTY_NOTICES.md?raw';
import { useApp } from '../state/AppContext';
import { Brand, Icon } from './Icon';
import { IconButton, Modal, SearchBox } from './ui';
import { pages } from '../services/pagedApi';
import { MARKET_SHORTCUTS, NAV, SEARCH_DESTINATIONS } from '../config/navigation';
import { assetFromApi, type AssetRow } from '../features/market/assets';

const reportHref = '#/data?tab=financials';
const navLinks = NAV.map(n => ({ ...n, href: `#/${n.route}` }));
const report = MARKET_SHORTCUTS.find(item => item.href === reportHref);
const primaryLinks = navLinks.filter(n => n.group === 'market').flatMap(n =>
  n.route === 'data' && report ? [n, { ...n, href: report.href, name: report.title, icon: 'financials' }] : [n]
);
const tools = navLinks.filter(n => n.group === 'tools');

function showingFinancials() {
  return new URLSearchParams(window.location.hash.split('?')[1]).get('tab') === 'financials';
}

function CommandSearch({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [assets, setAssets] = useState<string[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    pages<AssetRow>('market-api/v1/assets', controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      const ids = rows.flatMap(row => {
        try {
          const asset = assetFromApi(row);
          return asset ? [asset.id] : [];
        } catch { return []; }
      });
      setAssets(ids);
      setStatus('ready');
    }).catch(() => { if (!controller.signal.aborted) setStatus('error'); });
    return () => controller.abort();
  }, [attempt]);

  const term = query.trim().toLowerCase();
  const destinations = SEARCH_DESTINATIONS.filter(n => !term || n.name.toLowerCase().includes(term));
  const matches = term ? assets.filter(id => id.toLowerCase().includes(term)).slice(0, 12) : [];

  function navigateResults(event: React.KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const links = Array.from(results.current?.querySelectorAll<HTMLAnchorElement>('a[href]') || []);
    if (!links.length) return;
    const index = links.indexOf(document.activeElement as HTMLAnchorElement);
    const typing = document.activeElement === input.current;
    if (!typing && index < 0) return;
    if (typing && event.key === 'Enter') {
      event.preventDefault();
      links[0].click();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? index + 1 : typing ? links.length - 1 : index - 1;
      if (next < 0 || next >= links.length) input.current?.focus();
      else links[next].focus();
    }
  }

  return <Modal title="搜索" onClose={onClose}>
    <div className="workbench-command" onKeyDown={navigateResults}>
      <SearchBox inputRef={input} value={query} onChange={setQuery} placeholder="资产名称、代码或功能"/>
      <div ref={results} className="command-results">
        {matches.length > 0 && <><h3>资产</h3>{matches.map(id =>
          <a key={id} href={`#/data?tab=history&asset=${encodeURIComponent(id)}`} onClick={onClose}>
            <Icon name="chart" size={16}/><span>{id}</span><Icon name="arrow" size={14}/>
          </a>
        )}</>}
        {destinations.length > 0 && <><h3>功能</h3>{destinations.map(n =>
          <a key={n.href} href={n.href} onClick={onClose}>
            <Icon name={n.href === reportHref ? 'financials' : n.icon} size={16}/>
            <span>{n.name}</span><Icon name="arrow" size={14}/>
          </a>
        )}</>}
        {term && status === 'loading' && <p className="search-status" role="status"><Icon name="refresh" className="spin" size={14}/>搜索中</p>}
        {term && status === 'error' && <div className="search-status" role="status">资产搜索暂不可用<button type="button" onClick={() => setAttempt(n => n + 1)}>重试</button></div>}
        {term && status === 'ready' && !destinations.length && !matches.length && <p className="search-status" role="status">未找到匹配结果</p>}
      </div>
    </div>
  </Modal>;
}

export function Shell({ children }: { children: React.ReactNode }) {
  const app = useApp();
  const [toolsOpen, setToolsOpen] = useState(false);
  const [overlay, setOverlay] = useState<'search' | 'navigation' | 'account' | 'notices' | null>(null);
  const [financialTab, setFinancialTab] = useState(showingFinancials);
  const current = app.route === 'data' && financialTab ? reportHref : `#/${app.route}`;
  const currentName = primaryLinks.find(n => n.href === current)?.name || NAV.find(n => n.route === app.route)?.name;
  const toolIsActive = tools.some(n => n.href === current);
  const shortcut = /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';

  useEffect(() => {
    function onShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setToolsOpen(false);
        setOverlay('search');
      }
    }
    function onNavigate() {
      setFinancialTab(showingFinancials());
      setToolsOpen(false);
      setOverlay(null);
    }
    window.addEventListener('keydown', onShortcut);
    window.addEventListener('hashchange', onNavigate);
    return () => {
      window.removeEventListener('keydown', onShortcut);
      window.removeEventListener('hashchange', onNavigate);
    };
  }, []);

  useEffect(() => {
    document.title = currentName ? `${currentName} · FinTech` : 'FinTech';
  }, [currentName]);

  useEffect(() => {
    if (overlay !== 'navigation' || !window.matchMedia) return;
    const desktop = window.matchMedia('(min-width: 851px)');
    const resize = () => { if (desktop.matches) setOverlay(null); };
    desktop.addEventListener('change', resize);
    return () => desktop.removeEventListener('change', resize);
  }, [overlay]);

  function closeMenus() { setToolsOpen(false); setOverlay(null); }

  return <div className="app-shell">
    <a className="skip-link" href="#main-content" onClick={e => { e.preventDefault(); document.getElementById('main-content')?.focus(); }}>跳转到内容</a>
    <header className="workbench-header">
      <div className="workbench-bar">
        <a href="#/overview" className="workbench-home" aria-label="FinTech 首页" onClick={closeMenus}><Brand/></a>
        <button className="workbench-search" type="button" aria-label="搜索资产与功能" aria-haspopup="dialog" onClick={() => setOverlay('search')}>
          <Icon name="search" size={15}/><span>搜索资产与功能</span><kbd>{shortcut}</kbd>
        </button>
        <div className="workbench-actions">
          <button className="workbench-user" type="button" aria-haspopup="dialog" aria-label={app.user ? '当前账号 ' + app.user.username : '账号登录'} onClick={() => setOverlay('account')}>
            <Icon name="user" size={15}/><span>{app.user?.username ?? '登录'}</span>
          </button>
          <a className="workbench-settings" href="#/settings" aria-label="显示设置" title="显示设置" aria-current={app.route === 'settings' ? 'page' : undefined}>
            <Icon name="settings" size={16}/>
          </a>
          <IconButton className="workbench-mobile-trigger" icon="menu" label="展开导航" aria-expanded={overlay === 'navigation'}
            aria-controls="mobile-navigation" aria-haspopup="dialog" onClick={() => setOverlay('navigation')}/>
        </div>
      </div>
    </header>
    <div className="workbench-body">
      <aside className="workbench-rail">
        <nav className="workbench-primary" aria-label="主要导航">
          <div className="workbench-nav-group">
            {primaryLinks.map(n => <a href={n.href} key={n.href} title={n.name} aria-current={n.href === current ? 'page' : undefined}>
              <Icon name={n.icon} size={15}/><span>{n.name}</span>
            </a>)}
          </div>
          <div className="workbench-nav-tools">
            <Menu.Root open={toolsOpen} onOpenChange={setToolsOpen} modal={false}>
              <Menu.Trigger className="workbench-tools-trigger" data-active={toolIsActive || undefined}>
                <Icon name="layers" size={15}/><span>工具</span><Icon name="down" size={12}/>
              </Menu.Trigger>
              <Menu.Portal><Menu.Positioner className="workbench-menu-positioner" side="right" align="end" sideOffset={8}>
                <Menu.Popup id="tools-navigation" className="workbench-menu" aria-label="工具">
                  {tools.map(n => <Menu.LinkItem key={n.href} href={n.href} label={n.name} closeOnClick aria-current={n.href === current ? 'page' : undefined}>
                    <Icon name={n.icon} size={15}/><span>{n.name}</span>
                    {n.href === current && <Icon name="check" size={13}/>}
                  </Menu.LinkItem>)}
                </Menu.Popup>
              </Menu.Positioner></Menu.Portal>
            </Menu.Root>
          </div>
        </nav>
      </aside>
      <div className="main-shell">
        <main id="main-content" tabIndex={-1} className="content" key={app.route}>{children}</main>
        <footer className="app-footer workbench-footer">
          <span>FinTech</span>
          <div><a href="#/data?tab=calendar">经济日历</a><a href="#/quality">数据管理</a><button type="button" onClick={() => setOverlay('notices')}>第三方声明</button></div>
        </footer>
      </div>
    </div>
    <div className="toast-stack" aria-live="polite">{app.toasts.map(t => <div key={t.id} className={`toast toast-${t.tone}`} role="status">
      <Icon name={t.tone === 'error' ? 'warning' : t.tone === 'success' ? 'check' : 'info'} size={18}/>
      <span>{t.message}</span><IconButton icon="close" label="关闭通知" onClick={() => app.dismissToast(t.id)}/>
    </div>)}</div>
    {overlay === 'navigation' && <Modal title="导航" onClose={closeMenus}>
      <nav id="mobile-navigation" className="workbench-mobile-menu" aria-label="移动导航">
        {[primaryLinks, tools].map((group, index) => <div key={index}>{group.map(n =>
          <a key={n.href} href={n.href} aria-current={n.href === current ? 'page' : undefined} onClick={closeMenus}>
            <Icon name={n.icon} size={17}/><span>{n.name}</span><Icon name={n.href === current ? 'check' : 'chevron'} size={14}/>
          </a>
        )}</div>)}
      </nav>
    </Modal>}
    {overlay === 'account' && <AccountPanel onClose={closeMenus}/>}
    {overlay === 'search' && <CommandSearch onClose={closeMenus}/>}
    {overlay === 'notices' && <Modal title="第三方声明" onClose={closeMenus}>
      <div className="license-credit"><strong>Highcharts Stock</strong><span>Highsoft AS</span><a href="https://www.highcharts.com/products/stock/" target="_blank" rel="noreferrer">产品与许可<Icon name="external" size={14}/></a></div>
      <details className="mt-4"><summary className="cursor-pointer font-medium">第三方组件及许可证全文</summary>
        <pre className="mt-3 text-xs leading-relaxed whitespace-pre-wrap break-words">{notices}</pre>
      </details>
    </Modal>}
  </div>;
}

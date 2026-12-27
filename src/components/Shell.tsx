import { Assistant } from './Assistant';
import React, { useEffect, useRef, useState } from 'react';
import AccountPanel from './AccountPanel';
import { Menu } from '@base-ui/react/menu';
import notices from '../../THIRD_PARTY_NOTICES.md?raw';
import { useApp } from '../state/AppContext';
import { Brand, Icon } from './Icon';
import { IconButton, Modal, SearchBox } from './ui';
import { DATA_PAGES, NAV, SEARCH_DESTINATIONS } from '../config/navigation';
import { assetLabel, searchAssets } from '../features/market/assets';
import { useSearchAssets } from '../features/market/queries';

const navLinks = NAV.map(n => ({ ...n, href: `#/${n.route}` }));
const primaryLinks = navLinks.filter(n => n.group === 'market').flatMap(n =>
  n.route === 'data' ? [n, ...DATA_PAGES.map(page => ({ ...n, href: page.href, name: page.title, icon: page.icon }))] : [n]
);
const tools = navLinks.filter(n => n.group === 'tools');

function currentDataLink() {
  const tab = new URLSearchParams(window.location.hash.split('?')[1]).get('tab');
  return DATA_PAGES.find(page => page.tab === tab)?.href ?? '#/data';
}

const quickLinks = primaryLinks.filter(n => ['#/overview','#/watchlist','#/data'].includes(n.href));
const moreLinks = primaryLinks.filter(n => !quickLinks.includes(n));
const common = ['#/watchlist','#/data?tab=history','#/screener','#/data?tab=calendar','#/data?tab=financials'];

function CommandSearch({ onClose, recent }: { recent:string[]; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const {data:assets=[],isPending,isError,refetch}=useSearchAssets();
  const status=isPending?'loading':isError?'error':'ready';
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);


  const term = query.trim().toLowerCase();
  const byHref = (href:string) => SEARCH_DESTINATIONS.filter(n => n.href === href);
  const destinations = term ? SEARCH_DESTINATIONS.filter(n => n.name.toLowerCase().includes(term))
    : [...recent, ...common.filter(href => !recent.includes(href))].flatMap(byHref);
  const matches = term ? searchAssets(assets, term).slice(0, 12) : [];

  function followResult() {
    history.replaceState({...history.state,searchReturn:window.scrollY},'');
    onClose();
  }

  function navigateResults(event: React.KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const links = Array.from(results.current?.querySelectorAll<HTMLAnchorElement>('a[href]') || []);
    if (!links.length) return;
    const index = links.indexOf(document.activeElement as HTMLAnchorElement);
    const typing = document.activeElement === input.current;
    if (!typing && index < 0) return;
    if (typing && event.key === 'Enter') {
      event.preventDefault();
      if(/^\d+$/.test(term) && matches.filter(a=>a.code?.split('.')[0]===term || a.id===term).length>1)links[0].focus();
      else links[0].click();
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
        {matches.length > 0 && <><h3>资产</h3>{matches.map(item =>
          <a key={item.id} href={`#/data?tab=history&asset=${encodeURIComponent(item.id)}`} onClick={followResult}>
            <Icon name="chart" size={16}/><span>{assetLabel(item)}</span><Icon name="arrow" size={14}/>
          </a>
        )}</>}
        {destinations.length > 0 && <>{destinations.map((n,i) => <React.Fragment key={n.href}>
          {i===0 && <h3>{term?'功能':recent.length?'最近访问':'常用功能'}</h3>}
          {!term && i>0 && i===recent.length && <h3>常用功能</h3>}
          <a href={n.href} onClick={followResult}>
            <Icon name={n.icon} size={16}/>
            <span>{n.name}</span><Icon name="arrow" size={14}/>
          </a></React.Fragment>
        )}</>}
        {term && status === 'loading' && <p className="search-status" role="status"><Icon name="refresh" className="spin" size={14}/>搜索中</p>}
        {term && status === 'error' && <div className="search-status" role="status">资产搜索暂不可用<button type="button" onClick={() => refetch()}>重试</button></div>}
        {term && status === 'ready' && !destinations.length && !matches.length && <p className="search-status" role="status">未找到匹配结果</p>}
      </div>
    </div>
  </Modal>;
}

export function Shell({ children }: { children: React.ReactNode }) {
  const app = useApp();
  const [toolsOpen, setToolsOpen] = useState(false);
  const [overlay, setOverlay] = useState<'search' | 'navigation' | 'account' | 'notices' | null>(null);
  const [recent,setRecent] = useState<string[]>([]);
  const [dataLink, setDataLink] = useState(currentDataLink);
  const current = app.route === 'data' ? dataLink : `#/${app.route}`;
  const inMore = !quickLinks.some(n=>n.href===current);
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
      const [path, params] = location.hash.split('?');
      const tab = new URLSearchParams(params).get('tab');
      const href = path==='#/data' && tab ? path+'?tab='+tab : path;
      const page = SEARCH_DESTINATIONS.find(n => n.href === (href==='#/data'?'#/data?tab=history':href));
      if (page) setRecent(old => [page.href, ...old.filter(item => item !== page.href)].slice(0,3));
      setDataLink(currentDataLink());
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
    document.title = currentName ? `${currentName} · MarketDots` : 'MarketDots';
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
        <a href="#/overview" className="workbench-home" aria-label="MarketDots 首页" onClick={closeMenus}><Brand/></a>
        <button className="workbench-search" type="button" aria-label="搜索资产与功能" aria-haspopup="dialog" onClick={() => setOverlay('search')}>
          <Icon name="search" size={15}/><span>搜索资产与功能</span><kbd>{shortcut}</kbd>
        </button>
        <div className="workbench-actions">
          <Assistant/>
          <button className="workbench-user" type="button" aria-haspopup="dialog" aria-label={app.user ? '当前账号 ' + app.user.username : '账号登录'} onClick={() => setOverlay('account')}>
            <Icon name="user" size={15}/><span>{app.user?.username ?? '登录'}</span>
          </button>
          <a className="workbench-settings" href="#/settings" aria-label="显示设置" title="显示设置" aria-current={app.route === 'settings' ? 'page' : undefined}>
            <Icon name="settings" size={16}/>
          </a>

        </div>
      </div>
      <nav className="mobile-quick" aria-label="常用导航">
        {quickLinks.map(n => <a key={n.href} href={n.href} aria-current={n.href===current?'page':undefined}>{n.route==='overview'?'总览':n.name}</a>)}
        <button type="button" aria-current={inMore?'page':undefined} aria-expanded={overlay==='navigation'} aria-label={inMore?'更多 · '+currentName:'更多'} aria-controls="mobile-navigation" aria-haspopup="dialog" onClick={()=>setOverlay('navigation')}>{inMore?currentName:'更多'} <Icon name="down" size={12}/></button>
      </nav>
    </header>
    <div className="workbench-body">
      <aside className="workbench-rail">
        <nav className="workbench-primary" aria-label="主要导航">
          <div className="workbench-nav-group">
            {primaryLinks.map(n => (
              <a href={n.href} key={n.href} title={n.name} aria-current={n.href === current ? 'page' : undefined}>
                <Icon name={n.icon} size={15}/><span>{n.name}</span>
              </a>
            ))}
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
          <span>MarketDots</span>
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
        {[moreLinks, tools].map((group, index) => <div key={index}>{group.map(n =>
          <a key={n.href} href={n.href} aria-current={n.href === current ? 'page' : undefined} onClick={closeMenus}>
            <Icon name={n.icon} size={17}/><span>{n.name}</span><Icon name={n.href === current ? 'check' : 'chevron'} size={14}/>
          </a>
        )}</div>)}
      </nav>
    </Modal>}
    {overlay === 'account' && <AccountPanel onClose={closeMenus}/>}
    {overlay === 'search' && <CommandSearch recent={recent} onClose={closeMenus}/>}
    {overlay === 'notices' && <Modal title="第三方声明" onClose={closeMenus}>
      <div className="license-credit"><strong>Highcharts Stock</strong><span>Highsoft AS</span><a href="https://www.highcharts.com/products/stock/" target="_blank" rel="noreferrer">产品与许可<Icon name="external" size={14}/></a></div>
      <details className="mt-4"><summary className="cursor-pointer font-medium">第三方组件及许可证全文</summary>
        <pre className="mt-3 text-xs leading-relaxed whitespace-pre-wrap break-words">{notices}</pre>
      </details>
    </Modal>}
  </div>;
}

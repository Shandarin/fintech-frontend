"""Run after both builds. Browser requests stay local, without finance or account fixtures."""
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'https://dashboard.test/'
KEY = 'fintech.preferences.v2'


def respond(route):
    path = urlsplit(route.request.url).path
    if path in ('/', '/portable'):
        file = 'dist/index.html' if path == '/' else 'RegimeLab-preview.html'
        route.fulfill(path=ROOT / file, content_type='text/html; charset=utf-8')
    elif path.startswith('/assets/') and path == '/assets/' + Path(path).name:
        route.fulfill(path=ROOT / 'dist' / path[1:])
    elif path.endswith('/market/latest'):
        route.fulfill(status=404, json={})
    elif route.request.method == 'GET':
        route.fulfill(json={'items': [], 'next_cursor': ''})
    else:
        route.fulfill(status=503, json={})


def button(page, name):
    return page.get_by_role('button', name=name, exact=True)


def edit(page):
    button(page, '更多操作').click()
    page.get_by_role('menuitem', name='自定义').click()
    button(page, '完成').wait_for()


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, channel=os.getenv('CHROMIUM_CHANNEL'),
                                executable_path=os.getenv('CHROMIUM_PATH'))
    context = browser.new_context(viewport={'width': 1440, 'height': 900})
    context.route('**/*', respond)
    errors = []
    context.on('page', lambda page: page.on('pageerror', lambda error: errors.append(str(error))))
    home, other = context.new_page(), context.new_page()
    for page, url in [(home, ORIGIN), (other, ORIGIN + 'portable')]:
        page.set_default_timeout(12000)
        page.goto(url)
        monitor = page.locator('[data-widget-id="monitoring"]')
        expect(monitor.locator('.monitor-event-row')).to_have_count(5)
        expect(monitor.get_by_text('待启用')).to_have_count(5)
        expect(monitor.get_by_role('link', name='招商银行发布财报 公司公告 · 待启用')).to_have_attribute(
            'href', '#/monitoring?new=1&preset=cmb')
        expect(page.get_by_role('link', name='新增监控')).to_have_attribute('href', '#/monitoring?new=1')
        expect(monitor.locator('.guest-market')).to_have_count(0)
        expect(page.locator('.realtime-table tbody tr')).to_have_count(10)
        expect(page.locator('.realtime-table thead th')).to_have_count(4)
        expect(page.locator('.benchmark,.dashboard-news-row,.highcharts-container')).to_have_count(0)
    print('PASS: both builds show default watchlist and monitoring with no fabricated prices')

    edit(other)
    button(home, '移除贵州茅台').click()
    expect(other.locator('.realtime-table tbody tr')).to_have_count(9)
    button(other, '完成').click()
    other.get_by_text('看板布局已更新', exact=True).wait_for()
    home.reload()
    expect(home.locator('.realtime-table tbody tr')).to_have_count(9)
    expect(button(home, '移除贵州茅台')).to_have_count(0)
    print('PASS: saving layout in another tab preserves watch changes after reload')

    edit(home)
    button(home, '添加卡片').click()
    button(home, '添加研究与工具卡片').click()
    button(home, '返回看板').click()
    home.locator('.dv-tabs-and-actions-container').filter(has=button(home, '上移研究与工具')).hover()
    button(home, '上移研究与工具').click()
    button(home, '恢复默认布局').click()
    button(home.get_by_role('dialog'), '取消').click()
    button(home, '完成').click()
    home.wait_for_function("key => JSON.parse(localStorage.getItem(key)).widgets.at(-2)==='tools'", arg=KEY)
    edit(home)
    button(home, '移除研究与工具卡片').click()
    button(home, '完成').click()
    home.wait_for_function("key => !JSON.parse(localStorage.getItem(key)).widgets.includes('tools')", arg=KEY)
    print('PASS: add, reorder, cancel reset and remove dashboard cards')

    other.evaluate("""key => {
      const prefs = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({...prefs, watchlist:[]}));
    }""", KEY)
    expect(home.locator('.realtime-table')).to_have_count(0)
    home.reload()
    home.set_viewport_size({'width': 390, 'height': 844})
    expect(home.locator('[data-widget-id="realtime-watchlist"]')).to_be_visible()
    for url in [ORIGIN, ORIGIN + '#/watchlist']:
        home.goto(url)
        button(home, '添加实时自选').click()
        expect(home.get_by_placeholder('例如 600036、招商银行、00700')).to_be_visible()
        home.keyboard.press('Escape')
        expect(home.get_by_role('dialog')).to_have_count(0)
        assert not home.evaluate('document.documentElement.scrollWidth > innerWidth')
    assert not errors, errors
    print('PASS: intentional empty watchlist keeps search on both mobile pages')
    browser.close()

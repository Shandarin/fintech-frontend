import React, { useEffect, useRef, useState } from 'react';
import { Menu } from '@base-ui/react/menu';
import { Button, Field, Modal } from '../../components/ui';
import { Input } from '../../components/ui/input';
import { isRecord, isText } from '../../lib/validation';
import { requestJson } from '../../services/httpClient';
import { parseAnalysis, type Analysis, type Filing } from './model';

export function FilingOcr({ filing, onResult, remove }: { remove: () => void; filing: Filing; onResult: (analysis: Analysis) => void }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [download, setDownload] = useState('');
  const request = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { request.current?.abort(); clearTimeout(timer.current); }, [filing.id]);

  function start(event: React.FormEvent) {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setProgress('正在连接 PaddleOCR'); setError(''); setDownload('');
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const query = params.size ? '?' + params.toString() : '';
    const path = 'filings/' + encodeURIComponent(filing.id) + '/ocr';
    async function step() {
      try {
        const { status, body } = await requestJson('/market-api/v1', path + query, {
          method: 'POST', body: {}, signal: controller.signal, timeoutMs: 120000,
        });
        if (controller.signal.aborted) return;
        if (status !== 200) {
          const message = isRecord(body) && isRecord(body.error) && isText(body.error.message) ? body.error.message :
            status === 401 || status === 403 ? '本地市场代理未获授权。' : '无法连接 OCR，请检查本地 API 和代理配置。';
          throw new Error(message);
        }
        if (!isRecord(body)) throw new Error('OCR 状态无效');
        if (body.state === 'done') {
          const result = parseAnalysis(body.analysis, filing, true);
          onResult(result); setDownload('/market-api/v1/' + path + '/markdown' + query);
          setProgress(''); request.current = null; return;
        }
        if ((body.state !== 'running' && body.state !== 'pending') || !Number.isInteger(body.completed) || !Number.isInteger(body.total))
          throw new Error('OCR 进度无效');
        setProgress('正在识别 · ' + body.completed + ' / ' + body.total + ' 页');
        timer.current = setTimeout(step, 5000);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error && cause.name !== 'AbortError' ? cause.message : '连接超时，再次识别可继续已有任务。');
          setProgress(''); request.current = null;
        }
      }
    }
    void step();
  }
  return <>
    <Menu.Root>
      <Menu.Trigger className="filing-more" aria-label={'更多操作 ' + filing.title}>{progress || (error ? '识别失败' : download ? '识别完成' : '更多')} ···</Menu.Trigger>
      <Menu.Portal><Menu.Positioner className="workbench-menu-positioner" align="end" sideOffset={4}>
        <Menu.Popup className="filing-actions">
          <Menu.Item onClick={() => setOpen(true)}>PaddleOCR 补充识别（可选）</Menu.Item>
          <Menu.Item onClick={remove}>移除财报</Menu.Item>
        </Menu.Popup>
      </Menu.Positioner></Menu.Portal>
    </Menu.Root>
    {open && <Modal title="PaddleOCR-VL-1.8 云端识别" onClose={() => setOpen(false)}>
    <div className="filing-ocr">
    <strong>{filing.title}</strong>
    <form onSubmit={start}>
      <Field label="起始页"><Input type="number" min={1} max={1400} value={from} placeholder="首页"
        disabled={!!progress} onChange={e => setFrom(e.target.value)}/></Field>
      <Field label="结束页"><Input type="number" min={Number(from) || 1} max={1400} value={to} placeholder="末页"
        disabled={!!progress} onChange={e => setTo(e.target.value)}/></Field>
      <Button type="submit" icon="file" busy={!!progress}>启动云端识别</Button>
    </form>
    <p>默认仅使用原生解析。启动后将此公开 PDF 提交至 AI Studio，补充缺失科目。页码留空时识别整份原件，按账户配额使用。</p>
    {progress && <p role="status">{progress}</p>}
    {error && <p role="alert" className="field-error">{error}</p>}
    {download && <p role="status">识别完成。<a href={download} download>下载逐页 Markdown</a></p>}
    </div></Modal>}
  </>;
}

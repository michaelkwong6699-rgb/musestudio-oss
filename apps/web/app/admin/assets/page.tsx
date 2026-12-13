'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Panel, Pill, act, useLoad } from '@/components/admin/kit';

const KINDS = ['pose', 'outfit', 'hair', 'makeup', 'scene'];
const blank = { kind: 'outfit', code: '', title: { en: '', zh: '' }, tags: '', ethnicity_hint: '', outfit_system: '', prompt_fragment: '', rating: 'sfw', source: 'own', license: 'own', status: 'active' };

export default function Assets() {
  const { data, reload } = useLoad<any>('/admin/assets');
  const [kind, setKind] = useState('');
  const [e, setE] = useState<any>(null);
  const items = (data?.items ?? []).filter((a: any) => !kind || a.kind === kind);
  const save = () => {
    const split = (v: any) => (Array.isArray(v) ? v : String(v).split(',').map((s) => s.trim()).filter(Boolean));
    act(() => api('/admin/assets', { body: { ...e, tags: split(e.tags), ethnicity_hint: split(e.ethnicity_hint), outfit_system: e.outfit_system || null } }), () => { setE(null); reload(); });
  };
  return (
    <div className="space-y-4">
      <PageTitle actions={<button className="btn-primary" onClick={() => setE(blank)}>新增素材</button>}>素材库</PageTitle>
      <p className="text-sm text-muted">姿势、服装、发型、妆容、场景。每条素材必须登记来源与授权；含未成年暗示的词（校服、萝莉等）会被拒绝。</p>
      {e && (
        <Panel title={e.id ? `编辑 ${e.code}` : '新增素材'}>
          <div className="grid gap-2 sm:grid-cols-3">
            <label><span className="label">类型</span><select className="input" value={e.kind} onChange={(x) => setE({ ...e, kind: x.target.value })}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
            <label><span className="label">代码</span><input className="input font-mono" value={e.code} onChange={(x) => setE({ ...e, code: x.target.value })} /></label>
            <label><span className="label">分级</span><select className="input" value={e.rating} onChange={(x) => setE({ ...e, rating: x.target.value })}>{['sfw', 'suggestive', 'nsfw'].map((k) => <option key={k}>{k}</option>)}</select></label>
            <label><span className="label">中文名</span><input className="input" value={e.title.zh} onChange={(x) => setE({ ...e, title: { ...e.title, zh: x.target.value } })} /></label>
            <label><span className="label">英文名</span><input className="input" value={e.title.en} onChange={(x) => setE({ ...e, title: { ...e.title, en: x.target.value } })} /></label>
            <label><span className="label">服装体系（可选）</span><input className="input" value={e.outfit_system ?? ''} onChange={(x) => setE({ ...e, outfit_system: x.target.value })} /></label>
            <label className="sm:col-span-3"><span className="label">提示词片段（英文）</span><input className="input" value={e.prompt_fragment} onChange={(x) => setE({ ...e, prompt_fragment: x.target.value })} /></label>
            <label><span className="label">标签（逗号分隔）</span><input className="input" value={Array.isArray(e.tags) ? e.tags.join(', ') : e.tags} onChange={(x) => setE({ ...e, tags: x.target.value })} /></label>
            <label><span className="label">适配人种（逗号分隔）</span><input className="input" value={Array.isArray(e.ethnicity_hint) ? e.ethnicity_hint.join(', ') : e.ethnicity_hint} onChange={(x) => setE({ ...e, ethnicity_hint: x.target.value })} /></label>
            <label><span className="label">状态</span><select className="input" value={e.status} onChange={(x) => setE({ ...e, status: x.target.value })}>{['active', 'hidden', 'retired'].map((k) => <option key={k}>{k}</option>)}</select></label>
            <label><span className="label">来源</span><input className="input" value={e.source} onChange={(x) => setE({ ...e, source: x.target.value })} /></label>
            <label><span className="label">授权</span><input className="input" value={e.license} onChange={(x) => setE({ ...e, license: x.target.value })} /></label>
            <div className="flex items-end justify-end gap-2"><button className="btn-ghost" onClick={() => setE(null)}>取消</button><button className="btn-primary" onClick={save}>保存</button></div>
          </div>
        </Panel>
      )}
      <div className="flex flex-wrap gap-2"><button className={`chip ${!kind ? 'chip-on' : ''}`} onClick={() => setKind('')}>全部</button>{KINDS.map((k) => <button key={k} className={`chip ${kind === k ? 'chip-on' : ''}`} onClick={() => setKind(k)}>{k}</button>)}</div>
      <div className="card overflow-x-auto"><table className="data"><thead><tr><th>类型</th><th>代码</th><th>名称</th><th>分级</th><th>提示词</th><th>来源 / 授权</th><th>状态</th><th /></tr></thead>
        <tbody>{items.map((a: any) => <tr key={a.id}><td>{a.kind}</td><td className="font-mono text-xs">{a.code}</td><td>{a.title.zh}<p className="text-xs text-muted">{a.title.en}</p></td><td><Pill v={a.rating} /></td><td className="max-w-xs truncate text-xs text-muted">{a.prompt_fragment}</td><td className="text-xs">{a.source} / {a.license}</td><td><Pill v={a.status} /></td><td><button className="btn-ghost" onClick={() => setE(a)}>编辑</button></td></tr>)}</tbody></table></div>
    </div>
  );
}

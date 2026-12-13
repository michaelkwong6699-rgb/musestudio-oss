'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Panel, act, useLoad } from '@/components/admin/kit';

const MODE: Record<string, [string, string]> = {
  blocked: ['禁止访问', 'bg-rose-500/20 text-rose-300'], sfw_only: ['仅 SFW', 'bg-sky-500/15 text-sky-300'],
  nsfw_with_av: ['NSFW 需第三方年龄验证', 'bg-amber-500/15 text-amber-300'], nsfw_self_declared: ['NSFW 自行声明年龄', 'bg-emerald-500/15 text-emerald-300'],
};
const blank = { country_code: '', subdivision: '', mode: 'nsfw_self_declared', min_age: 18, av_required: false, nsfw_min_level: 'L2', force_censor: false, warning_label: '', note: '' };

export default function Regions() {
  const { data, reload } = useLoad<any>('/admin/regions');
  const [e, setE] = useState<any>(null);
  const [q, setQ] = useState('');
  const items = (data?.items ?? []).filter((r: any) => !q || r.country_code.includes(q.toUpperCase()) || (r.note ?? '').includes(q));
  const save = () => act(() => api('/admin/regions', { method: 'PUT', body: { ...e, warning_label: e.warning_label || null, note: e.note || null } }), () => { setE(null); reload(); });
  return (
    <div className="space-y-4">
      <PageTitle actions={<button className="btn-primary" onClick={() => setE(blank)}>新增地区</button>}>地区策略</PageTitle>
      <p className="text-sm text-muted">IP 所在地与用户申报地取更严格者生效。中国大陆固定为禁止访问，无法修改。未列出的国家使用 <span className="font-mono">*</span> 默认策略。修改即时生效并写入审计日志。</p>
      {e && (
        <Panel title={e.id ? `编辑 ${e.country_code}${e.subdivision ? '-' + e.subdivision : ''}` : '新增地区'}>
          <div className="grid gap-2 sm:grid-cols-4">
            <label><span className="label">国家代码</span><input className="input uppercase" maxLength={2} value={e.country_code} onChange={(x) => setE({ ...e, country_code: x.target.value })} disabled={!!e.id} /></label>
            <label><span className="label">州 / 省（可选，如 TX）</span><input className="input uppercase" value={e.subdivision} onChange={(x) => setE({ ...e, subdivision: x.target.value })} disabled={!!e.id} /></label>
            <label><span className="label">模式</span><select className="input" value={e.mode} onChange={(x) => setE({ ...e, mode: x.target.value })}>{Object.entries(MODE).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label><span className="label">最低年龄</span><input className="input" type="number" min={18} max={21} value={e.min_age} onChange={(x) => setE({ ...e, min_age: Number(x.target.value) })} /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={e.av_required} onChange={(x) => setE({ ...e, av_required: x.target.checked })} />NSFW 需第三方年龄验证</label>
            <label><span className="label">NSFW 所需验证等级</span><select className="input" value={e.nsfw_min_level} onChange={(x) => setE({ ...e, nsfw_min_level: x.target.value })}><option>L2</option><option>L3</option></select></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={e.force_censor} onChange={(x) => setE({ ...e, force_censor: x.target.checked })} />强制打码（如日本）</label>
            <span />
            <label className="sm:col-span-2"><span className="label">警示标语（如台湾、香港）</span><input className="input" value={e.warning_label ?? ''} onChange={(x) => setE({ ...e, warning_label: x.target.value })} /></label>
            <label className="sm:col-span-2"><span className="label">备注 / 法律依据</span><input className="input" value={e.note ?? ''} onChange={(x) => setE({ ...e, note: x.target.value })} /></label>
            <div className="flex justify-end gap-2 sm:col-span-4"><button className="btn-ghost" onClick={() => setE(null)}>取消</button><button className="btn-primary" onClick={save}>保存</button></div>
          </div>
        </Panel>
      )}
      <input className="input max-w-xs" placeholder="搜索国家代码 / 备注" value={q} onChange={(x) => setQ(x.target.value)} />
      <div className="card overflow-x-auto"><table className="data"><thead><tr><th>地区</th><th>模式</th><th>年龄</th><th>验证</th><th>打码</th><th>警示</th><th>备注</th><th /></tr></thead>
        <tbody>{items.map((r: any) => (
          <tr key={r.id}><td className="font-mono">{r.country_code}{r.subdivision && `-${r.subdivision}`}</td><td><span className={`badge ${MODE[r.mode]?.[1]}`}>{MODE[r.mode]?.[0]}</span></td><td>{r.min_age}+</td><td>{r.av_required ? `需要 ${r.nsfw_min_level}` : '—'}</td><td>{r.force_censor ? '✓' : '—'}</td><td className="max-w-40 truncate text-xs">{r.warning_label ?? '—'}</td><td className="max-w-xs truncate text-xs text-muted">{r.note}</td>
            <td className="whitespace-nowrap">{!(r.country_code === 'CN' && !r.subdivision) && <><button className="btn-ghost mr-1" onClick={() => setE(r)}>编辑</button>{r.country_code !== '*' && <button className="btn-ghost" onClick={() => confirm(`删除 ${r.country_code} 策略？该地区将回落到默认策略。`) && act(() => api(`/admin/regions/${r.id}`, { method: 'DELETE' }), reload)}>删除</button>}</>}</td></tr>
        ))}</tbody></table></div>
    </div>
  );
}

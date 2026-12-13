'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useTaxonomy } from '@/lib/me';
import { PageTitle, Panel, Pill, act, fmt, useLoad } from '@/components/admin/kit';
import { useStaff } from '@/components/admin/staff';

function ProviderCard({ p, onChange }: { p: any; onChange: () => void }) {
  const staff = useStaff();
  const [cfg, setCfg] = useState(JSON.stringify(p.config, null, 2));
  const [sec, setSec] = useState('');
  const [note, setNote] = useState(p.aup_note ?? '');
  const [test, setTest] = useState<string>('');
  const patch = (body: any) => act(() => api(`/admin/providers/${p.key}`, { method: 'PATCH', body }), onChange);
  const c = p.effective_capabilities;
  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-semibold">{p.display_name} <span className="font-mono text-xs text-muted">{p.key} · {p.adapter}</span></p>
          <p className="mt-1 flex flex-wrap gap-1 text-xs">{p.enabled ? <Pill v="active" /> : <Pill v="disabled" />}{!p.health_ok && <Pill v="failed" />}{p.sfw_locked && <span className="badge bg-sky-500/15 text-sky-300">仅 SFW（服务商政策）</span>}{c.allowsNsfw && <span className="badge bg-rose-500/15 text-rose-300">NSFW</span>}{p.has_secrets && <span className="badge bg-white/10">已配置密钥</span>}</p></div>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={async () => { try { const r = await api(`/admin/providers/${p.key}/test`, { body: {} }); setTest(r.ok ? '✓ 健康检查通过' : '✗ 不可用'); onChange(); } catch (e: any) { setTest(e.message); } }}>健康检查</button>
          <button className={p.enabled ? 'btn-danger' : 'btn-primary'} onClick={() => patch({ enabled: !p.enabled })}>{p.enabled ? '停用' : '启用'}</button>
        </div>
      </div>
      {test && <p className="text-sm">{test}</p>}
      <p className="text-xs text-muted">最高 {c.maxResolution}px · 比例 {c.aspectRatios.join(' ')} · 成本 ${c.costPerImageUsd}/张 · 加价 ×{p.markup} · 优先级 {p.priority} · 最近检查 {fmt(p.health_checked_at)}</p>
      <details><summary className="cursor-pointer text-sm text-muted">配置 / 密钥 / AUP 审查</summary>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div><span className="label">非敏感配置（JSON：模型、端点等）</span><textarea className="input min-h-28 font-mono text-xs" value={cfg} onChange={(e) => setCfg(e.target.value)} /><button className="btn-ghost mt-1" onClick={() => { try { patch({ config: JSON.parse(cfg) }); } catch { alert('JSON 无效'); } }}>保存配置</button></div>
          <div className="space-y-3">
            {staff?.perms.includes('providers.secrets') && <div><span className="label">密钥（JSON，加密存储，保存后不可读回）</span><textarea className="input min-h-16 font-mono text-xs" placeholder='{"api_key":"..."}' value={sec} onChange={(e) => setSec(e.target.value)} /><button className="btn-ghost mt-1" onClick={() => { try { patch({ secrets: JSON.parse(sec) }); setSec(''); } catch { alert('JSON 无效'); } }}>保存密钥</button></div>}
            <div><span className="label">AUP / 服务条款审查记录（启用真实 Provider 前必填）{p.aup_reviewed_at && ` · 已审查 ${fmt(p.aup_reviewed_at)}`}</span><textarea className="input min-h-16 text-xs" value={note} onChange={(e) => setNote(e.target.value)} /><button className="btn-ghost mt-1" onClick={() => patch({ aup_reviewed: true, aup_note: note })}>记录审查</button></div>
          </div>
        </div>
      </details>
    </div>
  );
}

export default function Providers() {
  const { data, reload } = useLoad<any>('/admin/providers');
  const { data: rules, reload: rr } = useLoad<any>('/admin/routing-rules');
  const tx = useTaxonomy();
  const [sim, setSim] = useState({ ethnicity: ['japanese'], style: 'photoreal', rating: 'sfw', resolution: 'standard' });
  const [simRes, setSimRes] = useState<any>(null);
  const [edit, setEdit] = useState<any>(null);
  const blank = { name: '', priority: 100, provider_key: '', fallback_keys: [], enabled: true, match: {} };
  const saveRule = () => { try { const b = { ...edit, match: typeof edit.match === 'string' ? JSON.parse(edit.match) : edit.match, fallback_keys: typeof edit.fallback_keys === 'string' ? edit.fallback_keys.split(',').map((s: string) => s.trim()).filter(Boolean) : edit.fallback_keys }; const { id, created_at, updated_at, ...body } = b; act(() => api(id ? `/admin/routing-rules/${id}` : '/admin/routing-rules', { method: id ? 'PUT' : 'POST', body }), () => { setEdit(null); rr(); }); } catch { alert('匹配条件 JSON 无效'); } };
  return (
    <div className="space-y-5">
      <PageTitle>Provider 与路由</PageTitle>
      <p className="text-sm text-muted">按「人种 / 风格 / 分级」把请求路由到不同的外部生成 API。OpenAI、Gemini 等服务商政策禁止色情内容，已锁定为仅 SFW；被服务商拒绝的请求不会自动换到别家重试。</p>
      <div className="grid gap-3 xl:grid-cols-2">{data?.items.map((p: any) => <ProviderCard key={p.key} p={p} onChange={reload} />)}</div>
      <Panel title="路由规则（按优先级从小到大匹配第一条）" actions={<button className="btn-ghost" onClick={() => setEdit(blank)}>新增规则</button>}>
        <table className="data"><thead><tr><th>优先级</th><th>名称</th><th>匹配</th><th>主 Provider</th><th>备选</th><th>启用</th><th /></tr></thead>
          <tbody>{rules?.items.map((r: any) => <tr key={r.id}><td>{r.priority}</td><td>{r.name}</td><td className="font-mono text-[11px]">{JSON.stringify(r.match)}</td><td>{r.provider_key}</td><td>{r.fallback_keys.join(', ')}</td><td>{r.enabled ? '✓' : '—'}</td>
            <td className="whitespace-nowrap"><button className="btn-ghost mr-1" onClick={() => setEdit({ ...r, match: JSON.stringify(r.match), fallback_keys: r.fallback_keys.join(', ') })}>编辑</button><button className="btn-ghost" onClick={() => confirm('删除该规则？') && act(() => api(`/admin/routing-rules/${r.id}`, { method: 'DELETE' }), rr)}>删除</button></td></tr>)}</tbody></table>
        {edit && (
          <div className="mt-4 grid gap-2 rounded-lg bg-panel2 p-3 sm:grid-cols-2">
            <label><span className="label">名称</span><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label><span className="label">优先级</span><input className="input" type="number" value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: Number(e.target.value) })} /></label>
            <label><span className="label">主 Provider</span><select className="input" value={edit.provider_key} onChange={(e) => setEdit({ ...edit, provider_key: e.target.value })}><option value="">—</option>{data?.items.map((p: any) => <option key={p.key}>{p.key}</option>)}</select></label>
            <label><span className="label">备选（逗号分隔）</span><input className="input" value={typeof edit.fallback_keys === 'string' ? edit.fallback_keys : edit.fallback_keys.join(', ')} onChange={(e) => setEdit({ ...edit, fallback_keys: e.target.value })} /></label>
            <label className="sm:col-span-2"><span className="label">{'匹配条件 JSON，例如 {"ethnicity_any":["japanese"],"rating":["nsfw"],"style":["anime"]}'}</span><input className="input font-mono text-xs" value={typeof edit.match === 'string' ? edit.match : JSON.stringify(edit.match)} onChange={(e) => setEdit({ ...edit, match: e.target.value })} /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.enabled} onChange={(e) => setEdit({ ...edit, enabled: e.target.checked })} />启用</label>
            <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={() => setEdit(null)}>取消</button><button className="btn-primary" onClick={saveRule}>保存</button></div>
          </div>
        )}
      </Panel>
      <Panel title="路由模拟器">
        <div className="grid gap-2 sm:grid-cols-5">
          <select className="input" value={sim.ethnicity[0]} onChange={(e) => setSim({ ...sim, ethnicity: [e.target.value] })}>{tx?.ethnicities.map((o: any) => <option key={o.code} value={o.code}>{o.label.zh}</option>)}</select>
          <select className="input" value={sim.style} onChange={(e) => setSim({ ...sim, style: e.target.value })}>{tx?.styles.map((o: any) => <option key={o.code} value={o.code}>{o.label.zh}</option>)}</select>
          <select className="input" value={sim.rating} onChange={(e) => setSim({ ...sim, rating: e.target.value })}>{['sfw', 'suggestive', 'nsfw'].map((r) => <option key={r}>{r}</option>)}</select>
          <select className="input" value={sim.resolution} onChange={(e) => setSim({ ...sim, resolution: e.target.value })}>{['standard', 'hd'].map((r) => <option key={r}>{r}</option>)}</select>
          <button className="btn-primary" onClick={() => act(async () => setSimRes(await api('/admin/routing/simulate', { body: sim })))}>模拟</button>
        </div>
        {simRes && <div className="mt-3 text-sm"><p>命中规则：<b>{simRes.rule ?? '无（使用默认优先级）'}</b></p><p>候选顺序：{simRes.candidates.length ? simRes.candidates.join(' → ') : <span className="text-rose-300">无可用 Provider（请求会失败并退款）</span>}</p>{simRes.skipped?.length > 0 && <ul className="mt-1 text-xs text-muted">{simRes.skipped.map((s: any, i: number) => <li key={i}>跳过 {s.key}：{s.reason}</li>)}</ul>}</div>}
      </Panel>
    </div>
  );
}

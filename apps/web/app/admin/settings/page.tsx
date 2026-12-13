'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Panel, act, useLoad } from '@/components/admin/kit';

const GROUPS: [string, string, string[]][] = [
  ['法律主体（离岸公司注册后填写，会显示在条款、隐私政策和页脚）', 'legal', ['legal_entity_name', 'legal_entity_jurisdiction', 'legal_entity_address', 'legal_entity_reg_no', 'dmca_agent', 'legal_pages_draft']],
  ['站点与联系方式', 'site', ['site_name', 'support_email', 'legal_email']],
  ['计费与风控', 'billing', ['signup_bonus_credits', 'pricing', 'risk_thresholds']],
];
const LABEL: Record<string, string> = {
  legal_entity_name: '公司名称', legal_entity_jurisdiction: '注册地', legal_entity_address: '注册地址', legal_entity_reg_no: '注册号', dmca_agent: 'DMCA 指定代理人', legal_pages_draft: '法律页面显示「草稿」横幅',
  site_name: '站点名称', support_email: '客服邮箱', legal_email: '法务邮箱', signup_bonus_credits: '注册赠送积分（仅可用于 SFW）', pricing: '单张生成积分价格', risk_thresholds: '风控阈值（24 小时内未成年拦截次数达到即自动暂停，范围 1–5）',
};

function SettingRow({ k, v, onSaved }: { k: string; v: any; onSaved: () => void }) {
  const isObj = typeof v === 'object' && v !== null;
  const [val, setVal] = useState(isObj ? JSON.stringify(v, null, 2) : v);
  useEffect(() => setVal(isObj ? JSON.stringify(v, null, 2) : v), [v, isObj]);
  const save = (value: any) => act(() => api(`/admin/settings/${k}`, { method: 'PUT', body: { value } }), onSaved);
  const pending = typeof v === 'string' && v.includes('pending');
  return (
    <div className="grid gap-2 border-b border-line py-3 last:border-0 sm:grid-cols-[16rem_1fr_auto] sm:items-start">
      <span className="text-sm">{LABEL[k] ?? k}{pending && <span className="badge ml-2 bg-amber-500/15 text-amber-300">待填写</span>}<p className="font-mono text-[11px] text-muted">{k}</p></span>
      {typeof v === 'boolean' ? <input type="checkbox" className="mt-1 justify-self-start" checked={val} onChange={(e) => { setVal(e.target.checked); save(e.target.checked); }} />
        : isObj ? <textarea className="input min-h-24 font-mono text-xs" value={val} onChange={(e) => setVal(e.target.value)} />
          : <input className="input" type={typeof v === 'number' ? 'number' : 'text'} value={val} onChange={(e) => setVal(e.target.value)} />}
      {typeof v !== 'boolean' && <button className="btn-ghost" onClick={() => { try { save(isObj ? JSON.parse(val) : typeof v === 'number' ? Number(val) : val); } catch { alert('JSON 无效'); } }}>保存</button>}
    </div>
  );
}

export default function Settings() {
  const { data, reload } = useLoad<any>('/admin/settings');
  if (!data) return <p className="text-muted">加载中…</p>;
  return (
    <div className="space-y-4">
      <PageTitle>站点与主体设置</PageTitle>
      {GROUPS.map(([title, id, keys]) => <Panel key={id} title={title}>{keys.filter((k) => k in data.values).map((k) => <SettingRow key={k} k={k} v={data.values[k]} onSaved={reload} />)}</Panel>)}
    </div>
  );
}

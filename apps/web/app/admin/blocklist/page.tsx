'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Panel, act, useLoad } from '@/components/admin/kit';

const CATS = ['minor', 'real_person', 'non_consensual', 'illegal', 'violence', 'bestiality', 'incest', 'other'];

export default function Blocklist() {
  const { data, reload } = useLoad<any>('/admin/blocklist');
  const [n, setN] = useState({ term: '', lang: 'any', category: 'minor', match_mode: 'contains' });
  const [text, setText] = useState(''); const [res, setRes] = useState<any>(null);
  const [cat, setCat] = useState('');
  const items = (data?.items ?? []).filter((t: any) => !cat || t.category === cat);
  return (
    <div className="space-y-4">
      <PageTitle>违规词库</PageTitle>
      <Panel title="测试器（经过与线上相同的归一化：全角、谐音数字、分隔符、多语言）">
        <div className="flex gap-2"><input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="输入一段提示词测试" /><button className="btn-primary" onClick={() => act(async () => setRes(await api('/admin/blocklist/test', { body: { text } })))}>测试</button></div>
        {res && <div className="mt-2 text-sm">{res.hits.length || res.underage_numbers.length ? <p className="text-rose-300">命中：{res.hits.map((h: any) => `${h.term}（${h.category}）`).join('、')} {res.underage_numbers.length > 0 && `· 未成年数字 ${res.underage_numbers.join(', ')}`}</p> : <p className="text-emerald-300">未命中</p>}</div>}
      </Panel>
      <Panel title="新增词条">
        <form className="grid gap-2 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); act(() => api('/admin/blocklist', { body: n }), () => { setN({ ...n, term: '' }); reload(); }); }}>
          <input className="input sm:col-span-2" placeholder="词条" value={n.term} onChange={(e) => setN({ ...n, term: e.target.value })} />
          <select className="input" value={n.category} onChange={(e) => setN({ ...n, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
          <select className="input" value={n.match_mode} onChange={(e) => setN({ ...n, match_mode: e.target.value })}>{['contains', 'word', 'regex'].map((c) => <option key={c}>{c}</option>)}</select>
          <button className="btn-primary">添加</button>
        </form>
      </Panel>
      <div className="flex flex-wrap gap-2"><button className={`chip ${!cat ? 'chip-on' : ''}`} onClick={() => setCat('')}>全部 {data?.items.length}</button>{CATS.map((c) => <button key={c} className={`chip ${cat === c ? 'chip-on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>
      <div className="card overflow-x-auto"><table className="data"><thead><tr><th>词条</th><th>语言</th><th>分类</th><th>匹配</th><th>启用</th></tr></thead>
        <tbody>{items.map((t: any) => <tr key={t.id}><td className="font-mono">{t.term}</td><td>{t.lang}</td><td>{t.category}</td><td>{t.match_mode}</td><td><input type="checkbox" checked={t.enabled} onChange={(e) => act(() => api(`/admin/blocklist/${t.id}`, { method: 'PATCH', body: { enabled: e.target.checked } }), reload)} /></td></tr>)}</tbody></table></div>
    </div>
  );
}

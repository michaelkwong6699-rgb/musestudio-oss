'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Pill, act, fmt, useLoad } from '@/components/admin/kit';
import { ImageReview } from '@/components/admin/ImageReview';

function Images() {
  const sp = useSearchParams();
  const [f, setF] = useState({ status: '', visibility: '', rating: '', user_id: sp.get('user_id') ?? '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, reload } = useLoad<any>(`/admin/images?${qs}`);
  const patch = (id: string, body: any) => act(() => api(`/admin/images/${id}`, { method: 'PATCH', body }), reload);
  const mod = (id: string, action: string) => { const reason = prompt('原因'); if (reason) act(() => api('/admin/moderation/actions', { body: { target_type: 'image', target_id: id, action, reason } }), reload); };
  return (
    <div>
      <PageTitle>图片与图库</PageTitle>
      <div className="mb-4 grid gap-2 sm:grid-cols-4">
        <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">所有状态</option>{['visible', 'hidden', 'removed', 'quarantined'].map((s) => <option key={s}>{s}</option>)}</select>
        <select className="input" value={f.visibility} onChange={(e) => setF({ ...f, visibility: e.target.value })}><option value="">所有可见性</option>{['private', 'public', 'gallery'].map((s) => <option key={s}>{s}</option>)}</select>
        <select className="input" value={f.rating} onChange={(e) => setF({ ...f, rating: e.target.value })}><option value="">所有分级</option>{['sfw', 'suggestive', 'nsfw'].map((s) => <option key={s}>{s}</option>)}</select>
        <input className="input" placeholder="用户 ID" value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {data?.items.map((i: any) => (
          <div key={i.id} className="card space-y-2 p-2">
            <ImageReview id={i.id} small />
            <div className="flex flex-wrap gap-1 text-xs"><Pill v={i.status} /><Pill v={i.rating} /><Pill v={i.visibility} />{i.is_featured && <span className="badge bg-accent/20 text-accent">精选</span>}<span className="text-muted">年龄估计 {i.age_estimate_min ?? '—'}</span></div>
            <p className="text-[11px] text-muted">{i.style} · {i.ethnicity?.join(', ')} · {fmt(i.created_at)}</p>
            {i.status === 'visible' && <div className="flex flex-wrap gap-1">
              <button className="btn-ghost px-2 py-1 text-xs" onClick={() => patch(i.id, { is_featured: !i.is_featured })}>{i.is_featured ? '取消精选' : '设为精选'}</button>
              {i.visibility !== 'gallery' && <button className="btn-ghost px-2 py-1 text-xs" onClick={() => patch(i.id, { visibility: 'gallery' })}>进图库</button>}
              {i.visibility === 'gallery' && <button className="btn-ghost px-2 py-1 text-xs" onClick={() => patch(i.id, { visibility: 'public' })}>移出图库</button>}
              <button className="btn-ghost px-2 py-1 text-xs" onClick={() => mod(i.id, 'hide')}>隐藏</button>
            </div>}
            {i.status !== 'visible' && <button className="btn-ghost px-2 py-1 text-xs" onClick={() => mod(i.id, 'restore')}>恢复</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
export default function Page() { return <Suspense><Images /></Suspense>; }

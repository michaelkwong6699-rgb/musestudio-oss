'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useDemo } from '@/lib/demo';
import { useI18n } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { ErrorText, useAction } from '@/components/Form';

const REASONS: [string, string][] = [['minor', 'Appears to depict a minor / 疑似未成年'], ['real_person', 'Depicts a real person / 真实人物'], ['non_consensual', 'Non-consensual or violent / 非自愿或暴力'], ['illegal', 'Illegal content / 违法内容'], ['other', 'Other / 其他']];

export function ReportButton({ targetType, targetId }: { targetType: 'image' | 'character' | 'user'; targetId: string }) {
  const { t } = useI18n();
  const { me } = useMe();
  const demo = useDemo();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('minor');
  const [detail, setDetail] = useState('');
  const [done, setDone] = useState(false);
  const a = useAction();
  if (!me || demo) return null;
  const submit = () => a.run(async () => { await api('/reports', { body: { target_type: targetType, target_id: targetId, reason, detail } }); setDone(true); });
  return (
    <>
      <button className="btn-ghost text-rose-300" onClick={() => setOpen(true)}>⚑ {t('img.report')}</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setOpen(false)}>
          <div className="card w-full max-w-md space-y-3 p-5" onClick={(e) => e.stopPropagation()}>
            {done ? <p>Thank you — our safety team will review this. 感谢举报，我们会尽快处理。</p> : (<>
              <h3 className="font-semibold">{t('img.report')}</h3>
              {REASONS.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="radio" checked={reason === k} onChange={() => setReason(k)} /> {l}</label>)}
              <textarea className="input" rows={3} maxLength={2000} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="Details (optional)" />
              <ErrorText error={a.error} />
              <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</button><button className="btn-danger" onClick={submit} disabled={a.busy}>{t('common.submit')}</button></div>
            </>)}
          </div>
        </div>
      )}
    </>
  );
}

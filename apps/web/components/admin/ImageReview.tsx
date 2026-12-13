'use client';
import { useState } from 'react';

/** Image is blurred server-side by default; "reveal" is audited and never works for CSAM-suspected items. */
export function ImageReview({ id, small }: { id: string; small?: boolean }) {
  const [reveal, setReveal] = useState(false);
  return (
    <div className="relative inline-block">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/v1/admin/images/${id}/view${reveal ? '?reveal=1' : ''}`} alt="" className={`${small ? 'h-40' : 'max-h-[28rem]'} rounded-lg bg-panel2`} />
      {!reveal && <button className="btn-ghost absolute bottom-2 left-2 text-xs" onClick={() => confirm('查看清晰原图会被记录到审计日志。继续？') && setReveal(true)}>查看原图（留痕）</button>}
    </div>
  );
}

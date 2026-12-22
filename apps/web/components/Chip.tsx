'use client';
import type { ReactNode } from 'react';

/** Selectable option. A real button, so it works from the keyboard and inside a disabled <fieldset>. */
export const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={`chip ${on ? 'chip-on' : ''}`}>{children}</button>
);

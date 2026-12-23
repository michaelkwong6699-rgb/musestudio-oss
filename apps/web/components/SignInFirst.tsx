'use client';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n';
import { useMe } from '@/lib/me';

/** Shown instead of a personal page: nothing yet while we find out who is visiting, then a link to sign in. */
export function SignInFirst() {
  const { t } = useI18n();
  const { loading } = useMe();
  return <p className="text-muted">{loading ? '…' : <Link href="/login" className="text-accent">{t('nav.login')}</Link>}</p>;
}

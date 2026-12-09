/**
 * Confirms email verification / email change links.
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AuthShell } from './AuthShell';
import { Alert, Button, Skeleton } from '../../components/ui';
import { api } from '../../api/client';

export default function VerifyEmail() {
  const token = useSearchParams()[0].get('token') ?? '';
  const [state, setState] = useState<'loading' | 'ok' | 'changed' | 'bad'>('loading');
  // React StrictMode runs effects twice in development; the token is single-use, so only send it once.
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (!token) return setState('bad');
    if (sent.current === token) return;
    sent.current = token;
    api<{ emailChanged?: boolean }>('/auth/verify-email', { method: 'POST', body: { token } }).then((r) => setState(r?.emailChanged ? 'changed' : 'ok')).catch(() => setState('bad'));
  }, [token]);
  return (
    <AuthShell title="Email confirmation">
      {state === 'loading' && <Skeleton className="h-10" />}
      {state === 'ok' && <div className="space-y-4"><Alert kind="success">Your email is confirmed.</Alert><Link to="/login"><Button className="w-full">Sign in</Button></Link></div>}
      {state === 'changed' && <div className="space-y-4"><Alert kind="success">Your email address has been updated. Use it the next time you sign in.</Alert><a href="/account/settings"><Button className="w-full">Back to my account</Button></a></div>}
      {state === 'bad' && <Alert>This link is invalid or has expired. Try signing in to get a new confirmation email.</Alert>}
    </AuthShell>
  );
}

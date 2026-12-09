/**
 * Request a password-reset email.
 */
import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthShell, fieldErr } from './AuthShell';
import { Alert, Button, Input } from '../../components/ui';
import { SpamFolderNotice } from '../../components/SpamFolderNotice';
import { api, ApiError } from '../../api/client';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/auth/forgot-password', { method: 'POST', body: { email } }); setDone(true); }
    catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
  }
  return (
    <AuthShell title="Reset your password" subtitle="Enter your email and we'll send you a link. Guests who bought without an account can use this to set a password."
      footer={<Link className="font-semibold text-brand" to="/login">Back to sign in</Link>}>
      {done ? <div className="space-y-4"><Alert kind="success">If that email has an account, a link is on its way. It expires in 1 hour.</Alert><SpamFolderNotice /></div> : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {err && !err.fields && <Alert>{err.message}</Alert>}
          <Input label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={fieldErr(err, 'email')} required />
          <Button type="submit" loading={busy} className="w-full">Send reset link</Button>
        </form>)}
    </AuthShell>
  );
}

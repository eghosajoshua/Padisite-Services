/**
 * Create a customer account.
 */
import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { AuthShell, fieldErr } from "./AuthShell";
import { Alert, Button, Input } from "../../components/ui";
import { SpamFolderNotice } from "../../components/SpamFolderNotice";
import { api, ApiError } from "../../api/client";

export default function Register() {
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/auth/register", { method: "POST", body: f });
      setDone(true);
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <AuthShell title="Check your email">
        <div className="space-y-4">
          <p className="text-sm">
            We sent a message to <b>{f.email}</b>. Open the link inside to
            confirm your address. If you already ordered a website as a guest,
            the same link also unlocks your purchases.
          </p>
          <SpamFolderNotice />
        </div>
      </AuthShell>
    );
  return (
    <AuthShell
      title="Create your account"
      subtitle="Buying doesn't require an account. Create one to keep your website projects and services in one place."
      footer={
        <>
          Have an account?{" "}
          <Link className="font-semibold text-brand" to="/login">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && !err.fields && <Alert>{err.message}</Alert>}
        <Input
          label="Full name"
          autoComplete="name"
          value={f.name}
          onChange={set("name")}
          error={fieldErr(err, "name")}
          required
        />
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          value={f.email}
          onChange={set("email")}
          error={fieldErr(err, "email")}
          required
        />
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          value={f.password}
          onChange={set("password")}
          minLength={8}
          hint="At least 8 characters."
          error={fieldErr(err, "password")}
          required
        />
        <Button type="submit" loading={busy} className="w-full">
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}

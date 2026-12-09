/**
 * Sign in; returns to the page that required sign-in.
 */
import { FormEvent, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AuthShell, fieldErr } from "./AuthShell";
import { Alert, Button, Input } from "../../components/ui";
import { SpamFolderNotice } from "../../components/SpamFolderNotice";
import { useAuth } from "../../context/AuthContext";
import { api, ApiError } from "../../api/client";

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const u = await login(email, password);
      nav(from ?? (u.role === "customer" ? "/account" : "/admin"), {
        replace: true,
      });
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Sign in"
      footer={
        <>
          New here?{" "}
          <Link className="font-semibold text-brand" to="/register">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err && <Alert>{err.message}</Alert>}
        {err?.code === "EMAIL_NOT_VERIFIED" && !resent && (
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={async () => {
              await api("/auth/resend-verification", {
                method: "POST",
                body: { email },
              }).catch(() => {});
              setResent(true);
            }}
          >
            Resend confirmation email
          </Button>
        )}
        {resent && (
          <div className="space-y-3">
            <Alert kind="success">
              Check your inbox for a new confirmation link.
            </Alert>
            <SpamFolderNotice />
          </div>
        )}
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldErr(err, "email")}
          required
        />
        <div className="relative">
          <Input
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            inputClassName="pr-12"
            required
          />
        </div>
        <div className="text-right text-sm">
          <Link className="font-medium text-brand" to="/forgot-password">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" loading={busy} className="w-full">
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}

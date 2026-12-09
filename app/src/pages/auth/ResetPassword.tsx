/**
 * Set a new password from an emailed link.
 */
import { FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AuthShell, fieldErr } from "./AuthShell";
import { Alert, Button, Input } from "../../components/ui";
import { api, ApiError } from "../../api/client";

/** Also used to activate guest accounts created at checkout. */
export default function ResetPassword() {
  const token = useSearchParams()[0].get("token") ?? "";
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/auth/reset-password", {
        method: "POST",
        body: { token, password },
      });
      setDone(true);
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }
  if (!token)
    return (
      <AuthShell title="Link not valid">
        <Alert>This link is missing its token. Request a new one.</Alert>
      </AuthShell>
    );
  return (
    <AuthShell title="Choose a password">
      {done ? (
        <div className="space-y-4">
          <Alert kind="success">Password saved and email confirmed.</Alert>
          <Link to="/login">
            <Button className="w-full">Sign in</Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {err && !err.fields && (
            <Alert>
              {err.message}{" "}
              <Link className="font-semibold underline" to="/forgot-password">
                Request a new link
              </Link>
            </Alert>
          )}
          <Input
            label="New password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            hint="At least 8 characters."
            error={fieldErr(err, "password")}
            required
          />
          <Button type="submit" loading={busy} className="w-full">
            Save password
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

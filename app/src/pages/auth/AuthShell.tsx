/**
 * Shared layout and field-error helper for auth pages.
 */
import { ReactNode } from 'react';
import { Card } from '../../components/ui';

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md animate-fade-up px-4 py-10 sm:py-16">
      <h1 className="text-3xl font-extrabold">{title}</h1>
      {subtitle && <p className="mt-1.5 text-sm text-mute">{subtitle}</p>}
      <Card className="mt-6 shadow-lg">{children}</Card>
      {footer && <p className="mt-5 text-center text-sm text-mute">{footer}</p>}
    </div>
  );
}

export const fieldErr = (e: unknown, key: string) => (e as any)?.fields?.[key] as string | undefined;

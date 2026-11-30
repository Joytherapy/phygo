"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { useEntryLang, useSetEntryLang } from "@/lib/i18n/useEntryLang";
import { ENTRY_STRINGS, localizeAuthError } from "@/lib/i18n/entryStrings";
import { BrandSymbol } from "@/components/BrandMark";
import LanguageMenu from "@/components/LanguageMenu";
import { PageBackdrop } from "@/components/ui/premium";

// Password reset for both professionals and My Phygo patients.
// Without a session: asks for the email and sends Supabase's recovery link,
// which points back here. Opened from that link (?code=… with the PKCE flow),
// the browser client exchanges the code for a recovery session on start-up,
// so getSession() returns it and the page asks for the new password. After
// saving, /dashboard opens; the middleware sends patients on to My Phygo.

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm />
    </Suspense>
  );
}

const inputClass =
  "w-full rounded-xl border border-black/10 dark:border-white/10 bg-white/85 dark:bg-white/[0.02] px-4 py-3 text-sm outline-none transition focus:border-[#8B95FF] focus:ring-4 focus:ring-[#8B95FF]/15 text-ink dark:text-white";
const buttonClass =
  "w-full rounded-xl py-3 text-sm font-semibold bg-ink text-white hover:bg-ink/90 dark:bg-white dark:text-ink dark:hover:bg-white/90 disabled:opacity-50";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createClient();
  const lang = useEntryLang();
  const setEntryLang = useSetEntryLang();
  const t = ENTRY_STRINGS[lang].reset;
  const tl = ENTRY_STRINGS[lang].login;

  const [step, setStep] = useState<"checking" | "request" | "update">("checking");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fromLink = searchParams.has("code") || searchParams.has("error_description");
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (cancelled) return;
        if (data.session) {
          setStep("update");
          return;
        }
      } catch {
        /* service unavailable: fall back to the request form */
      }
      if (cancelled) return;
      if (fromLink) setError(t.linkExpired);
      setStep("request");
    })();
    return () => {
      cancelled = true;
    };
    // Runs once on load; the language only changes the labels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requestLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password?lang=${lang}`,
      });
      // Same message whether or not the account exists, so the form does
      // not reveal which emails are registered.
      if (error && error.name === "AuthRetryableFetchError") setError(tl.serviceUnavailable);
      else setMessage(t.linkSent);
    } catch {
      setError(tl.serviceUnavailable);
    }
    setLoading(false);
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setError(error.name === "AuthRetryableFetchError" ? tl.serviceUnavailable : localizeAuthError(error.message, tl));
        setLoading(false);
        return;
      }
      setMessage(t.saved);
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError(tl.serviceUnavailable);
      setLoading(false);
    }
  };

  return (
    <main id="main-content" className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#f7f7f8] dark:bg-[#050608] px-4">
      <PageBackdrop />
      <div className="relative w-full max-w-sm rounded-[24px] border border-black/[0.06] bg-white/90 backdrop-blur-xl dark:border-white/[0.07] dark:bg-white/[0.03] p-8">
        <LanguageMenu value={lang} onChange={setEntryLang} className="absolute right-4 top-4" />
        <div className="flex justify-center mb-6">
          <BrandSymbol />
        </div>

        {step === "checking" ? (
          <p className="text-center text-sm text-ink/55 dark:text-white/50">{tl.wait}</p>
        ) : (
          <>
            <h1 className="mb-1 text-center text-2xl font-semibold text-ink dark:text-white">
              {step === "update" ? t.newTitle : t.requestTitle}
            </h1>
            <p className="mb-8 text-center text-sm text-ink/55 dark:text-white/50">
              {step === "update" ? t.newSub : t.requestSub}
            </p>

            {step === "update" ? (
              <form onSubmit={savePassword} className="space-y-4">
                <div>
                  <label htmlFor="reset-password" className="mb-1 block text-xs font-medium text-ink/60 dark:text-white/55">
                    {t.newPassword}
                  </label>
                  <input id="reset-password" type="password" autoComplete="new-password" required minLength={6}
                    value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
                </div>
                {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
                {message && <p role="status" className="text-xs text-emerald-600">{message}</p>}
                <button type="submit" disabled={loading} className={buttonClass}>
                  {loading ? t.saving : t.save}
                </button>
              </form>
            ) : (
              <form onSubmit={requestLink} className="space-y-4">
                <div>
                  <label htmlFor="reset-email" className="mb-1 block text-xs font-medium text-ink/60 dark:text-white/55">
                    {tl.email}
                  </label>
                  <input id="reset-email" type="email" autoComplete="email" required
                    value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="you@example.com" />
                </div>
                {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
                {message && <p role="status" className="text-xs text-emerald-600">{message}</p>}
                <button type="submit" disabled={loading} className={buttonClass}>
                  {loading ? t.sending : t.sendLink}
                </button>
              </form>
            )}
          </>
        )}

        <p className="mt-6 text-center text-sm">
          <a href={`/login?lang=${lang}`} className="font-semibold text-[#5B63E6] dark:text-[#A5B4FF] hover:underline">
            {t.backToLogin}
          </a>
        </p>
      </div>
    </main>
  );
}

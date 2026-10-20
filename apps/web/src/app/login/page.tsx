'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';

type Mode = 'login' | 'register';

const FEATURES = [
  { icon: '◈', title: 'Agent swarm', body: 'Goal-driven agents that plan, delegate and verify.' },
  { icon: '⛓', title: 'Workflows', body: 'Durable DAG runs with cancellation and replay.' },
  { icon: '$', title: 'Cost governance', body: 'Per-session token ledgers and budget rules.' },
  { icon: '◎', title: 'Observability', body: 'Live health, traces and infrastructure diagnostics.' },
];

export default function LoginPage() {
  const router = useRouter();
  const { signInWithPassword, register, signOut } = useAuth();

  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<Mode>('login');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');

  useEffect(() => setMounted(true), []);

  // The API keeps the JWT in an HttpOnly cookie; localStorage only mirrors a
  // non-sensitive profile for rendering.
  const existingUser = useMemo(() => {
    if (!mounted || typeof window === 'undefined') return null;
    const raw = localStorage.getItem('mimo_user');
    if (!raw) return null;
    try {
      return JSON.parse(raw) as { name?: string; email?: string };
    } catch {
      localStorage.removeItem('mimo_user');
      return null;
    }
  }, [mounted]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError('');
  };

  const handleCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError('');
    const result =
      mode === 'login'
        ? await signInWithPassword(email.trim(), password)
        : await register(email.trim(), password, name.trim() || undefined);

    if (result.ok) {
      router.push('/');
      return;
    }
    setError(result.error || 'Sign-in failed. Please try again.');
    setIsSubmitting(false);
  };

  // Note: the form is server-rendered rather than gated behind `mounted`, so
  // the page paints immediately. Only the localStorage-backed "welcome back"
  // branch below waits for the client.
  if (existingUser) {
    const displayName = existingUser.name || existingUser.email || 'there';
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b1220] p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-700/40 bg-slate-900/70 p-8 text-center backdrop-blur-xl sm:p-10">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-cyan-400 text-2xl font-bold text-slate-900 shadow-xl shadow-emerald-500/20">
            {displayName.charAt(0).toUpperCase()}
          </div>
          <h1 className="mb-1 text-2xl font-bold text-white">Welcome back</h1>
          <p className="mb-6 text-sm text-slate-400">{existingUser.email}</p>
          <div className="flex flex-col gap-3">
            <button
              onClick={() => router.push('/')}
              className="w-full cursor-pointer rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
            >
              Go to dashboard
            </button>
            <button
              onClick={signOut}
              className="w-full cursor-pointer rounded-xl border border-slate-700/50 py-3 text-sm font-medium text-slate-300 transition-colors hover:bg-slate-800/50 hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#0b1220]">
      {/* Brand panel */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden border-r border-slate-700/30 p-12 lg:flex">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-blue-500/15 blur-3xl" />
          <div className="absolute -bottom-32 -right-16 h-96 w-96 rounded-full bg-purple-500/15 blur-3xl" />
        </div>

        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-purple-600 text-lg text-white shadow-lg shadow-indigo-500/25">
            ⚡
          </div>
          <div>
            <p className="text-base font-bold tracking-tight text-white">Optimus 3.0</p>
            <p className="text-[10px] font-medium uppercase tracking-widest text-slate-500">Agent Operations</p>
          </div>
        </div>

        <div className="relative">
          <h1 className="mb-3 text-4xl font-bold leading-tight tracking-tight text-white">
            Operating system for
            <br />
            autonomous agents.
          </h1>
          <p className="mb-10 max-w-md text-sm text-slate-400">
            Orchestrate swarms, run durable workflows and keep every token accounted for — on your own
            infrastructure.
          </p>
          <ul className="space-y-5">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex gap-4">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700/50 bg-slate-800/40 text-blue-300">
                  {f.icon}
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-200">{f.title}</p>
                  <p className="text-xs text-slate-500">{f.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[10px] text-slate-600">
          Stateless JWT sessions · Redis-backed caching · Kafka / RabbitMQ transports
        </p>
      </div>

      {/* Form panel */}
      <div className="flex w-full items-center justify-center p-6 lg:w-1/2">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-purple-600 text-white">
              ⚡
            </div>
            <div>
              <p className="font-bold tracking-tight text-white">Optimus 3.0</p>
              <p className="text-[10px] uppercase tracking-widest text-slate-500">Agent Operations</p>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-white">{mode === 'login' ? 'Sign in' : 'Create account'}</h2>
          <p className="mb-7 mt-1 text-sm text-slate-400">
            {mode === 'login'
              ? 'Use your Optimus account credentials.'
              : 'Pick an email and a password of at least 8 characters.'}
          </p>

          <form onSubmit={handleCredentials} className="space-y-3">
            {mode === 'register' && (
              <div>
                <label htmlFor="name" className="mb-1.5 block text-xs font-medium text-slate-400">
                  Name <span className="text-slate-600">(optional)</span>
                </label>
                <input
                  id="name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ada Lovelace"
                  autoComplete="name"
                  className="w-full rounded-xl border border-slate-700/50 bg-slate-900/60 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500/60 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
            )}

            <div>
              <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-slate-400">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="w-full rounded-xl border border-slate-700/50 bg-slate-900/60 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500/60 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-xs font-medium text-slate-400">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="w-full rounded-xl border border-slate-700/50 bg-slate-900/60 px-4 py-3 pr-16 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500/60 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-[10px] font-semibold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-300"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-1 w-full cursor-pointer rounded-xl bg-blue-600 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-300"
            >
              {error}
            </div>
          )}

          <p className="mt-5 text-center text-xs text-slate-500">
            {mode === 'login' ? 'No account yet?' : 'Already registered?'}{' '}
            <button
              type="button"
              onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
              className="cursor-pointer font-semibold text-blue-400 transition-colors hover:text-blue-300"
            >
              {mode === 'login' ? 'Create one' : 'Sign in'}
            </button>
          </p>

          <div className="relative my-7">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-700/50" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-[#0b1220] px-3 text-[10px] uppercase tracking-widest text-slate-600">
                or
              </span>
            </div>
          </div>

          {/* Google sign-in stays disabled until the API has OAuth credentials —
              it is a real integration, not a decorative button. */}
          <button
            type="button"
            disabled
            title="Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the orchestrator to enable Google sign-in."
            className="flex w-full cursor-not-allowed items-center justify-center gap-3 rounded-xl border border-slate-700/40 bg-slate-800/30 px-6 py-3 text-sm font-medium text-slate-500"
          >
            <svg className="h-4 w-4 opacity-50" viewBox="0 0 24 24" aria-hidden>
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
            </svg>
            Continue with Google
            <span className="rounded-full border border-slate-700/50 px-2 py-0.5 text-[9px] uppercase tracking-wider text-slate-500">
              not configured
            </span>
          </button>

          <p className="mt-6 text-center text-[10px] leading-relaxed text-slate-600">
            Sessions are stateless HS256 JWTs delivered in an HttpOnly cookie.
          </p>
        </div>
      </div>
    </div>
  );
}

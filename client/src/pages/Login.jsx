import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuthStore } from '../store/authStore';
import { Button, Input } from '../components/ui';

export default function Login() {
  const { login, demoLogin, isSubmitting } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from?.pathname || '/dashboard';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const showDevDemo = import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true';

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Please enter both email and password.');
      return;
    }

    const res = await login(email.trim(), password);
    if (res.success) {
      toast.success('Signed in successfully');
      navigate(redirectTo, { replace: true });
    } else {
      setError(res.error || 'Invalid email or password.');
    }
  }

  async function handleDemo(role) {
    setError('');
    const res = await demoLogin(role);
    if (res.success) {
      toast.success(`Signed in as demo ${role}`);
      navigate(redirectTo, { replace: true });
    } else {
      setError(res.error || 'Demo login is not available.');
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] flex flex-col items-center justify-center px-4 py-12">
      <Link to="/" className="mb-8 flex items-center gap-2.5 text-sm font-semibold text-zinc-50">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-zinc-50 text-xs font-bold text-zinc-950">
          IH
        </span>
        <span>InterviewHub</span>
      </Link>

      <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-[#111113] p-6">
        <h1 className="text-lg font-semibold text-zinc-50">Sign in</h1>
        <p className="mt-1 text-xs text-zinc-400">
          Enter your credentials to access your workspace.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <Input
            id="login-email"
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="login-password" className="text-xs font-medium text-zinc-400">
                Password
              </label>
              <Link to="/forgot-password" className="text-xs text-zinc-400 hover:text-zinc-200">
                Forgot password?
              </Link>
            </div>
            <Input
              id="login-password"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <Button type="submit" loading={isSubmitting} className="w-full">
            Sign in
          </Button>
        </form>

        {showDevDemo && (
          <div className="mt-6 border-t border-zinc-800 pt-5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Dev Quick Login
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              {['interviewer', 'candidate', 'recruiter', 'admin'].map((role) => (
                <Button
                  key={role}
                  variant="secondary"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => handleDemo(role)}
                  className="capitalize"
                >
                  {role}
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>

      <p className="mt-6 text-xs text-zinc-500">
        Don&apos;t have an account?{' '}
        <Link to="/register" className="text-zinc-200 hover:underline">
          Create one
        </Link>
      </p>
    </div>
  );
}

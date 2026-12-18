import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';

export default function AuthCallback() {
  const { completeOAuthToken } = useAuthStore();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  useEffect(() => {
    async function finishAuth() {
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const token = hashParams.get('token') || searchParams.get('token');
      const errMsg = searchParams.get('error');

      // Scrub sensitive token from browser history immediately
      if (window.location.hash || window.location.search) {
        window.history.replaceState(null, '', window.location.pathname);
      }

      if (errMsg) {
        setError(errMsg);
        return;
      }

      if (!token) {
        setError('Missing authentication token from OAuth provider.');
        return;
      }

      const res = await completeOAuthToken(token);
      if (res.success) {
        navigate('/dashboard', { replace: true });
      } else {
        setError(res.error || 'Authentication failed.');
      }
    }

    finishAuth();
  }, [completeOAuthToken, navigate, searchParams]);

  return (
    <div className="min-h-screen bg-[#09090b] flex items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-[#111113] p-6 text-center">
        {error ? (
          <>
            <p className="text-sm font-medium text-rose-400">{error}</p>
            <Link to="/login" className="mt-4 inline-block text-xs text-zinc-300 hover:underline">
              Back to sign in
            </Link>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 py-4">
            <div className="h-5 w-5 rounded-full border-2 border-zinc-800 border-t-zinc-200 animate-spin" />
            <p className="text-xs text-zinc-400">Completing sign-in…</p>
          </div>
        )}
      </div>
    </div>
  );
}

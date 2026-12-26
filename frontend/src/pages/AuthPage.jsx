import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, Radio, AlertCircle, ArrowLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { getApiErrorMessage } from '../utils/cricket.js';

export function AuthPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialMode = searchParams.get('mode') === 'signup' ? 'signup' : 'login';

  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { login, signup, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (isAuthenticated) navigate('/live', { replace: true });
  }, [isAuthenticated, navigate]);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    setSearchParams({ mode: nextMode });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Please enter your email and password.');
      return;
    }
    if (mode === 'signup') {
      if (name.trim().length < 2) {
        setError('Name must be at least 2 characters long.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters long.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await signup({ name: name.trim(), email: cleanEmail, password });
      } else {
        await login({ email: cleanEmail, password });
      }
      navigate('/live', { replace: true });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Authentication failed. Please check your credentials.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition-colors">
            <ArrowLeft className="w-4 h-4" />
            Back home
          </Link>
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-pitch-500 flex items-center justify-center">
              <Radio className="w-4 h-4 text-navy-950 stroke-[2.5]" />
            </div>
            <span className="font-bold text-white">
              Krikbuzz<span className="text-pitch-400">Live</span>
            </span>
          </div>
        </div>

        <div className="card p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-1.5">
            <h1 className="text-2xl font-bold text-white">
              {mode === 'signup' ? 'Create your fan account' : 'Welcome back, fan'}
            </h1>
            <p className="text-sm text-slate-400">
              {mode === 'signup'
                ? 'Join live over predictions, leaderboard rankings, and fan chat.'
                : 'Sign in to submit predictions and join the live match chat.'}
            </p>
          </div>

          {/* Mode Toggle */}
          <div role="tablist" aria-label="Authentication mode" className="grid grid-cols-2 p-1 rounded-xl bg-navy-950 border border-white/10">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`py-2 rounded-lg text-sm font-semibold transition-colors ${
                mode === 'login' ? 'bg-pitch-500 text-navy-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`py-2 rounded-lg text-sm font-semibold transition-colors ${
                mode === 'signup' ? 'bg-pitch-500 text-navy-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign up
            </button>
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-sm text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Display Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Aarav Sharma"
                  className="input-field"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="input-field"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'Minimum 6 characters' : 'Enter your password'}
                className="input-field"
              />
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full py-3">
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  {mode === 'signup' ? 'Creating account...' : 'Signing in...'}
                </>
              ) : mode === 'signup' ? (
                'Create Fan Account'
              ) : (
                'Sign In'
              )}
            </button>
          </form>

          <p className="text-[11px] text-center text-slate-500">
            All public registrations create standard fan accounts. Passwords are hashed with bcrypt.
          </p>
        </div>
      </div>
    </div>
  );
}

import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';

export function Register() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const register = useAuthStore((s) => s.register);
  const navigate = useNavigate();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const err = await register(email, password, displayName || undefined);
    setLoading(false);
    if (err) {
      setError(err);
    } else {
      navigate('/app', { replace: true });
    }
  };

  return (
    <div className="h-screen flex items-center justify-center">
      <div className="w-full max-w-sm px-6">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 mb-1">Focus</h1>
        <p className="text-sm text-text-secondary mb-8">Create your account</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="register-name" className="block text-[10px] uppercase tracking-wider text-slate-500 font-medium mb-1">Display Name</label>
            <input
              id="register-name"
              type="text"
              autoComplete="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Optional"
              className="w-full bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 rounded-md px-3 py-2 text-sm outline-none focus:border-slate-400 dark:focus:border-slate-600 transition-colors"
            />
          </div>
          <div>
            <label htmlFor="register-email" className="block text-[10px] uppercase tracking-wider text-slate-500 font-medium mb-1">Email</label>
            <input
              id="register-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 rounded-md px-3 py-2 text-sm outline-none focus:border-slate-400 dark:focus:border-slate-600 transition-colors"
            />
          </div>
          <div>
            <label htmlFor="register-password" className="block text-[10px] uppercase tracking-wider text-slate-500 font-medium mb-1">Password</label>
            <input
              id="register-password"
              type="password"
              autoComplete="new-password"
              aria-describedby="register-password-hint"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              className="w-full bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 rounded-md px-3 py-2 text-sm outline-none focus:border-slate-400 dark:focus:border-slate-600 transition-colors"
            />
            <p id="register-password-hint" className="text-[11px] text-text-muted mt-1">At least 8 characters</p>
          </div>

          {error && (
            <div role="alert" className="text-accent-rose text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full px-4 py-2 rounded-lg bg-accent-blue/20 text-accent-blue hover:bg-accent-blue/30 text-sm font-medium transition-colors disabled:opacity-50"
          >
            {loading ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-text-secondary">
          Already have an account?{' '}
          <Link to="/login" className="text-accent-blue hover:underline">Sign in</Link>
        </p>
      </div>
    </div>
  );
}

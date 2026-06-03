import { useState, type FormEvent } from 'react';

interface EmailCaptureProps {
  onSubmit: (email: string) => Promise<void> | void;
  size?: 'compact' | 'large';
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EmailCapture({ onSubmit, size = 'compact' }: EmailCaptureProps) {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');

  const containerWidth = size === 'large' ? 'max-w-md' : 'max-w-sm';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    const trimmed = email.trim();

    if (!trimmed || !EMAIL_REGEX.test(trimmed)) {
      setStatus('error');
      setErrorMessage('Enter a valid email address');
      return;
    }

    setStatus('loading');
    setErrorMessage('');

    try {
      await onSubmit(trimmed);
      setStatus('success');
    } catch (err: unknown) {
      setStatus('error');
      setErrorMessage(
        err instanceof Error ? err.message : 'Something went wrong. Try again.'
      );
    }
  }

  if (status === 'success') {
    return (
      <div className={`${containerWidth} mx-auto text-center`}>
        <p className="text-accent-green text-sm font-medium">
          You're on the list
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`${containerWidth} mx-auto flex flex-col gap-2`}
    >
      <div className="flex gap-2">
        <input
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (status === 'error') {
              setStatus('idle');
              setErrorMessage('');
            }
          }}
          placeholder="you@example.com"
          aria-label="Email address"
          className="flex-1 min-w-0 bg-slate-800/50 border border-white/5 text-slate-300 placeholder:text-slate-600 rounded-md px-3 py-2 text-sm outline-none focus:border-slate-600 transition-colors"
        />
        <button
          type="submit"
          disabled={status === 'loading'}
          className="bg-accent-blue/20 text-accent-blue hover:bg-accent-blue/30 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap"
        >
          {status === 'loading' ? 'Joining...' : 'Get early access'}
        </button>
      </div>
      {status === 'error' && errorMessage && (
        <p className="text-accent-rose text-xs" role="alert">
          {errorMessage}
        </p>
      )}
    </form>
  );
}

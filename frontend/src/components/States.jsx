import { AlertCircle, Loader2, Radio } from 'lucide-react';

export function LoadingState({ label = 'Loading live match data...' }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="card p-10 flex flex-col items-center justify-center gap-3 text-slate-300"
    >
      <Loader2 className="w-7 h-7 text-pitch-400 animate-spin" aria-hidden="true" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function ErrorState({ title = 'Unable to load data', message, onRetry }) {
  return (
    <div
      role="alert"
      className="card border-rose-500/30 bg-rose-950/20 p-6 flex flex-col sm:flex-row sm:items-center gap-4"
    >
      <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
        <AlertCircle className="w-5 h-5 text-rose-400" aria-hidden="true" />
      </div>
      <div className="flex-1 min-w-0">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        <p className="text-sm text-rose-200/80 mt-0.5 break-words">{message}</p>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-secondary text-sm shrink-0">
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ icon: Icon = Radio, title, description, action }) {
  return (
    <div className="card p-10 text-center flex flex-col items-center justify-center gap-3">
      <div className="w-12 h-12 rounded-2xl bg-navy-800 border border-white/10 flex items-center justify-center">
        <Icon className="w-6 h-6 text-pitch-400" aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-white">{title}</h3>
      {description && <p className="text-sm text-slate-400 max-w-md">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

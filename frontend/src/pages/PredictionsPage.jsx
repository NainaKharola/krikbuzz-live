import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Target, Lock, CheckCircle2, Clock, AlertCircle, Loader2, LogIn } from 'lucide-react';
import { useMatchStream } from '../hooks/useMatchStream.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { predictionApi } from '../services/api.js';
import { LoadingState } from '../components/States.jsx';
import { getApiErrorMessage } from '../utils/cricket.js';

const BUCKETS = [
  { id: '0-5', label: '0–5 Runs', desc: 'Quiet / wicket over' },
  { id: '6-10', label: '6–10 Runs', desc: 'Balanced over' },
  { id: '11+', label: '11+ Runs', desc: 'Big hitting over' },
];

export function PredictionsPage() {
  const { matchId, match, loading: matchLoading, lastPredictionEvent } = useMatchStream();
  const { isAuthenticated } = useAuth();

  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [predictions, setPredictions] = useState([]);
  const [loadingPreds, setLoadingPreds] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'success'|'error', text }

  const loadMyPredictions = useCallback(async () => {
    if (!isAuthenticated) {
      setPredictions([]);
      return;
    }
    setLoadingPreds(true);
    try {
      const list = await predictionApi.mine(matchId);
      setPredictions(list);
    } catch {
      // Handled gracefully
    } finally {
      setLoadingPreds(false);
    }
  }, [isAuthenticated, matchId]);

  useEffect(() => {
    loadMyPredictions();
  }, [loadMyPredictions, lastPredictionEvent]);

  if (matchLoading || !match) {
    return <LoadingState label="Loading live over prediction window..." />;
  }

  const currentOver = Math.floor((match.legal_balls || 0) / 6);
  const nextOver = currentOver + 1;
  const nextOverInBounds = nextOver < match.overs_limit;
  const ballsLeftInCurrentOver = 6 - ((match.legal_balls || 0) % 6);

  const existingForNextOver = predictions.find(
    (p) =>
      Number(p.innings) === Number(match.current_innings) &&
      Number(p.over_number) === Number(nextOver)
  );

  const handleSubmit = async () => {
    setFeedback(null);
    if (!isAuthenticated) {
      setFeedback({ type: 'error', text: 'Please sign in to submit a prediction.' });
      return;
    }
    if (!nextOverInBounds) {
      setFeedback({ type: 'error', text: 'No upcoming overs remain in this innings.' });
      return;
    }

    setSubmitting(true);
    try {
      const created = await predictionApi.submit(matchId, {
        innings: Number(match.current_innings),
        over: nextOver,
        bucket: selectedBucket,
      });
      setPredictions((prev) => [created, ...prev]);
      setFeedback({
        type: 'success',
        text: `Prediction locked in! You picked ${created.bucket} runs for Innings ${created.innings}, Over ${created.over_number + 1}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: getApiErrorMessage(err, 'Unable to submit prediction.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5">
            <Target className="w-7 h-7 text-pitch-400" aria-hidden="true" />
            Over Predictions
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Exact bucket: <strong className="text-pitch-400">10 pts</strong> • Adjacent bucket:{' '}
            <strong className="text-amber-300">3 pts</strong> • Other: 0 pts
          </p>
        </div>

        <div className="px-4 py-2 rounded-xl bg-navy-900 border border-white/10 text-xs font-mono text-slate-300">
          Current: Inn {match.current_innings} • Ov {match.overs}
        </div>
      </div>

      {/* Next Over Prediction Card */}
      <section className="card p-6 space-y-5 border-pitch-500/25">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wider text-pitch-400 font-bold">
              Upcoming Prediction Window
            </p>
            <h2 className="text-xl font-bold text-white mt-0.5">
              {nextOverInBounds
                ? `Innings ${match.current_innings} — Over ${nextOver + 1}`
                : 'Innings Concluding'}
            </h2>
          </div>

          {nextOverInBounds ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-pitch-500/15 border border-pitch-500/40 text-pitch-400 text-xs font-semibold">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              Locks in {ballsLeftInCurrentOver} legal ball{ballsLeftInCurrentOver === 1 ? '' : 's'}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-semibold">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Window Closed
            </span>
          )}
        </div>

        {!isAuthenticated ? (
          <div className="p-5 rounded-xl bg-navy-950/70 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-slate-300">
              Sign in with your fan account to lock in over predictions and climb the leaderboard.
            </p>
            <Link to="/auth" className="btn-primary text-sm shrink-0">
              <LogIn className="w-4 h-4" />
              Sign In to Predict
            </Link>
          </div>
        ) : existingForNextOver ? (
          <div className="p-5 rounded-xl bg-pitch-500/10 border border-pitch-500/35 flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-pitch-400 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-white">
                Prediction Submitted: <span className="font-mono text-pitch-400">{existingForNextOver.bucket} runs</span>
              </p>
              <p className="text-xs text-slate-300 mt-0.5">
                It will automatically be scored once Over {nextOver + 1} completes.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="radiogroup" aria-label="Select runs bucket">
              {BUCKETS.map((b) => {
                const selected = selectedBucket === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setSelectedBucket(b.id)}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      selected
                        ? 'bg-pitch-500/15 border-pitch-500 text-white shadow-lg shadow-pitch-500/10'
                        : 'bg-navy-950/60 border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <span className={`font-mono text-lg font-bold block ${selected ? 'text-pitch-400' : 'text-white'}`}>
                      {b.label}
                    </span>
                    <span className="text-xs text-slate-400 mt-1 block">{b.desc}</span>
                  </button>
                );
              })}
            </div>

            {feedback && (
              <div
                role="status"
                className={`p-3.5 rounded-xl border text-sm flex items-start gap-2.5 ${
                  feedback.type === 'success'
                    ? 'bg-pitch-500/15 border-pitch-500/40 text-pitch-200'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                }`}
              >
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-pitch-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting || !nextOverInBounds}
              className="btn-primary w-full sm:w-auto"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Submitting...
                </>
              ) : (
                `Lock Prediction: ${selectedBucket} runs`
              )}
            </button>
          </>
        )}
      </section>

      {/* Prediction History */}
      <section className="card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-base font-bold text-white">Your Predictions (This Match)</h2>
          <span className="text-xs font-mono text-slate-400">{predictions.length} total</span>
        </div>

        {loadingPreds ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading predictions...</div>
        ) : predictions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            {isAuthenticated
              ? 'You have not submitted any predictions in this match cycle yet.'
              : 'Sign in to view your prediction history and points.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-navy-950/60 text-xs uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-3 px-5">Over</th>
                  <th className="py-3 px-3">Your Pick</th>
                  <th className="py-3 px-3">Actual</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-5 text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {predictions.map((p) => (
                  <tr key={p.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-5 font-mono text-slate-200">
                      Inn {p.innings}, Ov {Number(p.over_number) + 1}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-white">{p.bucket}</td>
                    <td className="py-3 px-3 font-mono text-slate-300">
                      {p.status === 'scored' ? `${p.actual_runs} (${p.actual_bucket})` : '—'}
                    </td>
                    <td className="py-3 px-3">
                      {p.status === 'scored' ? (
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-pitch-500/15 text-pitch-400">
                          Scored
                        </span>
                      ) : p.status === 'void' ? (
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-500/20 text-slate-400">
                          Void
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300">
                          Pending
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right font-mono font-bold">
                      {p.status === 'scored' ? (
                        <span
                          className={
                            p.points_awarded === 10
                              ? 'text-pitch-400'
                              : p.points_awarded === 3
                                ? 'text-amber-300'
                                : 'text-slate-400'
                          }
                        >
                          +{p.points_awarded}
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

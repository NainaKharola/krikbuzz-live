import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Target, Sparkles, MessageSquare, Zap, Loader2 } from 'lucide-react';
import { useMatchStream } from '../hooks/useMatchStream.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { matchApi } from '../services/api.js';
import { ScoreboardCard } from '../components/ScoreboardCard.jsx';
import { CommentaryFeed } from '../components/CommentaryFeed.jsx';
import { StatsPanel } from '../components/StatsPanel.jsx';
import { LoadingState, ErrorState } from '../components/States.jsx';
import { getApiErrorMessage } from '../utils/cricket.js';

export function MatchCentrePage() {
  const { matchId, match, balls, loading, error, refreshMatchDetails } = useMatchStream();
  const { isAdmin } = useAuth();
  const [simulating, setSimulating] = useState(false);
  const [simError, setSimError] = useState('');

  const handleAdminSimulate = async () => {
    setSimError('');
    setSimulating(true);
    try {
      await matchApi.simulate(matchId);
      await refreshMatchDetails();
    } catch (err) {
      setSimError(getApiErrorMessage(err, 'Failed to simulate delivery.'));
    } finally {
      setSimulating(false);
    }
  };

  if (loading) return <LoadingState label="Hydrating scoreboard & replaying match history..." />;
  if (error) {
    return (
      <ErrorState
        title="Could not connect to live match"
        message={error}
        onRetry={() => window.location.reload()}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Live Scoreboard */}
      <ScoreboardCard match={match} balls={balls} />

      {/* Quick Action Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Link
          to="/predictions"
          className="card-hover px-4 py-3 flex items-center gap-3 text-sm font-semibold text-white"
        >
          <span className="w-8 h-8 rounded-lg bg-pitch-500/15 border border-pitch-500/30 flex items-center justify-center shrink-0">
            <Target className="w-4 h-4 text-pitch-400" />
          </span>
          <span>Predict Next Over</span>
        </Link>
        <Link
          to="/chat"
          className="card-hover px-4 py-3 flex items-center gap-3 text-sm font-semibold text-white"
        >
          <span className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4 text-sky-400" />
          </span>
          <span>Join Live Fan Chat</span>
        </Link>
        <Link
          to="/ask"
          className="card-hover px-4 py-3 flex items-center gap-3 text-sm font-semibold text-white"
        >
          <span className="w-8 h-8 rounded-lg bg-violet-500/15 border border-violet-500/30 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-violet-400" />
          </span>
          <span>Ask the Match AI</span>
        </Link>
      </div>

      {/* Admin-only Manual Delivery Trigger */}
      {isAdmin && (
        <div className="card p-4 border-pitch-500/30 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wider text-pitch-400 font-bold">Admin Control</p>
            <p className="text-sm text-slate-300">Trigger an immediate delivery for testing & live demos.</p>
          </div>
          <div className="flex items-center gap-3">
            {simError && <span className="text-xs text-rose-400">{simError}</span>}
            <button
              type="button"
              onClick={handleAdminSimulate}
              disabled={simulating}
              className="btn-primary text-sm !py-2"
            >
              {simulating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              Bowl Next Ball
            </button>
          </div>
        </div>
      )}

      {/* Main Two-Column Match Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7">
          <CommentaryFeed balls={balls} />
        </div>
        <div className="lg:col-span-5">
          <StatsPanel stats={match?.stats} />
        </div>
      </div>
    </div>
  );
}

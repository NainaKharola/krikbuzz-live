import { useState, useRef, useEffect } from 'react';
import { Sparkles, Send, Database, Loader2 } from 'lucide-react';
import { useMatchStream } from '../hooks/useMatchStream.jsx';
import { askApi } from '../services/api.js';
import { getApiErrorMessage } from '../utils/cricket.js';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'How many wickets have fallen?',
  'What is the current run rate?',
  'How many runs did the last over produce?',
  'How many sixes have been hit?',
  'Who is the leading bowler?',
];

export function AskMatchPage() {
  const { matchId, match } = useMatchStream();
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [conversation, setConversation] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask me anything about this live match! Every answer is grounded strictly in PostgreSQL match statistics — I will never invent scores or player stats.',
      source: 'database',
    },
  ]);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.length]);

  const submitQuestion = async (rawText) => {
    const cleaned = String(rawText || '').trim();
    if (!cleaned || asking) return;

    setConversation((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: cleaned },
    ]);
    setQuestion('');
    setAsking(true);

    try {
      const result = await askApi.ask(matchId, cleaned);
      setConversation((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: result.answer,
          source: result.source || 'database',
        },
      ]);
    } catch (err) {
      setConversation((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: getApiErrorMessage(err, 'Unable to answer right now. Please try again.'),
          source: 'error',
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    submitQuestion(question);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5">
            <Sparkles className="w-7 h-7 text-pitch-400" aria-hidden="true" />
            Ask the Match
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Database-grounded match assistant powered by SQL queries{match ? ` • ${match.total_runs}/${match.wickets} (${match.overs})` : ''}.
          </p>
        </div>
      </div>

      {/* Suggested Questions */}
      <div className="flex flex-wrap gap-2">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={asking}
            onClick={() => submitQuestion(q)}
            className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-navy-900 hover:bg-navy-800 border border-white/10 hover:border-pitch-500/40 text-slate-200 transition-colors disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Conversation Card */}
      <div className="card overflow-hidden flex flex-col h-[480px]">
        <div
          role="log"
          aria-live="polite"
          aria-label="Ask the Match conversation"
          className="flex-1 overflow-y-auto p-5 space-y-4"
        >
          {conversation.map((item) => (
            <div
              key={item.id}
              className={`flex flex-col ${item.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed border ${
                  item.role === 'user'
                    ? 'bg-pitch-500/15 border-pitch-500/35 text-white'
                    : item.source === 'error'
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                      : 'bg-navy-800/90 border-white/10 text-slate-100'
                }`}
              >
                <p>{item.text}</p>
                {item.role === 'assistant' && item.source !== 'error' && (
                  <div className="mt-2 pt-2 border-t border-white/10 flex items-center gap-1.5 text-[10px] font-semibold text-pitch-400 uppercase tracking-wider">
                    <Database className="w-3 h-3" aria-hidden="true" />
                    {item.source === 'ai'
                      ? 'AI phrased from PostgreSQL facts'
                      : 'Direct PostgreSQL query answer'}
                  </div>
                )}
              </div>
            </div>
          ))}
          {asking && (
            <div className="flex items-center gap-2 text-xs text-slate-400 px-2">
              <Loader2 className="w-4 h-4 animate-spin text-pitch-400" />
              Querying PostgreSQL match facts...
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={handleSubmit} className="p-4 border-t border-white/10 bg-navy-950/70 flex items-center gap-2.5">
          <label htmlFor="ask-input" className="sr-only">
            Ask a question about the match
          </label>
          <input
            id="ask-input"
            type="text"
            maxLength={300}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask e.g. Who is the top scorer? or What is the weather?"
            className="input-field flex-1"
          />
          <button
            type="submit"
            disabled={asking || question.trim().length < 2}
            className="btn-primary !px-4 shrink-0"
          >
            {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
}

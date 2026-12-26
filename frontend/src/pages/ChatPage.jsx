import { useState, useRef, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, Send, ShieldAlert, Clock, LogIn, Loader2 } from 'lucide-react';
import { useMatchStream } from '../hooks/useMatchStream.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { chatApi } from '../services/api.js';
import { formatTime, getApiErrorMessage } from '../utils/cricket.js';

export function ChatPage() {
  const { matchId, chatMessages, appendChatSafely } = useMatchStream();
  const { isAuthenticated, user } = useAuth();

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null); // { kind: 'rate' | 'moderation' | 'general', text }
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    const cleaned = text.trim();
    if (!cleaned) return;

    setSending(true);
    try {
      const saved = await chatApi.send(matchId, cleaned);
      appendChatSafely(saved);
      setText('');
    } catch (err) {
      const status = err?.response?.status;
      const msg = getApiErrorMessage(err, 'Failed to send message.');
      if (status === 429) {
        setError({ kind: 'rate', text: msg });
      } else if (status === 422) {
        setError({ kind: 'moderation', text: msg });
      } else {
        setError({ kind: 'general', text: msg });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5">
          <MessageSquare className="w-7 h-7 text-pitch-400" aria-hidden="true" />
          Live Fan Chat
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Moderated before storage • Max 5 messages per 10 seconds per user.
        </p>
      </div>

      <div className="card overflow-hidden flex flex-col h-[560px]">
        {/* Message Feed */}
        <div
          role="log"
          aria-live="polite"
          aria-label="Live fan chat messages"
          className="flex-1 overflow-y-auto p-5 space-y-3"
        >
          {chatMessages.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-400">
              No messages yet. Start the match conversation!
            </div>
          ) : (
            chatMessages.map((msg) => {
              const isMine = user && msg.author_name === user.name;
              return (
                <div
                  key={msg.id || `${msg.created_at}-${msg.author_name}`}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 mb-1 px-1">
                    <span className="text-xs font-semibold text-pitch-400">
                      {msg.author_name}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      {formatTime(msg.created_at)}
                    </span>
                    {msg.moderation_source === 'ai' && (
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-pitch-500/10 text-pitch-400/90">
                        AI checked
                      </span>
                    )}
                  </div>
                  <div
                    className={`max-w-[85%] sm:max-w-[75%] px-4 py-2.5 rounded-2xl text-sm break-words border ${
                      isMine
                        ? 'bg-pitch-500/15 border-pitch-500/35 text-white'
                        : 'bg-navy-800/90 border-white/10 text-slate-100'
                    }`}
                  >
                    {/* React auto-escapes text content to prevent XSS */}
                    {msg.text}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Error Feedback */}
        {error && (
          <div
            role="alert"
            className={`mx-4 mb-2 p-3 rounded-xl border text-xs sm:text-sm flex items-start gap-2 ${
              error.kind === 'rate'
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
            }`}
          >
            {error.kind === 'rate' ? (
              <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            )}
            <span>
              {error.kind === 'moderation' && <strong>Blocked (HTTP 422): </strong>}
              {error.kind === 'rate' && <strong>Rate limited (HTTP 429): </strong>}
              {error.text}
            </span>
          </div>
        )}

        {/* Composer */}
        <div className="p-4 border-t border-white/10 bg-navy-950/70">
          {!isAuthenticated ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-sm text-slate-400">
                Sign in to post messages in the live fan chat.
              </p>
              <Link to="/auth" className="btn-primary text-sm !py-2 shrink-0">
                <LogIn className="w-4 h-4" />
                Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex items-center gap-2.5">
              <label htmlFor="chat-input" className="sr-only">
                Chat message
              </label>
              <input
                id="chat-input"
                type="text"
                maxLength={400}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Cheer your team or react to the last ball..."
                className="input-field flex-1"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                aria-label="Send message"
                className="btn-primary !px-4 shrink-0"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

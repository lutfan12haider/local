import React, { useState, useEffect } from 'react';
import { Search, X, Hash, User, ArrowRight } from 'lucide-react';

export default function SearchModal({
  currentUser,
  users,
  groups,
  onSearch,
  onSelectResult,
  onClose
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await onSearch(q, false);
        setResults(res);
      } finally {
        setIsSearching(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [query, onSearch]);

  const getConversationMeta = (msg) => {
    if (msg.conversation_type === 'group') {
      const isPub =
        msg.receiver_id === 'public-chat' || msg.receiver_id === 'group-lan-general';
      const grp = groups.find((g) => g.id === msg.receiver_id);
      return {
        targetId: msg.receiver_id,
        type: 'group',
        label: isPub
          ? 'AI/genetic.py'
          : `AI/${String(grp?.group_name || 'channel').toLowerCase().replace(/\s+/g, '_')}.py`
      };
    }
    const peerId = msg.sender_id === currentUser?.id ? msg.receiver_id : msg.sender_id;
    return {
      targetId: peerId,
      type: 'direct',
      label: `AI/anon_${String(peerId || '').slice(-4)}.py`
    };
  };

  return (
    <div className="vsc-quickopen-backdrop" onClick={onClose}>
      <div className="vsc-quickopen-box" onClick={(e) => e.stopPropagation()}>
        <div className="vsc-quickopen-input-row">
          <Search size={14} className="vsc-quickopen-icon" />
          <input
            type="text"
            className="vsc-quickopen-input"
            placeholder="Search decrypted messages across all workspace channels... (Esc to close)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {query && (
            <button
              type="button"
              className="vsc-icon-btn tiny"
              onClick={() => setQuery('')}
              title="Clear"
            >
              <X size={13} />
            </button>
          )}
          <button
            type="button"
            className="vsc-icon-btn tiny"
            onClick={onClose}
            title="Close (Esc)"
          >
            <X size={14} />
          </button>
        </div>

        <div className="vsc-quickopen-results">
          {isSearching ? (
            <div className="vsc-quickopen-empty">Searching SQLite encrypted history...</div>
          ) : !query.trim() ? (
            <div className="vsc-quickopen-empty">
              Type a keyword to jump to matching messages in any room or direct chat.
            </div>
          ) : results.length === 0 ? (
            <div className="vsc-quickopen-empty">
              No messages matching &ldquo;{query}&rdquo;.
            </div>
          ) : (
            results.map((msg) => {
              const conv = getConversationMeta(msg);
              return (
                <button
                  type="button"
                  key={msg.id}
                  className="vsc-quickopen-item"
                  onClick={() => {
                    onSelectResult({
                      targetId: conv.targetId,
                      type: conv.type,
                      messageId: msg.id
                    });
                    onClose();
                  }}
                >
                  <span className="vsc-quickopen-item-icon">
                    {conv.type === 'group' ? (
                      <Hash size={14} className="vsc-file-icon ts" />
                    ) : (
                      <User size={14} className="vsc-file-icon dm" />
                    )}
                  </span>
                  <div className="vsc-quickopen-item-body">
                    <div className="vsc-quickopen-item-top">
                      <span className="vsc-quickopen-conv">{conv.label}</span>
                      <span className="vsc-quickopen-time">
                        {new Date(msg.timestamp).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    </div>
                    <div className="vsc-quickopen-text">
                      <span className="syn-fn">Anonymous:</span>{' '}
                      {msg.message}
                    </div>
                  </div>
                  <ArrowRight size={13} className="vsc-quickopen-arrow" />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

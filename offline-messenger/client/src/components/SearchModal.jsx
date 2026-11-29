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
      const grp = groups.find((g) => g.id === msg.receiver_id);
      return {
        targetId: msg.receiver_id,
        type: 'group',
        label: grp?.group_name || 'LAN Group'
      };
    }
    const peerId = msg.sender_id === currentUser?.id ? msg.receiver_id : msg.sender_id;
    const peer = users.find((u) => u.id === peerId);
    return {
      targetId: peerId,
      type: 'direct',
      label: peer?.username || 'Direct Chat'
    };
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card search-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <Search size={19} />
            <h3>Search Message History</h3>
          </div>
          <button type="button" className="icon-btn small" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="search-box-large">
            <Search size={17} />
            <input
              type="text"
              placeholder="Search decrypted messages and attachments across all LAN chats..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            {query && (
              <button
                type="button"
                className="icon-btn small"
                onClick={() => setQuery('')}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="search-results-list">
            {isSearching ? (
              <div className="search-empty">Searching SQLite encrypted history...</div>
            ) : !query.trim() ? (
              <div className="search-empty">
                Type a keyword above to search messages across all 1-to-1 and group conversations.
              </div>
            ) : results.length === 0 ? (
              <div className="search-empty">
                No messages found matching &ldquo;{query}&rdquo;.
              </div>
            ) : (
              results.map((msg) => {
                const conv = getConversationMeta(msg);
                return (
                  <button
                    type="button"
                    key={msg.id}
                    className="search-result-item"
                    onClick={() => {
                      onSelectResult({
                        targetId: conv.targetId,
                        type: conv.type,
                        messageId: msg.id
                      });
                      onClose();
                    }}
                  >
                    <div className="search-result-icon">
                      {conv.type === 'group' ? <Hash size={16} /> : <User size={16} />}
                    </div>
                    <div className="search-result-body">
                      <div className="search-result-header">
                        <span className="search-conv-name">{conv.label}</span>
                        <span className="search-time">
                          {new Date(msg.timestamp).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </span>
                      </div>
                      <div className="search-result-text">
                        <strong>{msg.sender_username || 'User'}: </strong>
                        {msg.message}
                      </div>
                    </div>
                    <ArrowRight size={15} className="search-goto-icon" />
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

import React, { useState, useEffect } from 'react';
import { Users, X, Check } from 'lucide-react';

export default function NewGroupModal({
  currentUser,
  users,
  onClose,
  onCreateGroup
}) {
  const [groupName, setGroupName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedIds, setSelectedIds] = useState(() =>
    users.filter((u) => u.id !== currentUser?.id).map((u) => u.id)
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  const peerUsers = users.filter((u) => u.id !== currentUser?.id);

  const toggleMember = (userId) => {
    setSelectedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (groupName.trim().length < 2) {
      setError('Group name must be at least 2 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onCreateGroup({
        groupName: groupName.trim(),
        description: description.trim(),
        memberIds: selectedIds
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to create group.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="vsc-modal-backdrop" onClick={onClose}>
      <div className="vsc-modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="vsc-modal-header">
          <div className="vsc-modal-title">
            <Users size={15} />
            <span>New LAN Group Channel</span>
          </div>
          <button type="button" className="vsc-icon-btn tiny" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="vsc-modal-body">
          <div className="vsc-form-field">
            <label htmlFor="group-name-input">Channel Name</label>
            <input
              id="group-name-input"
              type="text"
              className="vsc-input"
              placeholder="e.g., engineering-team"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              maxLength={50}
              autoFocus
              required
            />
          </div>

          <div className="vsc-form-field">
            <label htmlFor="group-desc-input">Description (Optional)</label>
            <input
              id="group-desc-input"
              type="text"
              className="vsc-input"
              placeholder="Channel purpose or notes..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={150}
            />
          </div>

          <div className="vsc-form-field">
            <label>Workspace Members ({selectedIds.length} selected)</label>
            <div className="vsc-member-list">
              {peerUsers.length === 0 ? (
                <div className="vsc-tree-empty">
                  No other LAN devices connected yet. Peers joining later can still join.
                </div>
              ) : (
                peerUsers.map((u) => {
                  const checked = selectedIds.includes(u.id);
                  return (
                    <button
                      type="button"
                      key={u.id}
                      className={`vsc-member-item ${checked ? 'selected' : ''}`}
                      onClick={() => toggleMember(u.id)}
                    >
                      <span className="vsc-member-left">
                        <span
                          className={`vsc-presence-dot ${u.is_online ? 'online' : 'offline'}`}
                        />
                        <span>{u.username}</span>
                      </span>
                      <span className="vsc-check-box">
                        {checked && <Check size={12} />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {error && <div className="vsc-alert error">{error}</div>}

          <div className="vsc-modal-footer">
            <button type="button" className="vsc-btn secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="vsc-btn primary" disabled={isSubmitting}>
              {isSubmitting ? 'Creating...' : 'Create Group'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

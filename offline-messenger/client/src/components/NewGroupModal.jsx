import React, { useState } from 'react';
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
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <Users size={19} />
            <h3>Create New LAN Group</h3>
          </div>
          <button type="button" className="icon-btn small" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <div className="form-group">
            <label htmlFor="group-name-input">Group Name</label>
            <input
              id="group-name-input"
              type="text"
              className="text-input"
              placeholder="e.g., Engineering Team or Living Room Wi-Fi"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              maxLength={50}
              autoFocus
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="group-desc-input">Description (Optional)</label>
            <input
              id="group-desc-input"
              type="text"
              className="text-input"
              placeholder="What is this group about?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={150}
            />
          </div>

          <div className="form-group">
            <label>Select LAN Members ({selectedIds.length} selected)</label>
            <div className="member-picker-list">
              {peerUsers.length === 0 ? (
                <div className="empty-member-picker">
                  No other devices have connected yet. Anyone joining the LAN can still join this group later.
                </div>
              ) : (
                peerUsers.map((u) => {
                  const checked = selectedIds.includes(u.id);
                  return (
                    <button
                      type="button"
                      key={u.id}
                      className={`member-pick-item ${checked ? 'selected' : ''}`}
                      onClick={() => toggleMember(u.id)}
                    >
                      <div className="member-pick-info">
                        <span
                          className={`status-dot ${u.is_online ? 'connected' : 'disconnected'}`}
                        />
                        <span>{u.username}</span>
                      </div>
                      <div className="member-check-box">
                        {checked && <Check size={14} />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {error && <div className="alert-box error">{error}</div>}

          <div className="modal-footer">
            <button type="button" className="secondary-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary-btn" disabled={isSubmitting}>
              {isSubmitting ? 'Creating...' : 'Create Group'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

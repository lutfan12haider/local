import React, { useState } from 'react';
import {
  Users,
  User,
  Search,
  Plus,
  Settings,
  Sun,
  Moon,
  Wifi,
  WifiOff,
  RefreshCw,
  MessageSquare,
  Hash,
  Trash2
} from 'lucide-react';

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return String(name).slice(0, 2).toUpperCase() || '??';
}

function formatShortTime(isoString) {
  if (!isoString) return '';
  try {
    const date = new Date(isoString);
    const now = new Date();
    const isToday =
      date.getDate() === now.getDate() &&
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear();

    if (isToday) {
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export default function Sidebar({
  currentUser,
  users,
  onlineCount,
  groups,
  summaries,
  publicChatDeleted,
  activeConversation,
  onSelectConversation,
  onOpenNewGroup,
  onCreatePublicChat,
  onDeleteChat,
  onDeleteCurrentUser,
  onOpenSearch,
  onOpenSettings,
  connectionStatus,
  outboxCount,
  theme,
  onToggleTheme,
  mobileSidebarOpen,
  onCloseMobileSidebar
}) {
  const [filterText, setFilterText] = useState('');

  const cleanFilter = filterText.trim().toLowerCase();

  // Only list OTHER users under Direct Chats (never show your own user entry in Direct Chats)
  const peerUsers = users.filter(
    (u) =>
      u.id !== currentUser?.id &&
      u.username.toLowerCase().includes(cleanFilter)
  );
  const connectedCount =
    typeof onlineCount === 'number' && onlineCount > 0
      ? onlineCount
      : Math.max(users.filter((u) => u.is_online).length, connectionStatus === 'connected' ? 1 : 0);

  const publicGroup = groups.find(
    (g) => g.id === 'public-chat' || g.id === 'group-lan-general'
  );
  const hasPublicChat = !publicChatDeleted && Boolean(publicGroup);

  const customGroups = groups.filter(
    (g) =>
      g.id !== 'public-chat' &&
      g.id !== 'group-lan-general' &&
      String(g.group_name || '')
        .toLowerCase()
        .includes(cleanFilter)
  );

  const publicChatSummary =
    summaries?.groups?.['public-chat'] || summaries?.groups?.['group-lan-general'];
  const publicLastMsg = publicChatSummary?.lastMessage;

  const isPublicActive =
    activeConversation?.type === 'group' &&
    (!activeConversation?.id ||
      activeConversation.id === 'public-chat' ||
      activeConversation.id === 'group-lan-general');

  return (
    <aside className={`sidebar ${mobileSidebarOpen ? 'mobile-open' : ''}`}>
      {/* Top App Bar */}
      <div className="sidebar-header">
        <div className="sidebar-brand">
          <div className="brand-logo-icon small">
            <Wifi size={16} />
          </div>
          <div>
            <div className="sidebar-brand-title">PulseLAN</div>
            <div className="sidebar-status-line">
              <span className={`status-dot ${connectionStatus}`} />
              <span>
                {connectionStatus === 'connected'
                  ? `LAN Connected · ${connectedCount} user${connectedCount === 1 ? '' : 's'} online`
                  : connectionStatus === 'reconnecting'
                  ? 'Reconnecting to LAN...'
                  : 'Offline (Queue Active)'}
              </span>
            </div>
          </div>
        </div>

        <div className="sidebar-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenSearch}
            title="Search Messages Across History"
          >
            <Search size={17} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenSettings}
            title="Settings & LAN Diagnostics"
          >
            <Settings size={17} />
          </button>
        </div>
      </div>

      {/* Offline Outbox Banner if queued messages exist */}
      {outboxCount > 0 && (
        <div className="sidebar-outbox-banner">
          <RefreshCw size={14} className={connectionStatus === 'reconnecting' ? 'spin' : ''} />
          <span>
            {outboxCount} message{outboxCount > 1 ? 's' : ''} queued in offline outbox
          </span>
        </div>
      )}

      {/* Quick Filter Input */}
      <div className="sidebar-filter-box">
        <div className="filter-input-wrapper">
          <Search size={15} className="filter-icon" />
          <input
            type="text"
            placeholder="Filter contacts or groups..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
          />
        </div>
      </div>

      {/* Scrollable Conversations List */}
      <div className="sidebar-scroll">
        {/* Global Public Local Chatroom Section */}
        <div className="sidebar-section">
          <div className="section-header">
            <span>GLOBAL CHATROOM</span>
            <button
              type="button"
              className="section-action-btn"
              onClick={() => onCreatePublicChat?.({ groupName: 'Public Local Chatroom' })}
              title="Create a fresh Public Local Chatroom"
            >
              <Plus size={12} />
              <span>Fresh Public Chat</span>
            </button>
          </div>

          {hasPublicChat ? (
            <div className={`conv-item-row ${isPublicActive ? 'active' : ''}`}>
              <button
                type="button"
                className={`conv-item ${isPublicActive ? 'active' : ''}`}
                onClick={() => {
                  onSelectConversation({ id: 'public-chat', type: 'group' });
                  onCloseMobileSidebar?.();
                }}
              >
                <div className="conv-avatar group-avatar">
                  <Hash size={18} />
                </div>
                <div className="conv-info">
                  <div className="conv-top-row">
                    <span className="conv-name">
                      {publicGroup?.group_name || 'Public Local Chatroom'}
                    </span>
                    {publicLastMsg && (
                      <span className="conv-time">{formatShortTime(publicLastMsg.timestamp)}</span>
                    )}
                  </div>
                  <div className="conv-bottom-row">
                    <span className="conv-preview">
                      {publicLastMsg
                        ? `${publicLastMsg.sender_username ? `${publicLastMsg.sender_username}: ` : ''}${
                            publicLastMsg.message_type === 'image'
                              ? '[Image]'
                              : publicLastMsg.message_type === 'document'
                              ? `[File] ${publicLastMsg.message}`
                              : publicLastMsg.message
                          }`
                        : `${connectedCount} connected user${connectedCount === 1 ? '' : 's'} sharing room`}
                    </span>
                    {publicChatSummary?.unreadCount > 0 && (
                      <span className="unread-badge">{publicChatSummary.unreadCount}</span>
                    )}
                  </div>
                </div>
              </button>
              <button
                type="button"
                className="conv-delete-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteChat?.('public-chat', 'group');
                }}
                title="Delete Public Chat"
              >
                <Trash2 size={15} />
              </button>
            </div>
          ) : (
            <div className="empty-contacts">
              <Hash size={20} />
              <p>Public chat was deleted.</p>
              <button
                type="button"
                className="primary-btn"
                style={{ padding: '7px 13px', fontSize: '12.5px', marginTop: '4px' }}
                onClick={() => {
                  onCreatePublicChat?.({ groupName: 'Public Local Chatroom' });
                  onCloseMobileSidebar?.();
                }}
              >
                <Plus size={14} />
                <span>Create Fresh Public Chat</span>
              </button>
            </div>
          )}
        </div>

        {/* Custom Group Chats Section */}
        <div className="sidebar-section">
          <div className="section-header">
            <span>GROUP CHATS ({customGroups.length})</span>
            <button
              type="button"
              className="section-action-btn"
              onClick={onOpenNewGroup}
              title="Create a new LAN Group Chat"
            >
              <Plus size={12} />
              <span>New Group</span>
            </button>
          </div>

          {customGroups.length === 0 ? (
            <div className="empty-contacts">
              <MessageSquare size={18} />
              <span>No custom group chats yet.</span>
            </div>
          ) : (
            customGroups.map((grp) => {
              const isGrpActive =
                activeConversation?.type === 'group' && activeConversation?.id === grp.id;
              const grpSummary = summaries?.groups?.[grp.id];
              const grpLastMsg = grpSummary?.lastMessage;

              return (
                <div key={grp.id} className={`conv-item-row ${isGrpActive ? 'active' : ''}`}>
                  <button
                    type="button"
                    className={`conv-item ${isGrpActive ? 'active' : ''}`}
                    onClick={() => {
                      onSelectConversation({ id: grp.id, type: 'group' });
                      onCloseMobileSidebar?.();
                    }}
                  >
                    <div className="conv-avatar group-avatar">
                      <Users size={17} />
                    </div>
                    <div className="conv-info">
                      <div className="conv-top-row">
                        <span className="conv-name">{grp.group_name}</span>
                        {grpLastMsg && (
                          <span className="conv-time">{formatShortTime(grpLastMsg.timestamp)}</span>
                        )}
                      </div>
                      <div className="conv-bottom-row">
                        <span className="conv-preview">
                          {grpLastMsg
                            ? `${grpLastMsg.sender_username ? `${grpLastMsg.sender_username}: ` : ''}${grpLastMsg.message}`
                            : grp.description || `${grp.members?.length || 1} member(s)`}
                        </span>
                        {grpSummary?.unreadCount > 0 && (
                          <span className="unread-badge">{grpSummary.unreadCount}</span>
                        )}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="conv-delete-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteChat?.(grp.id, 'group');
                    }}
                    title={`Delete group "${grp.group_name}"`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Direct Chats / Connected Peers Directory */}
        <div className="sidebar-section">
          <div className="section-header">
            <span>DIRECT CHATS ({peerUsers.length})</span>
          </div>

          {peerUsers.length === 0 ? (
            <div className="empty-contacts">
              <Users size={22} />
              <p>No other users connected yet.</p>
            </div>
          ) : (
            peerUsers.map((peer) => {
              const isOnline = peer.is_online;
              const isDirectActive =
                activeConversation?.type === 'direct' && activeConversation?.id === peer.id;
              const directSummary = summaries?.direct?.[peer.id];
              const directLastMsg = directSummary?.lastMessage;

              return (
                <div key={peer.id} className={`conv-item-row ${isDirectActive ? 'active' : ''}`}>
                  <button
                    type="button"
                    className={`conv-item ${isDirectActive ? 'active' : ''}`}
                    onClick={() => {
                      onSelectConversation({ id: peer.id, type: 'direct' });
                      onCloseMobileSidebar?.();
                    }}
                  >
                    <div
                      className="conv-avatar"
                      style={{ backgroundColor: peer.avatar_color || '#2563eb' }}
                    >
                      <span>{getInitials(peer.username)}</span>
                      <span
                        className={`presence-badge ${isOnline ? 'online' : 'offline'}`}
                        title={isOnline ? 'Online on LAN' : 'Offline'}
                      />
                    </div>
                    <div className="conv-info">
                      <div className="conv-top-row">
                        <span className="conv-name">{peer.username}</span>
                        {directLastMsg && (
                          <span className="conv-time">{formatShortTime(directLastMsg.timestamp)}</span>
                        )}
                      </div>
                      <div className="conv-bottom-row">
                        <span className="conv-preview">
                          {directLastMsg
                            ? directLastMsg.message_type === 'image'
                              ? '[Image]'
                              : directLastMsg.message_type === 'document'
                              ? `[File] ${directLastMsg.message}`
                              : directLastMsg.message
                            : isOnline
                            ? 'Online · Click for direct chat'
                            : `Offline · Last seen ${formatShortTime(peer.last_seen)}`}
                        </span>
                        {directSummary?.unreadCount > 0 && (
                          <span className="unread-badge">{directSummary.unreadCount}</span>
                        )}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="conv-delete-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteChat?.(peer.id, 'direct');
                    }}
                    title={`Delete chat with ${peer.username}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Current User Profile Footer */}
      {currentUser && (
        <div className="sidebar-footer">
          <div className="current-user-card" onClick={onOpenSettings} role="button" tabIndex={0}>
            <div
              className="conv-avatar small"
              style={{ backgroundColor: currentUser.avatar_color || '#2563eb' }}
            >
              <span>{getInitials(currentUser.username)}</span>
              <span
                className={`presence-badge ${
                  connectionStatus === 'connected' ? 'online' : 'offline'
                }`}
              />
            </div>
            <div className="current-user-meta">
              <div className="current-user-name">{currentUser.username} (You)</div>
              <div className="current-user-device">Device ID: {currentUser.device_id.slice(0, 12)}</div>
            </div>
            <button
              type="button"
              className="conv-delete-btn"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteCurrentUser?.();
              }}
              title={`Delete profile "${currentUser.username}" and sign out`}
            >
              <Trash2 size={15} />
            </button>
            <Settings size={16} className="footer-settings-icon" />
          </div>
        </div>
      )}
    </aside>
  );
}

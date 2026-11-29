import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Paperclip,
  Image as ImageIcon,
  FileText,
  Download,
  Check,
  CheckCheck,
  Clock,
  Lock,
  Search,
  Menu,
  WifiOff,
  RefreshCw,
  X,
  Hash,
  Users,
  Copy,
  Trash2,
  Plus
} from 'lucide-react';
import { resolveAssetUrl } from '../services/api';

async function copyTextToClipboard(text) {
  const str = String(text ?? '');
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(str);
      return true;
    } catch {
      // Fallback below for HTTP LAN origins
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = str;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return String(name).slice(0, 2).toUpperCase() || '??';
}

function formatMessageTime(isoString) {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

function formatDateHeading(isoString) {
  if (!isoString) return '';
  try {
    const date = new Date(isoString);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const diffDays = Math.round((today - target) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    return date.toLocaleDateString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
    });
  } catch {
    return '';
  }
}

function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function DeliveryStatusIcon({ status }) {
  if (status === 'queued' || status === 'sending') {
    return (
      <span className="status-tick queued" title="Queued locally — will send when LAN connects">
        <Clock size={13} />
      </span>
    );
  }
  if (status === 'read') {
    return (
      <span className="status-tick read" title="Read by recipient">
        <CheckCheck size={15} />
      </span>
    );
  }
  if (status === 'delivered') {
    return (
      <span className="status-tick delivered" title="Delivered to recipient device">
        <CheckCheck size={15} />
      </span>
    );
  }
  return (
    <span className="status-tick sent" title="Saved to LAN server SQLite database">
      <Check size={14} />
    </span>
  );
}

export default function ChatArea({
  currentUser,
  activeConversation,
  users,
  onlineCount,
  groups,
  publicChatDeleted,
  messages,
  typers,
  connectionStatus,
  discoveryStatus,
  onRetryAutoDiscovery,
  outboxCount,
  manualOfflineSimulated,
  onToggleSimulatedOffline,
  serverUrl,
  onSendMessage,
  onUploadFile,
  onNotifyTyping,
  onCreatePublicChat,
  onDeleteChat,
  onOpenSearch,
  onOpenMobileSidebar,
  highlightedMessageId
}) {
  const [inputText, setInputText] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState(null);
  const [inChatFilter, setInChatFilter] = useState('');
  const [showInChatFilter, setShowInChatFilter] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState(null);
  const [copiedAllChat, setCopiedAllChat] = useState(false);
  const [freshPublicName, setFreshPublicName] = useState('Public Local Chatroom');
  const [isCreatingPublic, setIsCreatingPublic] = useState(false);

  const handleCreateFreshPublic = async (e) => {
    e?.preventDefault();
    if (!onCreatePublicChat) return;
    setIsCreatingPublic(true);
    try {
      await onCreatePublicChat({
        groupName: freshPublicName.trim() || 'Public Local Chatroom'
      });
    } finally {
      setIsCreatingPublic(false);
    }
  };

  const handleCopyMessage = async (msg) => {
    const textToCopy =
      msg.message ||
      msg.file_metadata?.originalName ||
      (msg.file_metadata?.url ? resolveAssetUrl(msg.file_metadata.url, serverUrl) : '');
    if (!textToCopy) return;
    const ok = await copyTextToClipboard(textToCopy);
    if (ok) {
      const key = msg.id || msg.client_msg_id;
      setCopiedMessageId(key);
      setTimeout(() => {
        setCopiedMessageId((prev) => (prev === key ? null : prev));
      }, 1800);
    }
  };

  const handleCopyAllChat = async () => {
    if (!messages || messages.length === 0) return;
    const transcript = messages
      .map((m) => {
        const senderObj = users.find((u) => u.id === m.sender_id);
        const name =
          m.sender_username ||
          senderObj?.username ||
          (m.sender_id === currentUser?.id ? currentUser?.username : 'User');
        const time = formatMessageTime(m.timestamp);
        const content = m.message || m.file_metadata?.originalName || '[Attachment]';
        return `[${time}] ${name}: ${content}`;
      })
      .join('\n');

    const ok = await copyTextToClipboard(transcript);
    if (ok) {
      setCopiedAllChat(true);
      setTimeout(() => setCopiedAllChat(false), 2000);
    }
  };

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  const isGroup = activeConversation.type === 'group';
  const activeGroup = isGroup
    ? groups.find((g) => g.id === activeConversation.id)
    : null;
  const activePeer = !isGroup
    ? users.find((u) => u.id === activeConversation.id)
    : null;

  // Auto-scroll to latest message when messages or typers change
  useEffect(() => {
    if (highlightedMessageId) {
      const el = document.getElementById(`msg-${highlightedMessageId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, typers.length, activeConversation.id, highlightedMessageId]);

  const handleInputChange = (e) => {
    const val = e.target.value;
    setInputText(val);

    onNotifyTyping(val.trim().length > 0);
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    typingTimeoutRef.current = setTimeout(() => {
      onNotifyTyping(false);
    }, 2500);
  };

  const handleSend = async (e) => {
    e?.preventDefault();
    setUploadError('');

    if (selectedFile) {
      setIsUploading(true);
      try {
        await onUploadFile(selectedFile, inputText.trim());
        setSelectedFile(null);
        setInputText('');
        onNotifyTyping(false);
      } catch (err) {
        setUploadError(err.message || 'Failed to upload file over LAN.');
      } finally {
        setIsUploading(false);
      }
      return;
    }

    if (!inputText.trim()) return;
    const textToSend = inputText;
    setInputText('');
    onNotifyTyping(false);
    await onSendMessage({ text: textToSend, messageType: 'text' });
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend(e);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setUploadError('');
    }
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      setSelectedFile(file);
      setUploadError('');
    }
  };

  const filteredMessages = inChatFilter.trim()
    ? messages.filter((m) =>
        String(m.message || '')
          .toLowerCase()
          .includes(inChatFilter.trim().toLowerCase())
      )
    : messages;

  // Group messages by calendar day for clean date headers
  const renderedItems = [];
  let lastDateLabel = '';
  for (const msg of filteredMessages) {
    const dateLabel = formatDateHeading(msg.timestamp);
    if (dateLabel && dateLabel !== lastDateLabel) {
      renderedItems.push({ type: 'date', label: dateLabel, key: `date-${dateLabel}-${msg.id}` });
      lastDateLabel = dateLabel;
    }
    renderedItems.push({ type: 'message', msg, key: msg.client_msg_id || msg.id });
  }

  const isPublicGlobal =
    !activeConversation?.id ||
    activeConversation.id === 'public-chat' ||
    activeConversation.id === 'group-lan-general';

  const isPublicUnavailable =
    isPublicGlobal &&
    (publicChatDeleted ||
      !groups.some((g) => g.id === 'public-chat' || g.id === 'group-lan-general'));

  const connectedUsersCount =
    typeof onlineCount === 'number' && onlineCount > 0
      ? onlineCount
      : Math.max(users.filter((u) => u.is_online).length, connectionStatus === 'connected' ? 1 : 0);

  const title = isPublicGlobal
    ? activeGroup?.group_name || 'Public Local Chatroom'
    : isGroup
    ? activeGroup?.group_name || 'LAN Group'
    : activePeer?.username || 'Direct Conversation';

  const subtitle = isPublicGlobal
    ? `${connectedUsersCount} connected user${
        connectedUsersCount === 1 ? '' : 's'
      } online · Shared Global Room (public-chat)`
    : isGroup
    ? `${activeGroup?.members?.length || 1} members · ${
        activeGroup?.members?.filter((m) => m.is_online).length || 1
      } online on LAN`
    : activePeer?.is_online
    ? 'Online on local network'
    : activePeer?.last_seen
    ? `Offline · Last seen ${new Date(activePeer.last_seen).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      })}`
    : 'Offline';

  return (
    <section
      className={`chat-area ${isDraggingOver ? 'drag-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={handleDrop}
    >
      {/* Chat Header */}
      <header className="chat-header">
        <div className="chat-header-left">
          <button
            type="button"
            className="icon-btn mobile-menu-btn"
            onClick={onOpenMobileSidebar}
            title="Open Conversations"
          >
            <Menu size={20} />
          </button>

          {isGroup ? (
            <div className="conv-avatar group-avatar">
              <Hash size={18} />
            </div>
          ) : (
            <div
              className="conv-avatar"
              style={{ backgroundColor: activePeer?.avatar_color || '#2563eb' }}
            >
              <span>{getInitials(title)}</span>
              <span
                className={`presence-badge ${activePeer?.is_online ? 'online' : 'offline'}`}
              />
            </div>
          )}

          <div className="chat-title-block">
            <h2>{title}</h2>
            <div className="chat-subtitle">
              {!isGroup && (
                <span
                  className={`inline-presence-dot ${
                    activePeer?.is_online ? 'online' : 'offline'
                  }`}
                />
              )}
              <span>{subtitle}</span>
            </div>
          </div>
        </div>

        <div className="chat-header-actions">
          <div className="encryption-pill" title="Messages are encrypted at rest in SQLite with AES-256-GCM">
            <Lock size={13} />
            <span>AES-256-GCM</span>
          </div>

          <button
            type="button"
            className={`secondary-btn copy-chat-btn ${copiedAllChat ? 'copied' : ''}`}
            onClick={handleCopyAllChat}
            disabled={!messages || messages.length === 0}
            title="Copy entire chat history to clipboard"
          >
            {copiedAllChat ? <Check size={14} /> : <Copy size={14} />}
            <span>{copiedAllChat ? 'Copied Chat!' : 'Copy Chat'}</span>
          </button>

          {isPublicUnavailable ? (
            <button
              type="button"
              className="primary-btn copy-chat-btn"
              onClick={handleCreateFreshPublic}
              disabled={isCreatingPublic}
              title="Create a fresh Public Local Chatroom"
            >
              <Plus size={14} />
              <span>{isCreatingPublic ? 'Creating...' : 'Create Public Chat'}</span>
            </button>
          ) : (
            <button
              type="button"
              className="danger-outline-btn delete-chat-btn"
              onClick={() =>
                onDeleteChat?.(
                  isPublicGlobal ? 'public-chat' : activeConversation?.id,
                  isPublicGlobal || isGroup ? 'group' : 'direct'
                )
              }
              title={isPublicGlobal ? 'Delete Public Chat' : `Delete ${title}`}
            >
              <Trash2 size={14} />
              <span>{isPublicGlobal ? 'Delete Public Chat' : 'Delete Chat'}</span>
            </button>
          )}

          <button
            type="button"
            className={`icon-btn ${showInChatFilter ? 'active' : ''}`}
            onClick={() => setShowInChatFilter((v) => !v)}
            title="Filter messages in this conversation"
          >
            <Search size={17} />
          </button>
        </div>
      </header>

      {/* Optional In-Conversation Filter Bar */}
      {showInChatFilter && (
        <div className="inchat-search-bar">
          <Search size={15} />
          <input
            type="text"
            placeholder="Find text in current conversation..."
            value={inChatFilter}
            onChange={(e) => setInChatFilter(e.target.value)}
            autoFocus
          />
          {inChatFilter && (
            <span className="inchat-match-count">
              {filteredMessages.length} match{filteredMessages.length === 1 ? '' : 'es'}
            </span>
          )}
          <button
            type="button"
            className="icon-btn small"
            onClick={() => {
              setInChatFilter('');
              setShowInChatFilter(false);
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Automatic IP Change Discovery Success Banner */}
      {connectionStatus === 'connected' && discoveryStatus?.state === 'ip-updated' && (
        <div className="network-banner success-banner">
          <div className="network-banner-text">
            <Check size={16} />
            <span>
              <strong>{discoveryStatus.title}:</strong> {discoveryStatus.message}
            </span>
          </div>
        </div>
      )}

      {/* Connection Interruption / Auto-Discovery & Network Distinction Banner */}
      {connectionStatus !== 'connected' && (
        <div className="network-banner warning">
          <div className="network-banner-text">
            {discoveryStatus?.state === 'scanning' ? (
              <RefreshCw size={16} className="spin" />
            ) : (
              <WifiOff size={16} />
            )}
            <div>
              <div>
                <strong>
                  {manualOfflineSimulated
                    ? 'Simulated Wi-Fi Drop Active'
                    : discoveryStatus?.title ||
                      (connectionStatus === 'reconnecting'
                        ? 'Reconnecting to Saved LAN Server...'
                        : 'Disconnected from LAN Server')}
                </strong>
                {outboxCount > 0 ? ` · ${outboxCount} message(s) queued` : ''}
              </div>
              <div style={{ fontSize: '11.5px', opacity: 0.9 }}>
                {manualOfflineSimulated
                  ? 'Messages you send are queued locally in IndexedDB and will auto-send upon reconnection.'
                  : discoveryStatus?.message ||
                    'Automatically attempting to reconnect and scanning the local network if the server IP changed...'}
              </div>
            </div>
          </div>
          {manualOfflineSimulated ? (
            <button
              type="button"
              className="banner-action-btn"
              onClick={onToggleSimulatedOffline}
            >
              <RefreshCw size={13} />
              <span>Reconnect Now</span>
            </button>
          ) : (
            onRetryAutoDiscovery && (
              <button
                type="button"
                className="banner-action-btn"
                onClick={onRetryAutoDiscovery}
                disabled={discoveryStatus?.state === 'scanning'}
              >
                <RefreshCw
                  size={13}
                  className={discoveryStatus?.state === 'scanning' ? 'spin' : ''}
                />
                <span>
                  {discoveryStatus?.state === 'scanning' ? 'Scanning LAN...' : 'Auto-Discover Server'}
                </span>
              </button>
            )
          )}
        </div>
      )}

      {/* Message History Container */}
      <div className="messages-viewport">
        {isPublicUnavailable ? (
          <div className="empty-chat-state fresh-public-card">
            <div className="empty-chat-icon">
              <Hash size={30} />
            </div>
            <h3>Public Chat Deleted</h3>
            <p>
              The previous public chatroom has been deleted. Create a fresh public chatroom below to start a brand-new conversation across all devices on your local network.
            </p>
            <form className="fresh-public-form" onSubmit={handleCreateFreshPublic}>
              <input
                type="text"
                className="text-input"
                value={freshPublicName}
                onChange={(e) => setFreshPublicName(e.target.value)}
                placeholder="Public Local Chatroom"
                maxLength={50}
              />
              <button
                type="submit"
                className="primary-btn"
                disabled={isCreatingPublic}
              >
                <Plus size={16} />
                <span>{isCreatingPublic ? 'Creating...' : 'Create Fresh Public Chat'}</span>
              </button>
            </form>
          </div>
        ) : renderedItems.length === 0 ? (
          <div className="empty-chat-state">
            <div className="empty-chat-icon">
              {isGroup ? <Users size={30} /> : <Lock size={30} />}
            </div>
            <h3>{inChatFilter ? 'No matching messages found' : `Start chatting in ${title}`}</h3>
            <p>
              {inChatFilter
                ? 'Try a different search term or open global search.'
                : 'Messages are transmitted directly over your local Wi-Fi network and persisted in SQLite + IndexedDB.'}
            </p>
          </div>
        ) : (
          renderedItems.map((item) => {
            if (item.type === 'date') {
              return (
                <div key={item.key} className="date-divider">
                  <span>{item.label}</span>
                </div>
              );
            }

            const { msg } = item;
            const isOwn = msg.sender_id === currentUser?.id;
            const senderObj = users.find((u) => u.id === msg.sender_id);
            const senderName =
              msg.sender_username || senderObj?.username || (isOwn ? currentUser?.username : 'Peer');
            const senderColor =
              msg.sender_avatar_color || senderObj?.avatar_color || '#2563eb';
            const isHighlighted = highlightedMessageId && msg.id === highlightedMessageId;

            const fileUrl = msg.file_metadata?.url
              ? resolveAssetUrl(msg.file_metadata.url, serverUrl)
              : null;

            return (
              <div
                key={item.key}
                id={`msg-${msg.id}`}
                className={`message-row ${isOwn ? 'own' : 'incoming'} ${
                  isHighlighted ? 'highlighted' : ''
                }`}
              >
                {!isOwn && (
                  <div
                    className="message-avatar"
                    style={{ backgroundColor: senderColor }}
                    title={senderName}
                  >
                    {getInitials(senderName)}
                  </div>
                )}

                <div className="message-bubble">
                  <div className="message-bubble-top">
                    <div
                      className="message-sender-name"
                      style={{ color: isOwn ? 'rgba(255, 255, 255, 0.92)' : senderColor }}
                    >
                      {senderName}
                    </div>
                    <button
                      type="button"
                      className={`msg-copy-btn ${
                        copiedMessageId === (msg.id || msg.client_msg_id) ? 'copied' : ''
                      }`}
                      onClick={() => handleCopyMessage(msg)}
                      title="Copy message"
                    >
                      {copiedMessageId === (msg.id || msg.client_msg_id) ? (
                        <>
                          <Check size={12} />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={12} />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Image Attachment */}
                  {msg.message_type === 'image' && fileUrl && (
                    <div className="message-image-container">
                      <img
                        src={fileUrl}
                        alt={msg.file_metadata?.originalName || 'LAN Image'}
                        className="message-image"
                        onClick={() => setLightboxUrl(fileUrl)}
                      />
                    </div>
                  )}

                  {/* Document Attachment */}
                  {msg.message_type === 'document' && fileUrl && (
                    <div className="message-document-card">
                      <div className="doc-icon">
                        <FileText size={20} />
                      </div>
                      <div className="doc-meta">
                        <div className="doc-name">
                          {msg.file_metadata?.originalName || msg.message || 'Document'}
                        </div>
                        <div className="doc-size">
                          {formatFileSize(msg.file_metadata?.size)}
                        </div>
                      </div>
                      <a
                        href={fileUrl}
                        download={msg.file_metadata?.originalName || true}
                        target="_blank"
                        rel="noreferrer"
                        className="doc-download-btn"
                        title="Download file from LAN server"
                      >
                        <Download size={16} />
                      </a>
                    </div>
                  )}

                  {/* Message Text / Caption */}
                  {msg.message &&
                    !(
                      msg.message_type !== 'text' &&
                      msg.message === msg.file_metadata?.originalName
                    ) && <div className="message-text">{msg.message}</div>}

                  {/* Timestamp & Delivery / Read Status */}
                  <div className="message-meta">
                    <span
                      className="message-time"
                      title={new Date(msg.timestamp).toLocaleString()}
                    >
                      {formatMessageTime(msg.timestamp)}
                    </span>
                    {isOwn && <DeliveryStatusIcon status={msg.delivery_status} />}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* Active Typing Indicator */}
        {typers.length > 0 && (
          <div className="typing-indicator-row">
            <div className="typing-dots">
              <span />
              <span />
              <span />
            </div>
            <span className="typing-label">
              {typers.join(', ')} {typers.length === 1 ? 'is' : 'are'} typing...
            </span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Selected File Preview Bar before sending */}
      {selectedFile && (
        <div className="attachment-staging-bar">
          <div className="staged-file-info">
            {selectedFile.type.startsWith('image/') ? (
              <ImageIcon size={18} />
            ) : (
              <FileText size={18} />
            )}
            <div>
              <div className="staged-file-name">{selectedFile.name}</div>
              <div className="staged-file-size">{formatFileSize(selectedFile.size)}</div>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn small"
            onClick={() => setSelectedFile(null)}
            title="Remove attachment"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {uploadError && <div className="upload-error-banner">{uploadError}</div>}

      {/* Message Input Composer */}
      <form className="chat-composer" onSubmit={handleSend}>
        <input
          ref={fileInputRef}
          type="file"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        <button
          type="button"
          className="icon-btn attach-btn"
          onClick={() => fileInputRef.current?.click()}
          title="Send Image or Document over LAN (Max 25 MB)"
          disabled={isUploading || isPublicUnavailable}
        >
          <Paperclip size={19} />
        </button>

        <textarea
          className="composer-input"
          rows={1}
          placeholder={
            isPublicUnavailable
              ? 'Create a fresh public chatroom above to start messaging...'
              : selectedFile
              ? 'Add an optional caption and press Send...'
              : `Message ${title}...`
          }
          value={inputText}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          disabled={isUploading || isPublicUnavailable}
        />

        <button
          type="submit"
          className="send-btn"
          disabled={isUploading || isPublicUnavailable || (!inputText.trim() && !selectedFile)}
          title="Send Message (Enter)"
        >
          <Send size={18} />
        </button>
      </form>

      {/* Image Lightbox Modal */}
      {lightboxUrl && (
        <div className="modal-backdrop" onClick={() => setLightboxUrl(null)}>
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="lightbox-close"
              onClick={() => setLightboxUrl(null)}
            >
              <X size={20} />
            </button>
            <img src={lightboxUrl} alt="Full size preview" />
          </div>
        </div>
      )}
    </section>
  );
}

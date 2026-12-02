import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FilePlus,
  FolderPlus,
  RefreshCw,
  MoreHorizontal,
  Download,
  Upload,
  Trash2,
  X
} from 'lucide-react';
import { resolveAssetUrl } from '../services/api';

function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}K`;
  return `${(n / (1024 * 1024)).toFixed(1)}M`;
}

function toSlugFile(name, ext) {
  const clean = String(name || 'module')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]/g, '');
  return `${clean || 'module'}.${ext}`;
}

/**
 * Authentic VS Code Seti-style mini file extension glyph (TS, TSX, JS, JSON, MD, etc.)
 */
export function SetiFileIcon({ filename = '' }) {
  const lower = String(filename).toLowerCase();
  const ext = lower.includes('.') ? lower.split('.').pop() : '';

  if (ext === 'tsx') return <span className="seti-glyph tsx">TS</span>;
  if (ext === 'ts') return <span className="seti-glyph ts">TS</span>;
  if (ext === 'jsx' || ext === 'js') return <span className="seti-glyph js">JS</span>;
  if (ext === 'json') return <span className="seti-glyph json">{'{}'}</span>;
  if (ext === 'md') return <span className="seti-glyph md">M↓</span>;
  if (ext === 'css' || ext === 'scss') return <span className="seti-glyph css">#</span>;
  if (ext === 'html') return <span className="seti-glyph html">&lt;&gt;</span>;
  if (ext === 'py') {
    return (
      <span className="seti-glyph py" aria-hidden="true">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
          <path
            d="M11.91 2C6.95 2 7.26 4.15 7.26 4.15L7.27 6.38H12V7.05H5.39C5.39 7.05 2.22 6.69 2.22 11.71C2.22 16.73 4.99 16.55 4.99 16.55H6.64V14.22C6.64 14.22 6.55 11.45 9.37 11.45H14.07C14.07 11.45 16.71 11.49 16.71 8.89V4.58C16.71 4.58 17.11 2 11.91 2ZM9.3 3.49C9.77 3.49 10.15 3.87 10.15 4.34C10.15 4.81 9.77 5.19 9.3 5.19C8.83 5.19 8.45 4.81 8.45 4.34C8.45 3.87 8.83 3.49 9.3 3.49Z"
            fill="#519ABA"
          />
          <path
            d="M12.09 22C17.05 22 16.74 19.85 16.74 19.85L16.73 17.62H12V16.95H18.61C18.61 16.95 21.78 17.31 21.78 12.29C21.78 7.27 19.01 7.45 19.01 7.45H17.36V9.78C17.36 9.78 17.45 12.55 14.63 12.55H9.93C9.93 12.55 7.29 12.51 7.29 15.11V19.42C7.29 19.42 6.89 22 12.09 22ZM14.7 20.51C14.23 20.51 13.85 20.13 13.85 19.66C13.85 19.19 14.23 18.81 14.7 18.81C15.17 18.81 15.55 19.19 15.55 19.66C15.55 20.13 15.17 20.51 14.7 20.51Z"
            fill="#519ABA"
          />
        </svg>
      </span>
    );
  }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) {
    return <span className="seti-glyph img">IMG</span>;
  }
  if (ext === 'pdf') return <span className="seti-glyph pdf">PDF</span>;
  if (['zip', '7z', 'tar', 'gz', 'rar'].includes(ext)) {
    return <span className="seti-glyph zip">ZIP</span>;
  }
  return <span className="seti-glyph txt">≡</span>;
}

export default function Sidebar({
  activeView = 'explorer',
  activeEditorTab = 'genetic-demo',
  hasQ2File = false,
  onOpenGenetic,
  onOpenQ2,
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
  onOpenSearch,
  onOpenSettings,
  onUploadClick,
  onSearchMessages,
  onSelectSearchResult,
  sharedFiles = [],
  serverUrl,
  isDownloadingAll = false,
  onDownloadAllFiles,
  onRefreshSharedFiles,
  connectionStatus,
  outboxCount,
  mobileSidebarOpen,
  onCloseMobileSidebar
}) {
  const [treeOpen, setTreeOpen] = useState({
    root: true,
    vscode: false,
    nodeModules: false,
    src: true,
    peers: true,
    uploads: true
  });

  // Search view state
  const [sidebarSearchQuery, setSidebarSearchQuery] = useState('');
  const [sidebarSearchResults, setSidebarSearchResults] = useState([]);
  const [isSidebarSearching, setIsSidebarSearching] = useState(false);

  useEffect(() => {
    if (activeView !== 'search') return;
    const q = sidebarSearchQuery.trim();
    if (!q) {
      setSidebarSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSidebarSearching(true);
      try {
        const res = await onSearchMessages?.(q, false);
        setSidebarSearchResults(res || []);
      } finally {
        setIsSidebarSearching(false);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [activeView, sidebarSearchQuery, onSearchMessages]);

  const toggleNode = (key) => {
    setTreeOpen((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const peerUsers = users.filter((u) => u.id !== currentUser?.id);

  const publicGroup = groups.find(
    (g) => g.id === 'public-chat' || g.id === 'group-lan-general'
  );
  const hasPublicChat = !publicChatDeleted && Boolean(publicGroup);

  const customGroups = groups.filter(
    (g) => g.id !== 'public-chat' && g.id !== 'group-lan-general'
  );

  const publicChatSummary =
    summaries?.groups?.['public-chat'] || summaries?.groups?.['group-lan-general'];

  const isPublicActive =
    activeConversation?.type === 'group' &&
    (!activeConversation?.id ||
      activeConversation.id === 'public-chat' ||
      activeConversation.id === 'group-lan-general');

  const viewTitle =
    activeView === 'search'
      ? 'SEARCH'
      : activeView === 'peers'
      ? 'SOURCE CONTROL'
      : activeView === 'files'
      ? 'EXTENSIONS'
      : 'EXPLORER';

  const getSearchConvMeta = (msg) => {
    if (msg.conversation_type === 'group') {
      const isPub =
        msg.receiver_id === 'public-chat' || msg.receiver_id === 'group-lan-general';
      const grp = groups.find((g) => g.id === msg.receiver_id);
      return {
        targetId: msg.receiver_id,
        type: 'group',
        label: isPub ? 'AI/genetic.py' : `AI/${toSlugFile(grp?.group_name || 'channel', 'py')}`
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
    <aside className={`vsc-sidebar ${mobileSidebarOpen ? 'mobile-open' : ''}`}>
      {/* Sidebar View Header (EXPLORER ... ) */}
      <div className="vsc-sidebar-header">
        <span className="vsc-sidebar-title">{viewTitle}</span>
        <div className="vsc-sidebar-header-actions">
          <button
            type="button"
            className="vsc-icon-btn"
            onClick={onOpenSettings}
            title="Views and More Actions..."
          >
            <MoreHorizontal size={15} />
          </button>
          {mobileSidebarOpen && (
            <button
              type="button"
              className="vsc-icon-btn mobile-only-btn"
              onClick={onCloseMobileSidebar}
              title="Close Side Bar"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* VIEW: SEARCH */}
      {activeView === 'search' ? (
        <div className="vsc-sidebar-body vsc-search-view">
          <div className="vsc-search-input-box">
            <input
              type="text"
              className="vsc-input compact"
              placeholder="Search"
              value={sidebarSearchQuery}
              onChange={(e) => setSidebarSearchQuery(e.target.value)}
              autoFocus
            />
          </div>
          <div className="vsc-search-results">
            {isSidebarSearching ? (
              <div className="vsc-tree-empty">Searching workspace...</div>
            ) : !sidebarSearchQuery.trim() ? (
              <div className="vsc-tree-empty">
                Type to search across files and channels.
              </div>
            ) : sidebarSearchResults.length === 0 ? (
              <div className="vsc-tree-empty">No results found.</div>
            ) : (
              sidebarSearchResults.map((msg) => {
                const conv = getSearchConvMeta(msg);
                return (
                  <button
                    type="button"
                    key={msg.id}
                    className="vsc-search-hit"
                    onClick={() => {
                      onSelectSearchResult?.({
                        targetId: conv.targetId,
                        type: conv.type,
                        messageId: msg.id
                      });
                      onCloseMobileSidebar?.();
                    }}
                  >
                    <div className="vsc-search-hit-file">
                      <SetiFileIcon filename={conv.label} />
                      <span>{conv.label}</span>
                    </div>
                    <div className="vsc-search-hit-line">{msg.message}</div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : activeView === 'peers' ? (
        /* VIEW: SOURCE CONTROL (Shows active anonymous nodes disguised as changes/branches) */
        <div className="vsc-sidebar-body">
          <div className="vsc-section-header static">
            <span>ACTIVE NODES ({onlineCount})</span>
          </div>
          <div className="vsc-tree-scroll">
            <div className="vsc-tree-row">
              <button
                type="button"
                className="vsc-tree-item-main"
                style={{ paddingLeft: 14 }}
                onClick={() => onSelectConversation({ id: 'public-chat', type: 'group' })}
              >
                <SetiFileIcon filename="genetic.py" />
                <span className="vsc-tree-label">genetic.py (local)</span>
                <span className="vsc-git-letter mod">M</span>
              </button>
            </div>

            {peerUsers.map((peer, idx) => {
              const peerFile = `anon_${String(peer.id || idx).slice(-4)}.py`;
              const isDirectActive =
                activeConversation?.type === 'direct' && activeConversation?.id === peer.id;
              return (
                <div
                  key={peer.id}
                  className={`vsc-tree-row ${isDirectActive ? 'active' : ''}`}
                >
                  <button
                    type="button"
                    className="vsc-tree-item-main"
                    style={{ paddingLeft: 14 }}
                    onClick={() => {
                      onSelectConversation({ id: peer.id, type: 'direct' });
                      onCloseMobileSidebar?.();
                    }}
                  >
                    <SetiFileIcon filename={peerFile} />
                    <span className="vsc-tree-label">{peerFile}</span>
                    <span className={`vsc-git-letter ${peer.is_online ? 'add' : 'dim'}`}>
                      {peer.is_online ? 'U' : 'D'}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : activeView === 'files' ? (
        /* VIEW: EXTENSIONS / UPLOADS MANAGER (With Upload & Ctrl+D Download All) */
        <div className="vsc-sidebar-body">
          <div className="vsc-files-cta">
            <div className="vsc-btn-row-tight">
              <button
                type="button"
                className="vsc-btn primary small flex-1"
                onClick={onUploadClick}
                title="Upload files to src/uploads"
              >
                <Upload size={12} />
                <span>Upload Files</span>
              </button>
              <button
                type="button"
                className="vsc-btn secondary small flex-1"
                onClick={onDownloadAllFiles}
                disabled={isDownloadingAll}
                title="Download all shared files as ZIP (Ctrl+D)"
              >
                <Download size={12} className={isDownloadingAll ? 'spin' : ''} />
                <span>All (Ctrl+D)</span>
              </button>
            </div>
          </div>

          <div className="vsc-section-header static">
            <span>WORKSPACE FILES ({sharedFiles.length})</span>
            <button
              type="button"
              className="vsc-icon-btn tiny"
              onClick={onRefreshSharedFiles}
              title="Refresh"
            >
              <RefreshCw size={12} />
            </button>
          </div>

          <div className="vsc-tree-scroll">
            {sharedFiles.length === 0 ? (
              <div className="vsc-tree-empty">
                No files in src/uploads yet. Click Upload Files or drop files anywhere.
              </div>
            ) : (
              sharedFiles.map((file) => {
                const fileUrl = resolveAssetUrl(file.url, serverUrl);
                return (
                  <div key={file.id || file.filename} className="vsc-tree-row">
                    <a
                      href={fileUrl}
                      download={file.originalName || true}
                      target="_blank"
                      rel="noreferrer"
                      className="vsc-tree-item-main"
                      style={{ paddingLeft: 14 }}
                      title={`Download ${file.originalName}`}
                    >
                      <SetiFileIcon filename={file.originalName || file.filename} />
                      <span className="vsc-tree-label">{file.originalName || file.filename}</span>
                      <span className="vsc-tree-meta">{formatFileSize(file.size)}</span>
                    </a>
                    <a
                      href={fileUrl}
                      download={file.originalName || true}
                      target="_blank"
                      rel="noreferrer"
                      className="vsc-row-action"
                      title="Download"
                    >
                      <Download size={12} />
                    </a>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* DEFAULT VIEW: 1:1 AUTHENTIC VS CODE FILE EXPLORER — Folder "AI" with single file "genetic.py" */
        <div className="vsc-sidebar-body">
          <div className="vsc-section-header workspace-root">
            <button
              type="button"
              className="vsc-section-toggle"
              onClick={() => toggleNode('root')}
            >
              {treeOpen.root ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span>AI</span>
            </button>
            <div className="vsc-section-actions hover-reveal">
              <button
                type="button"
                className="vsc-icon-btn tiny"
                onClick={onOpenNewGroup}
                title="New File..."
              >
                <FilePlus size={13} />
              </button>
              <button
                type="button"
                className="vsc-icon-btn tiny"
                onClick={onUploadClick}
                title="Upload Files..."
              >
                <FolderPlus size={13} />
              </button>
              <button
                type="button"
                className="vsc-icon-btn tiny"
                onClick={onRefreshSharedFiles}
                title="Refresh Explorer"
              >
                <RefreshCw size={12} />
              </button>
            </div>
          </div>

          {treeOpen.root && (
            <div className="vsc-tree-scroll">
              {/* Pure genetic.py demo code file */}
              <div className={`vsc-tree-row ${activeEditorTab === 'genetic-demo' ? 'active' : ''}`}>
                <button
                  type="button"
                  className="vsc-tree-item-main depth-1"
                  onClick={() => {
                    onOpenGenetic?.();
                    onCloseMobileSidebar?.();
                  }}
                >
                  <SetiFileIcon filename="genetic.py" />
                  <span className="vsc-tree-label">genetic.py</span>
                </button>
              </div>

              {/* Auto-created q2.py chat file (appears as soon as chatting starts) */}
              {hasQ2File && (
                hasPublicChat ? (
                  <div className={`vsc-tree-row ${activeEditorTab === 'q2-chat' ? 'active' : ''}`}>
                    <button
                      type="button"
                      className="vsc-tree-item-main depth-1"
                      onClick={() => {
                        onOpenQ2?.();
                        onCloseMobileSidebar?.();
                      }}
                    >
                      <SetiFileIcon filename="q2.py" />
                      <span className="vsc-tree-label">q2.py</span>
                      {publicChatSummary?.unreadCount > 0 ? (
                        <span className="vsc-git-letter mod">M</span>
                      ) : (
                        outboxCount > 0 && <span className="vsc-git-letter mod">•</span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="vsc-row-action danger"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteChat?.('public-chat', 'group');
                      }}
                      title="Delete q2.py (Clear Chat)"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ) : (
                  <div className="vsc-tree-row">
                    <button
                      type="button"
                      className="vsc-tree-item-main depth-1"
                      onClick={() => {
                        onCreatePublicChat?.({ groupName: 'Public Local Chatroom' });
                        onOpenQ2?.();
                        onCloseMobileSidebar?.();
                      }}
                    >
                      <FilePlus size={13} className="vsc-file-icon ts" />
                      <span className="vsc-tree-label">Restore q2.py</span>
                    </button>
                  </div>
                )
              )}
            </div>
          )}

          {/* Classic VS Code Pinned Bottom Collapsible Panes */}
          <div className="vsc-sidebar-bottom-sections">
            <div className="vsc-bottom-pane-header">
              <ChevronRight size={13} />
              <span>OUTLINE</span>
            </div>
            <div className="vsc-bottom-pane-header">
              <ChevronRight size={13} />
              <span>TIMELINE</span>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

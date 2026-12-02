import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  ArrowLeft,
  ArrowRight,
  PanelLeft,
  PanelBottom,
  PanelRight,
  Minus,
  Square,
  X,
  GitBranch,
  RefreshCw,
  Bell,
  XCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Check,
  Download
} from 'lucide-react';

/**
 * Official Visual Studio Code Ribbon SVG.
 */
export function VSCodeLogoIcon({ size = 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
      className="vsc-logo-svg"
    >
      <path
        d="M74.9 6.7L36.5 42.3L16.2 27.1L7.5 31.4V68.6L16.2 72.9L36.5 57.7L74.9 93.3L92.5 84.8V15.2L74.9 6.7Z"
        fill="#0065A9"
      />
      <path
        d="M74.9 6.7L36.5 42.3L49.1 50L74.9 30.8V6.7Z"
        fill="#007ACC"
      />
      <path
        d="M74.9 69.2L49.1 50L36.5 57.7L74.9 93.3V69.2Z"
        fill="#007ACC"
      />
      <path
        d="M74.9 6.7V93.3L92.5 84.8V15.2L74.9 6.7Z"
        fill="#1F9CF0"
      />
    </svg>
  );
}

/**
 * VS Code Remote Window chevron icon (`><`).
 */
function RemoteChevronsIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M5.5 3.5L10 8l-4.5 4.5-.7-.7L8.6 8 4.8 4.2l.7-.7zm5 9L6 8l4.5-4.5.7.7L7.4 8l3.8 3.8-.7.7z" />
    </svg>
  );
}

/**
 * Exact VS Code Title Bar + Menu Bar + Command Center + Layout Icons + Window Controls.
 */
export function VSCodeTitleBar({
  workspaceTitle = 'workspace',
  activeFileLabel = 'App.tsx',
  onOpenSearch,
  onOpenSettings,
  onOpenNewGroup,
  onCreatePublicChat,
  onUploadClick,
  onDownloadAllFiles,
  isDownloadingAll = false,
  sharedFilesCount = 0,
  onToggleSidebar,
  onTogglePanel,
  sidebarVisible = true,
  panelVisible = true,
  theme = 'dark',
  onToggleTheme,
  onLogout,
  isLoggedIn = false
}) {
  const [openMenu, setOpenMenu] = useState(null);
  const menuBarRef = useRef(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleOutside = (e) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openMenu]);

  const runAction = (fn) => {
    setOpenMenu(null);
    fn?.();
  };

  const menus = [
    {
      id: 'File',
      items: isLoggedIn
        ? [
            { label: 'New Channel File...', shortcut: '', action: onOpenNewGroup },
            {
              label: 'New genetic.py (Fresh Public)',
              shortcut: '',
              action: () => onCreatePublicChat?.({ groupName: 'Public Local Chatroom' })
            },
            { label: 'Upload Files...', shortcut: '', action: onUploadClick },
            { divider: true },
            {
              label: `Download All Files (${sharedFilesCount})`,
              shortcut: 'Ctrl+D',
              action: onDownloadAllFiles
            },
            { divider: true },
            { label: 'Preferences: Settings', shortcut: 'Ctrl+,', action: onOpenSettings },
            { label: 'Close Folder / Disconnect', shortcut: '', action: onLogout }
          ]
        : [{ label: 'Preferences: Color Theme', shortcut: '', action: onToggleTheme }]
    },
    {
      id: 'Edit',
      items: isLoggedIn
        ? [
            { label: 'Find in Files...', shortcut: 'Ctrl+P', action: onOpenSearch },
            { label: 'Download All Workspace Files', shortcut: 'Ctrl+D', action: onDownloadAllFiles }
          ]
        : [{ label: 'Toggle Color Theme', shortcut: '', action: onToggleTheme }]
    },
    {
      id: 'Selection',
      items: [
        {
          label: 'Download All Files (.zip)',
          shortcut: 'Ctrl+D',
          action: onDownloadAllFiles,
          disabled: !isLoggedIn
        }
      ]
    },
    {
      id: 'View',
      items: [
        {
          label: 'Command Palette...',
          shortcut: 'Ctrl+P',
          action: onOpenSearch,
          disabled: !isLoggedIn
        },
        { divider: true },
        {
          label: `${sidebarVisible ? 'Hide' : 'Show'} Primary Side Bar`,
          shortcut: 'Ctrl+B',
          action: onToggleSidebar,
          disabled: !isLoggedIn
        },
        {
          label: `${panelVisible ? 'Hide' : 'Show'} Panel`,
          shortcut: 'Ctrl+J',
          action: onTogglePanel,
          disabled: !isLoggedIn
        },
        { divider: true },
        {
          label: `Color Theme: ${theme === 'dark' ? 'Light Modern' : 'Dark Modern'}`,
          shortcut: '',
          action: onToggleTheme
        }
      ]
    },
    {
      id: 'Go',
      items: isLoggedIn
        ? [{ label: 'Go to File / Message...', shortcut: 'Ctrl+P', action: onOpenSearch }]
        : [{ label: 'Welcome', shortcut: '', action: () => {} }]
    },
    {
      id: 'Run',
      items: [
        {
          label: 'Export All Files (ZIP)',
          shortcut: 'Ctrl+D',
          action: onDownloadAllFiles,
          disabled: !isLoggedIn
        }
      ]
    },
    {
      id: 'Terminal',
      items: [
        {
          label: `${panelVisible ? 'Hide' : 'New'} Terminal`,
          shortcut: 'Ctrl+J',
          action: onTogglePanel,
          disabled: !isLoggedIn
        }
      ]
    },
    {
      id: 'Help',
      items: [
        {
          label: 'Download All Files',
          shortcut: 'Ctrl+D',
          action: onDownloadAllFiles,
          disabled: !isLoggedIn
        },
        {
          label: 'Quick Open Search',
          shortcut: 'Ctrl+P',
          action: onOpenSearch,
          disabled: !isLoggedIn
        },
        {
          label: 'Toggle Side Bar',
          shortcut: 'Ctrl+B',
          action: onToggleSidebar,
          disabled: !isLoggedIn
        }
      ]
    }
  ];

  return (
    <header className="vsc-titlebar" ref={menuBarRef}>
      <div className="vsc-titlebar-left">
        <div className="vsc-app-icon" title="Visual Studio Code">
          <VSCodeLogoIcon size={16} />
        </div>

        <nav className="vsc-menubar" aria-label="Application Menu">
          {menus.map((menu) => (
            <div key={menu.id} className="vsc-menu-wrapper">
              <button
                type="button"
                className={`vsc-menu-trigger ${openMenu === menu.id ? 'open' : ''}`}
                onClick={() => setOpenMenu((prev) => (prev === menu.id ? null : menu.id))}
                onMouseEnter={() => {
                  if (openMenu) setOpenMenu(menu.id);
                }}
              >
                {menu.id}
              </button>

              {openMenu === menu.id && (
                <div className="vsc-menu-dropdown" role="menu">
                  {menu.items.map((item, idx) =>
                    item.divider ? (
                      <div key={`div-${idx}`} className="vsc-menu-divider" />
                    ) : (
                      <button
                        key={item.label}
                        type="button"
                        role="menuitem"
                        className="vsc-menu-item"
                        disabled={item.disabled}
                        onClick={() => runAction(item.action)}
                      >
                        <span>{item.label}</span>
                        {item.shortcut && (
                          <span className="vsc-menu-shortcut">{item.shortcut}</span>
                        )}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          ))}
        </nav>
      </div>

      {/* Authentic VS Code Command Center with Back/Forward arrows */}
      <div className="vsc-titlebar-center">
        <div className="vsc-nav-arrows" aria-hidden="true">
          <span className="vsc-nav-arrow">
            <ArrowLeft size={14} />
          </span>
          <span className="vsc-nav-arrow">
            <ArrowRight size={14} />
          </span>
        </div>

        <button
          type="button"
          className="vsc-command-center"
          onClick={() => (isLoggedIn ? onOpenSearch?.() : null)}
          title={isLoggedIn ? 'Search (Ctrl+P)' : 'Visual Studio Code'}
        >
          <Search size={13} />
          <span className="vsc-command-center-text">
            {isLoggedIn ? workspaceTitle : 'Visual Studio Code'}
          </span>
        </button>
      </div>

      {/* Monochrome VS Code Layout Toggles & Native Windows Controls */}
      <div className="vsc-titlebar-right">
        {isLoggedIn && (
          <div className="vsc-layout-toggles">
            <button
              type="button"
              className={`vsc-titlebar-action ${sidebarVisible ? 'active' : ''}`}
              onClick={onToggleSidebar}
              title="Toggle Primary Side Bar (Ctrl+B)"
            >
              <PanelLeft size={15} />
            </button>
            <button
              type="button"
              className={`vsc-titlebar-action ${panelVisible ? 'active' : ''}`}
              onClick={onTogglePanel}
              title="Toggle Panel (Ctrl+J)"
            >
              <PanelBottom size={15} />
            </button>
            <button
              type="button"
              className="vsc-titlebar-action"
              onClick={onDownloadAllFiles}
              disabled={isDownloadingAll}
              title={`Download All Shared Files (${sharedFilesCount}) — Ctrl+D`}
            >
              <PanelRight size={15} />
            </button>
          </div>
        )}

        <div className="vsc-window-controls" aria-hidden="true">
          <span className="vsc-win-btn">
            <Minus size={14} />
          </span>
          <span className="vsc-win-btn">
            <Square size={10} />
          </span>
          <span className="vsc-win-btn close">
            <X size={14} />
          </span>
        </div>
      </div>
    </header>
  );
}

/**
 * Exact VS Code Status Bar (22px).
 */
export function VSCodeStatusBar({
  connectionStatus = 'disconnected',
  serverUrl = '',
  onlineCount = 0,
  outboxCount = 0,
  lineCount = 1,
  sharedFilesCount = 0,
  isDownloadingAll = false,
  onDownloadAllFiles,
  onOpenSettings,
  theme = 'dark',
  onToggleTheme,
  isLoggedIn = false
}) {
  const hostShort = serverUrl
    ? serverUrl.replace(/^https?:\/\//i, '')
    : 'local';

  return (
    <footer
      className={`vsc-statusbar ${
        !isLoggedIn ? 'idle' : connectionStatus === 'connected' ? 'connected' : 'offline'
      }`}
    >
      <div className="vsc-status-left">
        {/* Iconic VS Code Remote Indicator Pill */}
        <button
          type="button"
          className="vsc-status-remote"
          onClick={onOpenSettings}
          title={isLoggedIn ? `Remote: ${serverUrl}` : 'Open Remote Window'}
        >
          <RemoteChevronsIcon />
          {isLoggedIn && <span>SSH: {hostShort}</span>}
        </button>

        {isLoggedIn && (
          <>
            <span className="vsc-status-item" title="Git Branch: main">
              <GitBranch size={12} />
              <span>main*</span>
            </span>

            <span
              className="vsc-status-item"
              title={outboxCount > 0 ? `${outboxCount} unsynced changes` : 'Synchronized'}
            >
              <RefreshCw size={11} className={connectionStatus === 'reconnecting' ? 'spin' : ''} />
              {outboxCount > 0 && <span>{outboxCount}↑</span>}
            </span>

            <span className="vsc-status-item hide-sm" title="No Problems">
              <XCircle size={12} />
              <span>0</span>
              <AlertTriangle size={12} style={{ marginLeft: 3 }} />
              <span>0</span>
            </span>

            <button
              type="button"
              className="vsc-status-item clickable"
              onClick={onDownloadAllFiles}
              disabled={isDownloadingAll}
              title="Download All Workspace Files (Ctrl+D)"
            >
              <Download size={11} />
              <span>{isDownloadingAll ? 'Zipping...' : `${sharedFilesCount}`}</span>
            </button>
          </>
        )}
      </div>

      <div className="vsc-status-right">
        {isLoggedIn && (
          <>
            <span className="vsc-status-item hide-sm">Ln {Math.max(1, lineCount)}, Col 1</span>
            <span className="vsc-status-item hide-md">Spaces: 4</span>
            <span className="vsc-status-item hide-md">UTF-8</span>
            <span className="vsc-status-item hide-lg">LF</span>
            <span className="vsc-status-item hide-sm" title={`${onlineCount} active node(s)`}>
              {'{ } Python'}
            </span>
            <span className="vsc-status-item hide-lg">
              <span>3.12.4 (&apos;venv&apos;)</span>
            </span>
          </>
        )}

        <button
          type="button"
          className="vsc-status-item clickable"
          onClick={onToggleTheme}
          title="Switch Color Theme"
        >
          {theme === 'dark' ? 'Dark Modern' : 'Light Modern'}
        </button>

        <span className="vsc-status-item" title="Notifications">
          <Bell size={12} />
        </span>
      </div>
    </footer>
  );
}

/**
 * Authentic VS Code bottom-right Notification Toasts.
 */
export function VSCodeNotifications({ notifications = [], onDismiss }) {
  if (!notifications || notifications.length === 0) return null;

  return (
    <div className="vsc-notifications-stack" aria-live="polite">
      {notifications.map((n) => (
        <div key={n.id} className={`vsc-toast ${n.type || 'info'}`}>
          <div className="vsc-toast-icon">
            {n.type === 'success' ? (
              <CheckCircle2 size={15} />
            ) : n.type === 'error' || n.type === 'warning' ? (
              <AlertTriangle size={15} />
            ) : (
              <Info size={15} />
            )}
          </div>
          <div className="vsc-toast-body">
            <div className="vsc-toast-message">{n.message}</div>
            {n.detail && <div className="vsc-toast-detail">{n.detail}</div>}
          </div>
          <button
            type="button"
            className="vsc-toast-close"
            onClick={() => onDismiss?.(n.id)}
            title="Dismiss Notification"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Files,
  Search,
  GitBranch,
  Play,
  Blocks,
  UserCircle2,
  Settings
} from 'lucide-react';
import Sidebar from '../components/Sidebar';
import ChatArea from '../components/ChatArea';
import NewGroupModal from '../components/NewGroupModal';
import SearchModal from '../components/SearchModal';
import SettingsModal from './SettingsModal';
import {
  VSCodeTitleBar,
  VSCodeStatusBar,
  VSCodeNotifications
} from '../components/VSCodeChrome';

function formatLogTime() {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

function getTabKey(conv) {
  if (!conv) return 'group:public-chat';
  const id =
    !conv.id || conv.id === 'public-chat' || conv.id === 'group-lan-general'
      ? 'public-chat'
      : conv.id;
  const type = id === 'public-chat' ? 'group' : conv.type || 'group';
  return `${type}:${id}`;
}

export default function ChatPage({
  messenger,
  theme,
  onToggleTheme
}) {
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState(null);

  // VS Code Workbench State
  const [activeActivityView, setActiveActivityView] = useState('explorer');
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [panelVisible, setPanelVisible] = useState(true);
  const [activePanelTab, setActivePanelTab] = useState('terminal');

  const fileInputRef = useRef(null);

  const [openTabs, setOpenTabs] = useState([
    { id: 'genetic-demo', type: 'demo' }
  ]);
  const [activeEditorTab, setActiveEditorTab] = useState('genetic-demo'); // 'genetic-demo' | 'q2-chat'
  const [q2Created, setQ2Created] = useState(false);

  const hasQ2File = q2Created || (messenger.activeMessages?.length || 0) > 0;

  const [notifications, setNotifications] = useState([]);
  const [outputLogs, setOutputLogs] = useState(() => [
    {
      id: 'init-1',
      time: formatLogTime(),
      level: 'info',
      text: `Pylance language server started (${messenger.serverUrl})`
    },
    {
      id: 'init-2',
      time: formatLogTime(),
      level: 'info',
      text: 'Workspace ready (anonymous session). Press Ctrl+D to export all workspace files.'
    }
  ]);

  const appendLog = useCallback((text, level = 'info') => {
    setOutputLogs((prev) => [
      ...prev.slice(-99),
      {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        time: formatLogTime(),
        level,
        text
      }
    ]);
  }, []);

  const pushNotification = useCallback((message, { type = 'info', detail = '', duration = 4200 } = {}) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setNotifications((prev) => [...prev.slice(-3), { id, message, detail, type }]);
    if (duration > 0) {
      setTimeout(() => {
        setNotifications((prev) => prev.filter((n) => n.id !== id));
      }, duration);
    }
  }, []);

  const dismissNotification = useCallback((id) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const openGeneticTab = useCallback(() => {
    setOpenTabs((prev) =>
      prev.some((t) => t.id === 'genetic-demo')
        ? prev
        : [{ id: 'genetic-demo', type: 'demo' }, ...prev]
    );
    setActiveEditorTab('genetic-demo');
  }, []);

  const openQ2ChatTab = useCallback(() => {
    setQ2Created(true);
    setOpenTabs((prev) =>
      prev.some((t) => t.id === 'q2-chat')
        ? prev
        : [...prev, { id: 'q2-chat', type: 'chat' }]
    );
    setActiveEditorTab('q2-chat');
  }, []);

  // Keep openTabs synced when switching to custom group/DM conversations
  useEffect(() => {
    const active = messenger.activeConversation;
    if (!active) return;
    const isPublic =
      !active.id || active.id === 'public-chat' || active.id === 'group-lan-general';
    if (isPublic) return;
    setQ2Created(true);
    setOpenTabs((prev) =>
      prev.some((t) => t.id === 'q2-chat')
        ? prev
        : [...prev, { id: 'q2-chat', type: 'chat' }]
    );
    setActiveEditorTab('q2-chat');
  }, [messenger.activeConversation]);

  useEffect(() => {
    if (messenger.connectionStatus === 'connected') {
      appendLog(`Connected to remote host ${messenger.serverUrl}`, 'info');
    } else if (messenger.connectionStatus === 'reconnecting') {
      appendLog('Reconnecting to remote host...', 'warn');
    } else if (messenger.connectionStatus === 'disconnected') {
      appendLog('Offline queue active.', 'warn');
    }
  }, [messenger.connectionStatus, messenger.serverUrl, appendLog]);

  const handleDownloadAllFiles = useCallback(async () => {
    appendLog('Ctrl+D: bundling all workspace files into ZIP...', 'info');
    const result = await messenger.downloadAllFiles();
    if (result?.ok) {
      const msg = `Downloaded all ${result.count} file${result.count === 1 ? '' : 's'}`;
      appendLog(`${msg} -> ${result.filename}`, 'info');
      pushNotification(msg, {
        type: 'success',
        detail: result.filename
      });
    } else if (result?.busy) {
      pushNotification('Packaging files...', { type: 'info' });
    } else if (result?.empty) {
      appendLog('No files found in src/uploads to download.', 'warn');
      pushNotification('No files in src/uploads yet', {
        type: 'warning',
        detail: 'Drag & drop files or click + in TERMINAL to upload.'
      });
    } else {
      const errMsg = result?.message || 'Unable to download workspace files.';
      appendLog(`Download failed: ${errMsg}`, 'error');
      pushNotification('Download Failed', { type: 'error', detail: errMsg });
    }
  }, [messenger, appendLog, pushNotification]);

  // Global VS Code Keyboard Shortcuts (capture phase so Ctrl+D overrides browser bookmark)
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;

      const key = String(e.key || '').toLowerCase();

      if (key === 'd' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        handleDownloadAllFiles();
        return;
      }

      if (key === 'p' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        setShowSearchModal(true);
        return;
      }

      if (key === 'b' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        setSidebarVisible((v) => !v);
        return;
      }

      if (key === 'j' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        setPanelVisible((v) => !v);
        return;
      }

      if (key === ',' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        setShowSettingsModal(true);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown, { capture: true });
    };
  }, [handleDownloadAllFiles]);

  const handleSelectConversation = useCallback(
    async (conv) => {
      await messenger.selectConversation(conv);
      openQ2ChatTab();
    },
    [messenger, openQ2ChatTab]
  );

  const handleCloseTab = useCallback(
    (tabToClose) => {
      setOpenTabs((prev) => {
        if (prev.length <= 1) return prev;
        const next = prev.filter((t) => t.id !== tabToClose.id);
        if (activeEditorTab === tabToClose.id && next.length > 0) {
          setActiveEditorTab(next[next.length - 1].id);
        }
        return next;
      });
    },
    [activeEditorTab]
  );

  const handleJumpToSearchResult = async ({ targetId, type, messageId }) => {
    await messenger.selectConversation({ id: targetId, type });
    openQ2ChatTab();
    setHighlightedMessageId(messageId);
    setTimeout(() => {
      setHighlightedMessageId(null);
    }, 3500);
  };

  const handleActivityClick = (viewId) => {
    if (activeActivityView === viewId && sidebarVisible) {
      setSidebarVisible(false);
    } else {
      setActiveActivityView(viewId);
      setSidebarVisible(true);
    }
  };

  const triggerUploadPicker = () => {
    fileInputRef.current?.click();
  };

  const activeFileLabel = activeEditorTab === 'genetic-demo' ? 'genetic.py' : 'q2.py';

  return (
    <div className="vsc-workbench">
      {/* Top VS Code Title Bar */}
      <VSCodeTitleBar
        workspaceTitle="AI"
        activeFileLabel={activeFileLabel}
        onOpenSearch={() => setShowSearchModal(true)}
        onOpenSettings={() => setShowSettingsModal(true)}
        onOpenNewGroup={() => setShowNewGroupModal(true)}
        onCreatePublicChat={messenger.createPublicChat}
        onUploadClick={triggerUploadPicker}
        onDownloadAllFiles={handleDownloadAllFiles}
        isDownloadingAll={messenger.isDownloadingAll}
        sharedFilesCount={messenger.sharedFiles?.length || 0}
        onToggleSidebar={() => setSidebarVisible((v) => !v)}
        onTogglePanel={() => setPanelVisible((v) => !v)}
        sidebarVisible={sidebarVisible}
        panelVisible={panelVisible}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onLogout={messenger.logout}
        isLoggedIn
      />

      {/* Main Workbench Body */}
      <div className="vsc-workbench-body">
        {mobileSidebarOpen && (
          <div
            className="mobile-sidebar-backdrop"
            onClick={() => setMobileSidebarOpen(false)}
          />
        )}

        {/* Authentic 5-Icon VS Code Activity Bar */}
        <nav className="vsc-activitybar" aria-label="Activity Bar">
          <div className="vsc-activity-top">
            <button
              type="button"
              className={`vsc-activity-btn ${
                sidebarVisible && activeActivityView === 'explorer' ? 'active' : ''
              }`}
              onClick={() => handleActivityClick('explorer')}
              title="Explorer (Ctrl+B)"
            >
              <Files size={22} strokeWidth={1.5} />
            </button>

            <button
              type="button"
              className={`vsc-activity-btn ${
                sidebarVisible && activeActivityView === 'search' ? 'active' : ''
              }`}
              onClick={() => handleActivityClick('search')}
              title="Search (Ctrl+P)"
            >
              <Search size={22} strokeWidth={1.5} />
            </button>

            <button
              type="button"
              className={`vsc-activity-btn ${
                sidebarVisible && activeActivityView === 'peers' ? 'active' : ''
              }`}
              onClick={() => handleActivityClick('peers')}
              title="Source Control (Active Nodes)"
            >
              <GitBranch size={22} strokeWidth={1.5} />
              {messenger.onlineCount > 1 && (
                <span className="vsc-activity-badge">{messenger.onlineCount}</span>
              )}
            </button>

            <button
              type="button"
              className="vsc-activity-btn"
              onClick={triggerUploadPicker}
              title="Run and Debug / Upload Files to src/uploads"
            >
              <Play size={22} strokeWidth={1.5} />
            </button>

            <button
              type="button"
              className={`vsc-activity-btn ${
                sidebarVisible && activeActivityView === 'files' ? 'active' : ''
              }`}
              onClick={() => handleActivityClick('files')}
              title="Extensions / Shared Files (Ctrl+D downloads all)"
            >
              <Blocks size={22} strokeWidth={1.5} />
              {(messenger.sharedFiles?.length || 0) > 0 && (
                <span className="vsc-activity-badge">{messenger.sharedFiles.length}</span>
              )}
            </button>
          </div>

          <div className="vsc-activity-bottom">
            <button
              type="button"
              className="vsc-activity-btn"
              onClick={() => setShowSettingsModal(true)}
              title="Accounts (Anonymous)"
            >
              <UserCircle2 size={22} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              className="vsc-activity-btn"
              onClick={() => setShowSettingsModal(true)}
              title="Manage (Ctrl+,)"
            >
              <Settings size={22} strokeWidth={1.5} />
            </button>
          </div>
        </nav>

        {/* Primary Side Bar */}
        {(sidebarVisible || mobileSidebarOpen) && (
          <Sidebar
            activeView={activeActivityView}
            activeEditorTab={activeEditorTab}
            hasQ2File={hasQ2File}
            onOpenGenetic={openGeneticTab}
            onOpenQ2={openQ2ChatTab}
            currentUser={messenger.user}
            users={messenger.users}
            onlineCount={messenger.onlineCount}
            groups={messenger.groups}
            summaries={messenger.summaries}
            publicChatDeleted={messenger.publicChatDeleted}
            activeConversation={messenger.activeConversation}
            onSelectConversation={handleSelectConversation}
            onOpenNewGroup={() => setShowNewGroupModal(true)}
            onCreatePublicChat={messenger.createPublicChat}
            onDeleteChat={async (id, type) => {
              await messenger.deleteChat(id, type);
              setQ2Created(false);
              setOpenTabs([{ id: 'genetic-demo', type: 'demo' }]);
              setActiveEditorTab('genetic-demo');
            }}
            onOpenSearch={() => setShowSearchModal(true)}
            onOpenSettings={() => setShowSettingsModal(true)}
            onUploadClick={triggerUploadPicker}
            onSearchMessages={messenger.searchMessages}
            onSelectSearchResult={handleJumpToSearchResult}
            sharedFiles={messenger.sharedFiles}
            serverUrl={messenger.serverUrl}
            isDownloadingAll={messenger.isDownloadingAll}
            onDownloadAllFiles={handleDownloadAllFiles}
            onRefreshSharedFiles={messenger.refreshSharedFiles}
            connectionStatus={messenger.connectionStatus}
            outboxCount={messenger.outboxCount}
            mobileSidebarOpen={mobileSidebarOpen}
            onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
          />
        )}

        {/* Code Editor + PowerShell Terminal */}
        <ChatArea
          currentUser={messenger.user}
          activeConversation={messenger.activeConversation}
          openTabs={openTabs}
          activeEditorTab={activeEditorTab}
          onSelectEditorTab={(tabId) => {
            if (tabId === 'genetic-demo') openGeneticTab();
            else openQ2ChatTab();
          }}
          onCloseTab={handleCloseTab}
          users={messenger.users}
          onlineCount={messenger.onlineCount}
          groups={messenger.groups}
          summaries={messenger.summaries}
          publicChatDeleted={messenger.publicChatDeleted}
          messages={messenger.activeMessages}
          typers={messenger.activeTypers}
          sharedFiles={messenger.sharedFiles}
          isDownloadingAll={messenger.isDownloadingAll}
          onDownloadAllFiles={handleDownloadAllFiles}
          connectionStatus={messenger.connectionStatus}
          discoveryStatus={messenger.discoveryStatus}
          onRetryAutoDiscovery={() =>
            messenger.attemptAutoDiscoveryAndFailover({ enableSubnetSweep: true })
          }
          outboxCount={messenger.outboxCount}
          manualOfflineSimulated={messenger.manualOfflineSimulated}
          onToggleSimulatedOffline={messenger.toggleSimulatedOffline}
          serverUrl={messenger.serverUrl}
          onSendMessage={async (payload) => {
            openQ2ChatTab();
            return messenger.sendMessage(payload);
          }}
          onUploadFile={async (file, caption) => {
            openQ2ChatTab();
            const res = await messenger.uploadAndSendFile(file, caption);
            appendLog(`Uploaded ${file.name} (${file.size} B) -> q2.py`, 'info');
            return res;
          }}
          onNotifyTyping={messenger.notifyTyping}
          onCreatePublicChat={messenger.createPublicChat}
          onDeleteChat={async (id, type) => {
            await messenger.deleteChat(id, type);
            setQ2Created(false);
            setOpenTabs([{ id: 'genetic-demo', type: 'demo' }]);
            setActiveEditorTab('genetic-demo');
          }}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          highlightedMessageId={highlightedMessageId}
          panelVisible={panelVisible}
          onTogglePanel={() => setPanelVisible((v) => !v)}
          activePanelTab={activePanelTab}
          onChangePanelTab={setActivePanelTab}
          outputLogs={outputLogs}
          onNotify={pushNotification}
          externalFileInputRef={fileInputRef}
        />
      </div>

      {/* Bottom Status Bar */}
      <VSCodeStatusBar
        connectionStatus={messenger.connectionStatus}
        serverUrl={messenger.serverUrl}
        onlineCount={messenger.onlineCount}
        outboxCount={messenger.outboxCount}
        lineCount={
          activeEditorTab === 'genetic-demo'
            ? 122
            : Math.max(1, messenger.activeMessages?.length || 1)
        }
        sharedFilesCount={messenger.sharedFiles?.length || 0}
        isDownloadingAll={messenger.isDownloadingAll}
        onDownloadAllFiles={handleDownloadAllFiles}
        onOpenSettings={() => setShowSettingsModal(true)}
        theme={theme}
        onToggleTheme={onToggleTheme}
        isLoggedIn
      />

      {/* VS Code Bottom-Right Notifications */}
      <VSCodeNotifications
        notifications={notifications}
        onDismiss={dismissNotification}
      />

      {showNewGroupModal && (
        <NewGroupModal
          currentUser={messenger.user}
          users={messenger.users}
          onClose={() => setShowNewGroupModal(false)}
          onCreateGroup={messenger.createGroup}
        />
      )}

      {showSearchModal && (
        <SearchModal
          currentUser={messenger.user}
          users={messenger.users}
          groups={messenger.groups}
          onSearch={messenger.searchMessages}
          onSelectResult={handleJumpToSearchResult}
          onClose={() => setShowSearchModal(false)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          currentUser={messenger.user}
          serverUrl={messenger.serverUrl}
          serverInfo={messenger.serverInfo}
          connectionStatus={messenger.connectionStatus}
          manualOfflineSimulated={messenger.manualOfflineSimulated}
          onToggleSimulatedOffline={messenger.toggleSimulatedOffline}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onUpdateUsername={messenger.updateUsername}
          onClearHistory={messenger.clearHistory}
          onLogout={messenger.logout}
          onClose={() => setShowSettingsModal(false)}
        />
      )}
    </div>
  );
}

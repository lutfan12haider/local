import React, { useState } from 'react';
import Sidebar from '../components/Sidebar';
import ChatArea from '../components/ChatArea';
import NewGroupModal from '../components/NewGroupModal';
import SearchModal from '../components/SearchModal';
import SettingsModal from './SettingsModal';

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

  const handleJumpToSearchResult = async ({ targetId, type, messageId }) => {
    await messenger.selectConversation({ id: targetId, type });
    setHighlightedMessageId(messageId);
    setTimeout(() => {
      setHighlightedMessageId(null);
    }, 3500);
  };

  return (
    <div className="chat-layout">
      {mobileSidebarOpen && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      <Sidebar
        currentUser={messenger.user}
        users={messenger.users}
        onlineCount={messenger.onlineCount}
        groups={messenger.groups}
        summaries={messenger.summaries}
        publicChatDeleted={messenger.publicChatDeleted}
        activeConversation={messenger.activeConversation}
        onSelectConversation={messenger.selectConversation}
        onOpenNewGroup={() => setShowNewGroupModal(true)}
        onCreatePublicChat={messenger.createPublicChat}
        onDeleteChat={messenger.deleteChat}
        onDeleteCurrentUser={messenger.deleteCurrentUser}
        onOpenSearch={() => setShowSearchModal(true)}
        onOpenSettings={() => setShowSettingsModal(true)}
        connectionStatus={messenger.connectionStatus}
        outboxCount={messenger.outboxCount}
        theme={theme}
        onToggleTheme={onToggleTheme}
        mobileSidebarOpen={mobileSidebarOpen}
        onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
      />

      <ChatArea
        currentUser={messenger.user}
        activeConversation={messenger.activeConversation}
        users={messenger.users}
        onlineCount={messenger.onlineCount}
        groups={messenger.groups}
        publicChatDeleted={messenger.publicChatDeleted}
        messages={messenger.activeMessages}
        typers={messenger.activeTypers}
        connectionStatus={messenger.connectionStatus}
        discoveryStatus={messenger.discoveryStatus}
        onRetryAutoDiscovery={() =>
          messenger.attemptAutoDiscoveryAndFailover({ enableSubnetSweep: true })
        }
        outboxCount={messenger.outboxCount}
        manualOfflineSimulated={messenger.manualOfflineSimulated}
        onToggleSimulatedOffline={messenger.toggleSimulatedOffline}
        serverUrl={messenger.serverUrl}
        onSendMessage={messenger.sendMessage}
        onUploadFile={messenger.uploadAndSendFile}
        onNotifyTyping={messenger.notifyTyping}
        onCreatePublicChat={messenger.createPublicChat}
        onDeleteChat={messenger.deleteChat}
        onOpenSearch={() => setShowSearchModal(true)}
        onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        highlightedMessageId={highlightedMessageId}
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

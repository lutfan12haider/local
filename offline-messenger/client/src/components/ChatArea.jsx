import React, { useState, useRef, useEffect } from 'react';
import {
  Paperclip,
  Download,
  Check,
  CheckCheck,
  Clock,
  Search,
  Menu,
  WifiOff,
  RefreshCw,
  X,
  Copy,
  Trash2,
  Plus,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Upload,
  Columns2,
  Terminal as TerminalIcon
} from 'lucide-react';
import { resolveAssetUrl } from '../services/api';
import { SetiFileIcon } from './Sidebar';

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

function toTabFilename(name, ext) {
  const clean = String(name || 'module')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]/g, '');
  return `${clean || 'module'}.${ext}`;
}

const GENETIC_PY_CODE = `import random

N = 7

# 1. Fitness Function
def fitness(chromosome):
    score = 0

    for i in range(N):
        for j in range(i + 1, N):

            if abs(i - j) != abs(chromosome[i] - chromosome[j]):
                score += 1

    return score


# 2. Create Initial Population
def create_population(size):
    population = []

    for i in range(size):
        chromosome = list(range(N))
        random.shuffle(chromosome)
        population.append(chromosome)

    return population


# 3. Tournament Selection
def selection(population):
    a = random.choice(population)
    b = random.choice(population)
    c = random.choice(population)

    best = max([a, b, c], key=fitness)

    return best[:]


# 4. Order Crossover (OX)
def crossover(parent1, parent2):
    start, end = sorted(random.sample(range(N), 2))

    child = [None] * N

    child[start:end + 1] = parent1[start:end + 1]

    remaining = [gene for gene in parent2 if gene not in child]

    index = (end + 1) % N

    for gene in remaining:
        while child[index] is not None:
            index = (index + 1) % N

        child[index] = gene

    return child


# 5. Swap Mutation
def mutation(chromosome):
    if random.random() < 0.2:
        i, j = random.sample(range(N), 2)

        chromosome[i], chromosome[j] = chromosome[j], chromosome[i]

    return chromosome


# 6. Genetic Algorithm
def genetic_algorithm():

    population_size = 100
    generations = 1000

    population = create_population(population_size)

    for generation in range(generations):

        population.sort(key=fitness, reverse=True)

        best = population[0]

        if fitness(best) == 21:
            break

        new_population = []

        # Elitism: Keep the best chromosome
        new_population.append(best[:])

        while len(new_population) < population_size:

            parent1 = selection(population)
            parent2 = selection(population)

            child = crossover(parent1, parent2)

            child = mutation(child)

            new_population.append(child)

        population = new_population

    # Find final best solution
    best = max(population, key=fitness)

    print("Camera Placement:", best)
    print("Fitness:", fitness(best))
    print("Generation:", generation + 1)

    if fitness(best) == 21:
        print("All constraints satisfied!")
    else:
        print("Maximum fitness not reached.")


# Run Genetic Algorithm
genetic_algorithm()`;

const GENETIC_PY_LINES = GENETIC_PY_CODE.split('\n');

const PY_CONTROL = new Set(['import', 'from', 'for', 'in', 'if', 'else', 'elif', 'return', 'while', 'break', 'continue']);
const PY_KEYWORDS = new Set(['def', 'class', 'None', 'True', 'False', 'and', 'or', 'not', 'is']);
const PY_BUILTINS = new Set(['range', 'abs', 'list', 'max', 'min', 'sorted', 'len', 'print', 'sum']);
const PY_TOKEN_REGEX = /(#.*$|"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

function renderPythonSyntax(line) {
  if (!line) return '\u00A0';
  const parts = [];
  let lastIdx = 0;
  let match;
  PY_TOKEN_REGEX.lastIndex = 0;

  while ((match = PY_TOKEN_REGEX.exec(line)) !== null) {
    if (match.index > lastIdx) {
      parts.push(line.slice(lastIdx, match.index));
    }
    const token = match[0];
    let cls = null;
    if (token.startsWith('#')) {
      cls = 'syn-comment';
    } else if (token.startsWith('"') || token.startsWith("'")) {
      cls = 'syn-str';
    } else if (/^\d/.test(token)) {
      cls = 'syn-num';
    } else if (PY_CONTROL.has(token)) {
      cls = 'syn-ctrl';
    } else if (PY_KEYWORDS.has(token)) {
      cls = 'syn-kw';
    } else if (PY_BUILTINS.has(token)) {
      cls = 'syn-fn';
    } else {
      const nextChar = line[match.index + token.length];
      if (nextChar === '(') {
        cls = 'syn-fn';
      } else if (token === 'random') {
        cls = 'syn-type';
      }
    }

    parts.push(
      cls ? (
        <span key={match.index} className={cls}>
          {token}
        </span>
      ) : (
        token
      )
    );
    lastIdx = match.index + token.length;
  }

  if (lastIdx < line.length) {
    parts.push(line.slice(lastIdx));
  }
  return parts;
}

function DeliveryStatusIcon({ status }) {
  if (status === 'queued' || status === 'sending') {
    return (
      <span className="vsc-status-tick queued" title="Queued locally">
        <Clock size={11} />
      </span>
    );
  }
  if (status === 'read') {
    return (
      <span className="vsc-status-tick read" title="Synced & read">
        <CheckCheck size={13} />
      </span>
    );
  }
  if (status === 'delivered') {
    return (
      <span className="vsc-status-tick delivered" title="Delivered">
        <CheckCheck size={13} />
      </span>
    );
  }
  return (
    <span className="vsc-status-tick sent" title="Saved">
      <Check size={12} />
    </span>
  );
}

export default function ChatArea({
  currentUser,
  activeConversation,
  openTabs = [],
  activeEditorTab = 'genetic-demo',
  onSelectEditorTab,
  onCloseTab,
  users,
  onlineCount,
  groups,
  summaries,
  publicChatDeleted,
  messages,
  typers,
  sharedFiles = [],
  isDownloadingAll = false,
  onDownloadAllFiles,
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
  onOpenMobileSidebar,
  highlightedMessageId,
  panelVisible = true,
  onTogglePanel,
  activePanelTab = 'terminal',
  onChangePanelTab,
  outputLogs = [],
  onNotify,
  externalFileInputRef
}) {
  const [inputText, setInputText] = useState('');
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState(null);
  const [inChatFilter, setInChatFilter] = useState('');
  const [showInChatFilter, setShowInChatFilter] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState(null);
  const [copiedAllChat, setCopiedAllChat] = useState(false);
  const [isCreatingPublic, setIsCreatingPublic] = useState(false);

  const messagesEndRef = useRef(null);
  const internalFileInputRef = useRef(null);
  const fileInputRef = externalFileInputRef || internalFileInputRef;
  const terminalInputRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  const isGroup = activeConversation.type === 'group';
  const activeGroup = isGroup
    ? groups.find((g) => g.id === activeConversation.id)
    : null;
  const activePeer = !isGroup
    ? users.find((u) => u.id === activeConversation.id)
    : null;

  const isShowingGeneticDemo = activeEditorTab === 'genetic-demo';

  useEffect(() => {
    if (isShowingGeneticDemo) return;
    if (highlightedMessageId) {
      const el = document.getElementById(`msg-${highlightedMessageId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [isShowingGeneticDemo, messages.length, typers.length, activeConversation.id, highlightedMessageId]);

  useEffect(() => {
    const handleFindKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setShowInChatFilter(true);
      }
    };
    window.addEventListener('keydown', handleFindKey);
    return () => window.removeEventListener('keydown', handleFindKey);
  }, []);

  const handleCreateFreshPublic = async (e) => {
    e?.preventDefault();
    if (!onCreatePublicChat) return;
    setIsCreatingPublic(true);
    try {
      await onCreatePublicChat({ groupName: 'Public Local Chatroom' });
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
      }, 1600);
    }
  };

  const handleCopyAllChat = async () => {
    if (!messages || messages.length === 0) return;
    const transcript = messages
      .map((m) => {
        const time = formatMessageTime(m.timestamp);
        const content = m.message || m.file_metadata?.originalName || '[Attachment]';
        return `[${time}] Anonymous: ${content}`;
      })
      .join('\n');

    const ok = await copyTextToClipboard(transcript);
    if (ok) {
      setCopiedAllChat(true);
      onNotify?.('Copied file buffer to clipboard', { type: 'info', duration: 2000 });
      setTimeout(() => setCopiedAllChat(false), 1800);
    }
  };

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

    if (selectedFiles.length > 0) {
      setIsUploading(true);
      try {
        const caption = inputText.trim();
        for (let i = 0; i < selectedFiles.length; i += 1) {
          await onUploadFile(selectedFiles[i], i === 0 ? caption : '');
        }
        setSelectedFiles([]);
        setInputText('');
        onNotifyTyping(false);
      } catch (err) {
        setUploadError(err.message || 'Upload failed.');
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
    const picked = Array.from(e.target.files || []);
    if (picked.length > 0) {
      setSelectedFiles((prev) => [...prev, ...picked]);
      setUploadError('');
      if (!panelVisible) onTogglePanel?.();
      onChangePanelTab?.('terminal');
      setTimeout(() => terminalInputRef.current?.focus(), 40);
    }
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const dropped = Array.from(e.dataTransfer?.files || []);
    if (dropped.length > 0) {
      setSelectedFiles((prev) => [...prev, ...dropped]);
      setUploadError('');
      if (!panelVisible) onTogglePanel?.();
      onChangePanelTab?.('terminal');
      setTimeout(() => terminalInputRef.current?.focus(), 40);
    }
  };

  const filteredMessages = inChatFilter.trim()
    ? messages.filter((m) =>
        String(m.message || '')
          .toLowerCase()
          .includes(inChatFilter.trim().toLowerCase())
      )
    : messages;

  const isPublicGlobal =
    !activeConversation?.id ||
    activeConversation.id === 'public-chat' ||
    activeConversation.id === 'group-lan-general';

  const isPublicUnavailable =
    isPublicGlobal &&
    (publicChatDeleted ||
      !groups.some((g) => g.id === 'public-chat' || g.id === 'group-lan-general'));

  const activeFileName = isShowingGeneticDemo ? 'genetic.py' : 'q2.py';

  const hostShort = serverUrl ? serverUrl.replace(/^https?:\/\//i, '') : '127.0.0.1:3000';

  // Build chat lines for q2.py starting cleanly at line 1
  const renderedItems = [];
  let lastDateLabel = '';
  let lineNo = 1;
  for (const msg of filteredMessages) {
    const dateLabel = formatDateHeading(msg.timestamp);
    if (dateLabel && dateLabel !== lastDateLabel) {
      renderedItems.push({
        type: 'date',
        label: dateLabel,
        lineNo: lineNo++,
        key: `date-${dateLabel}-${msg.id}`
      });
      lastDateLabel = dateLabel;
    }
    renderedItems.push({
      type: 'message',
      msg,
      lineNo: lineNo++,
      key: msg.client_msg_id || msg.id
    });
  }

  const resolveTabDisplay = (tab) => {
    if (tab.id === 'genetic-demo') {
      return { label: 'genetic.py', unread: 0 };
    }
    const unread =
      summaries?.groups?.['public-chat']?.unreadCount ||
      summaries?.groups?.['group-lan-general']?.unreadCount ||
      0;
    return { label: 'q2.py', unread };
  };

  return (
    <main
      className={`vsc-editor-column ${isDraggingOver ? 'drag-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingOver(false);
      }}
      onDrop={handleDrop}
    >
      {/* Hidden multi-file input used by Explorer, Menu Bar, Tab Bar & Terminal */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      {/* 1. Authentic VS Code Editor Tabs Bar */}
      <div className="vsc-tabs-bar">
        <button
          type="button"
          className="vsc-icon-btn mobile-menu-btn"
          onClick={onOpenMobileSidebar}
          title="Explorer"
        >
          <Menu size={16} />
        </button>

        <div className="vsc-tabs-strip" role="tablist">
          {openTabs.map((tab) => {
            const isTabActive = tab.id === activeEditorTab;
            const info = resolveTabDisplay(tab);

            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isTabActive}
                className={`vsc-tab ${isTabActive ? 'active' : ''}`}
                onClick={() => onSelectEditorTab?.(tab.id)}
              >
                <SetiFileIcon filename={info.label} />
                <span className="vsc-tab-label">{info.label}</span>
                {info.unread > 0 && !isTabActive && (
                  <span className="vsc-tab-dot" title={`${info.unread} unread`} />
                )}
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    className="vsc-tab-close"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab?.(tab);
                    }}
                    title="Close (Ctrl+W)"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Monochrome VS Code Editor Action Icons */}
        <div className="vsc-editor-actions">
          <button
            type="button"
            className="vsc-icon-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading || isPublicUnavailable}
            title="Upload Files to src/uploads"
          >
            <Upload size={14} />
          </button>

          <button
            type="button"
            className={`vsc-icon-btn ${copiedAllChat ? 'active' : ''}`}
            onClick={handleCopyAllChat}
            disabled={!messages || messages.length === 0}
            title="Copy File Contents"
          >
            {copiedAllChat ? <Check size={14} /> : <Copy size={14} />}
          </button>

          <button
            type="button"
            className={`vsc-icon-btn ${showInChatFilter ? 'active' : ''}`}
            onClick={() => setShowInChatFilter((v) => !v)}
            title="Find (Ctrl+F)"
          >
            <Search size={14} />
          </button>

          <button
            type="button"
            className="vsc-icon-btn"
            onClick={onDownloadAllFiles}
            disabled={isDownloadingAll}
            title="Download All Files (Ctrl+D)"
          >
            <Columns2 size={14} />
          </button>

          {isPublicUnavailable ? (
            <button
              type="button"
              className="vsc-icon-btn"
              onClick={handleCreateFreshPublic}
              disabled={isCreatingPublic}
              title="Restore genetic.py"
            >
              <Plus size={14} />
            </button>
          ) : (
            <button
              type="button"
              className="vsc-icon-btn danger"
              onClick={() =>
                onDeleteChat?.(
                  isPublicGlobal ? 'public-chat' : activeConversation?.id,
                  isPublicGlobal || isGroup ? 'group' : 'direct'
                )
              }
              title={`Delete ${activeFileName}`}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>

      {/* 2. Authentic VS Code Breadcrumbs */}
      <div className="vsc-breadcrumbs">
        <span className="vsc-crumb">AI</span>
        <ChevronRight size={12} className="vsc-crumb-sep" />
        <SetiFileIcon filename={activeFileName} />
        <span className="vsc-crumb current">{activeFileName}</span>
        {isShowingGeneticDemo && (
          <>
            <ChevronRight size={12} className="vsc-crumb-sep" />
            <span className="vsc-crumb symbol">genetic_algorithm</span>
          </>
        )}
      </div>

      {/* Disconnected Banner (only if offline) */}
      {connectionStatus !== 'connected' && (
        <div className="vsc-inline-banner warning">
          <div className="vsc-inline-banner-left">
            {discoveryStatus?.state === 'scanning' ? (
              <RefreshCw size={13} className="spin" />
            ) : (
              <WifiOff size={13} />
            )}
            <span>
              {manualOfflineSimulated
                ? 'Remote host disconnected (simulated)'
                : discoveryStatus?.title || 'Reconnecting to remote host...'}
              {outboxCount > 0 ? ` · ${outboxCount} pending` : ''}
            </span>
          </div>
          {manualOfflineSimulated ? (
            <button
              type="button"
              className="vsc-btn secondary tiny"
              onClick={onToggleSimulatedOffline}
            >
              Reconnect
            </button>
          ) : (
            onRetryAutoDiscovery && (
              <button
                type="button"
                className="vsc-btn secondary tiny"
                onClick={onRetryAutoDiscovery}
                disabled={discoveryStatus?.state === 'scanning'}
              >
                Retry
              </button>
            )
          )}
        </div>
      )}

      {/* 3. Authentic Code Editor Viewport + Minimap */}
      <div className="vsc-editor-stage">
        {/* Floating VS Code Find Widget */}
        {showInChatFilter && (
          <div className="vsc-find-widget">
            <Search size={13} className="vsc-find-icon" />
            <input
              type="text"
              className="vsc-input compact"
              placeholder="Find"
              value={inChatFilter}
              onChange={(e) => setInChatFilter(e.target.value)}
              autoFocus
            />
            <span className="vsc-find-count">
              {inChatFilter ? `${filteredMessages.length} results` : 'No results'}
            </span>
            <button
              type="button"
              className="vsc-icon-btn tiny"
              onClick={() => {
                setInChatFilter('');
                setShowInChatFilter(false);
              }}
              title="Close (Escape)"
            >
              <X size={13} />
            </button>
          </div>
        )}

        <div
          className="vsc-editor-scroll"
          onClick={() => {
            if (!window.getSelection()?.toString()) {
              terminalInputRef.current?.focus();
            }
          }}
        >
          {isShowingGeneticDemo ? (
            <div className="vsc-code-lines">
              {/* Exact User Python Genetic Algorithm Code (genetic.py) */}
              {GENETIC_PY_LINES.map((codeLine, idx) => (
                <div key={`py-${idx}`} className="vsc-code-line">
                  <div className="vsc-gutter">{idx + 1}</div>
                  <div className="vsc-line-code">{renderPythonSyntax(codeLine)}</div>
                </div>
              ))}
            </div>
          ) : isPublicUnavailable ? (
            <div className="vsc-code-lines">
              <div className="vsc-code-line">
                <div className="vsc-gutter">1</div>
                <div className="vsc-line-code syn-comment">
                  {'# q2.py was removed from AI.'}
                </div>
              </div>
              <div className="vsc-code-line">
                <div className="vsc-gutter">2</div>
                <div className="vsc-line-code" style={{ paddingTop: 8 }}>
                  <button
                    type="button"
                    className="vsc-btn primary small"
                    onClick={handleCreateFreshPublic}
                    disabled={isCreatingPublic}
                  >
                    <Plus size={13} />
                    <span>{isCreatingPublic ? 'Restoring...' : 'Restore q2.py'}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="vsc-code-lines">
              {/* Live Anonymous Messages & Uploads inside q2.py */}
              {renderedItems.length === 0 ? (
                <div className="vsc-code-line">
                  <div className="vsc-gutter">1</div>
                  <div className="vsc-line-code syn-comment">
                    {'# q2.py — type in PS C:\\AI> below to send messages or drop files (Ctrl+D downloads all)'}
                  </div>
                </div>
              ) : (
                renderedItems.map((item) => {
                if (item.type === 'date') {
                  return (
                    <div key={item.key} className="vsc-code-line">
                      <div className="vsc-gutter">{item.lineNo}</div>
                      <div className="vsc-line-code syn-comment">
                        {`# ─── ${item.label} ───────────────────────────────`}
                      </div>
                    </div>
                  );
                }

                const { msg } = item;
                const isOwn = msg.sender_id === currentUser?.id;
                const isHighlighted = highlightedMessageId && msg.id === highlightedMessageId;
                const fileUrl = msg.file_metadata?.url
                  ? resolveAssetUrl(msg.file_metadata.url, serverUrl)
                  : null;
                const displayName = 'Anonymous';

                return (
                  <div
                    key={item.key}
                    id={`msg-${msg.id}`}
                    className={`vsc-code-line msg-code-row ${isOwn ? 'own' : 'peer'} ${
                      isHighlighted ? 'highlighted' : ''
                    }`}
                  >
                    <div className="vsc-gutter">{item.lineNo}</div>

                    <div className="vsc-msg-code-block">
                      <div className="vsc-msg-meta-line">
                        <span className="syn-comment">
                          {`# ${displayName} (${formatMessageTime(msg.timestamp)})`}
                        </span>
                        {isOwn && <DeliveryStatusIcon status={msg.delivery_status} />}

                        <span className="vsc-inline-hover-tools">
                          <button
                            type="button"
                            className="vsc-codelens-link"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyMessage(msg);
                            }}
                          >
                            {copiedMessageId === (msg.id || msg.client_msg_id) ? 'copied' : 'copy'}
                          </button>
                          {fileUrl && (
                            <a
                              href={fileUrl}
                              download={msg.file_metadata?.originalName || true}
                              target="_blank"
                              rel="noreferrer"
                              className="vsc-codelens-link"
                              onClick={(e) => e.stopPropagation()}
                            >
                              download
                            </a>
                          )}
                        </span>
                      </div>

                      {/* Image Attachment */}
                      {msg.message_type === 'image' && fileUrl && (
                        <div className="vsc-code-file-line">
                          <a
                            href={fileUrl}
                            download={msg.file_metadata?.originalName || true}
                            target="_blank"
                            rel="noreferrer"
                            className="vsc-code-import-link"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className="syn-fn">open</span>(
                            <span className="syn-str">
                              &quot;./uploads/{msg.file_metadata?.originalName || 'image'}&quot;
                            </span>
                            ){' '}
                            <span className="syn-comment">
                              {`# ${formatFileSize(msg.file_metadata?.size)}`}
                            </span>
                          </a>
                          <div className="vsc-inline-thumb-wrap">
                            <img
                              src={fileUrl}
                              alt={msg.file_metadata?.originalName || 'asset'}
                              className="vsc-attachment-image"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxUrl(fileUrl);
                              }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Document Attachment styled as Python file open */}
                      {msg.message_type === 'document' && fileUrl && (
                        <div className="vsc-code-file-line">
                          <a
                            href={fileUrl}
                            download={msg.file_metadata?.originalName || true}
                            target="_blank"
                            rel="noreferrer"
                            className="vsc-code-import-link"
                            onClick={(e) => e.stopPropagation()}
                            title="Click to download file"
                          >
                            <SetiFileIcon
                              filename={msg.file_metadata?.originalName || msg.message}
                            />
                            <span className="syn-fn">open</span>(
                            <span className="syn-str">
                              &quot;./uploads/{msg.file_metadata?.originalName || msg.message}&quot;
                            </span>
                            ){' '}
                            <span className="syn-comment">
                              {`# ${formatFileSize(msg.file_metadata?.size)}`}
                            </span>
                            <Download size={12} className="vsc-inline-dl-icon" />
                          </a>
                        </div>
                      )}

                      {/* Message Text */}
                      {msg.message &&
                        !(
                          msg.message_type !== 'text' &&
                          msg.message === msg.file_metadata?.originalName
                        ) && <div className="vsc-code-text-body">{msg.message}</div>}
                    </div>
                  </div>
                );
              })
              )}

              {typers.length > 0 && (
                <div className="vsc-code-line">
                  <div className="vsc-gutter">~</div>
                  <div className="vsc-line-code syn-comment">
                    {'# Anonymous is editing...'}
                  </div>
                </div>
              )}
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Authentic Right-Edge VS Code Minimap */}
        <div className="vsc-minimap" aria-hidden="true">
          {isShowingGeneticDemo
            ? GENETIC_PY_LINES.filter((_, i) => i % 2 === 0).map((ln, idx) => (
                <div
                  key={`mm-py-${idx}`}
                  className={`vsc-minimap-bar ${
                    ln.trim().startsWith('#')
                      ? 'comment'
                      : ln.trim().startsWith('def ') || ln.trim().startsWith('import ')
                      ? 'kw'
                      : 'peer'
                  }`}
                  style={{
                    width: ln.trim() ? `${Math.min(92, Math.max(18, ln.trim().length * 1.6))}%` : '0%'
                  }}
                />
              ))
            : renderedItems.slice(-45).map((item) => (
                <div
                  key={`mm-${item.key}`}
                  className={`vsc-minimap-bar ${
                    item.type === 'date'
                      ? 'comment'
                      : item.msg?.sender_id === currentUser?.id
                      ? 'own'
                      : 'peer'
                  }`}
                  style={{
                    width:
                      item.type === 'date'
                        ? '44%'
                        : `${Math.min(86, Math.max(24, (item.msg?.message?.length || 18) * 1.35))}%`
                  }}
                />
              ))}
        </div>
      </div>

      {/* 4. Exact VS Code Bottom Panel (PROBLEMS | OUTPUT | DEBUG CONSOLE | TERMINAL | PORTS) */}
      <section className={`vsc-bottom-panel ${panelVisible ? 'open' : 'collapsed'}`}>
        <div className="vsc-panel-header">
          <div className="vsc-panel-tabs">
            <button
              type="button"
              className={`vsc-panel-tab ${activePanelTab === 'problems' ? 'active' : ''}`}
              onClick={() => {
                onChangePanelTab?.('problems');
                if (!panelVisible) onTogglePanel?.();
              }}
            >
              <span>PROBLEMS</span>
              <span className="vsc-panel-badge">0</span>
            </button>

            <button
              type="button"
              className={`vsc-panel-tab ${activePanelTab === 'output' ? 'active' : ''}`}
              onClick={() => {
                onChangePanelTab?.('output');
                if (!panelVisible) onTogglePanel?.();
              }}
            >
              <span>OUTPUT</span>
            </button>

            <button
              type="button"
              className={`vsc-panel-tab ${activePanelTab === 'debug' ? 'active' : ''}`}
              onClick={() => {
                onChangePanelTab?.('debug');
                if (!panelVisible) onTogglePanel?.();
              }}
            >
              <span>DEBUG CONSOLE</span>
            </button>

            <button
              type="button"
              className={`vsc-panel-tab ${activePanelTab === 'terminal' ? 'active' : ''}`}
              onClick={() => {
                onChangePanelTab?.('terminal');
                if (!panelVisible) onTogglePanel?.();
              }}
            >
              <span>TERMINAL</span>
            </button>

            <button
              type="button"
              className={`vsc-panel-tab ${activePanelTab === 'ports' ? 'active' : ''}`}
              onClick={() => {
                onChangePanelTab?.('ports');
                if (!panelVisible) onTogglePanel?.();
              }}
            >
              <span>PORTS</span>
              {sharedFiles.length > 0 && (
                <span className="vsc-panel-badge">{sharedFiles.length}</span>
              )}
            </button>
          </div>

          <div className="vsc-panel-actions">
            <span className="vsc-term-shell-label hide-sm">
              <TerminalIcon size={12} />
              <span>pwsh</span>
            </span>
            <button
              type="button"
              className="vsc-icon-btn tiny"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading || isPublicUnavailable}
              title="Attach / Upload Files"
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              className="vsc-icon-btn tiny"
              onClick={onTogglePanel}
              title={panelVisible ? 'Minimize Panel (Ctrl+J)' : 'Expand Panel (Ctrl+J)'}
            >
              {panelVisible ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </button>
            <button
              type="button"
              className="vsc-icon-btn tiny"
              onClick={onTogglePanel}
              title="Close Panel"
            >
              <X size={13} />
            </button>
          </div>
        </div>

        {panelVisible && (
          <div className="vsc-panel-body">
            {activePanelTab === 'problems' ? (
              <div className="vsc-panel-empty mono">
                No problems have been detected in the workspace.
              </div>
            ) : activePanelTab === 'output' || activePanelTab === 'debug' ? (
              <div className="vsc-panel-output">
                {outputLogs.map((entry) => (
                  <div key={entry.id} className={`vsc-output-line ${entry.level}`}>
                    <span className="vsc-output-time">[{entry.time}]</span>
                    <span className="vsc-output-lvl">[{entry.level}]</span>
                    <span>{entry.text}</span>
                  </div>
                ))}
              </div>
            ) : activePanelTab === 'ports' ? (
              <div className="vsc-panel-files">
                <div className="vsc-panel-files-bar">
                  <span className="mono vsc-muted-text">
                    Host: {hostShort} · {sharedFiles.length} file(s) in src/uploads
                  </span>
                  <div className="vsc-btn-row-tight">
                    <button
                      type="button"
                      className="vsc-btn secondary tiny"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={11} />
                      <span>Upload</span>
                    </button>
                    <button
                      type="button"
                      className="vsc-btn primary tiny"
                      onClick={onDownloadAllFiles}
                      disabled={isDownloadingAll}
                    >
                      <Download size={11} />
                      <span>Download All (Ctrl+D)</span>
                    </button>
                  </div>
                </div>
                {sharedFiles.length === 0 ? (
                  <div className="vsc-panel-empty mono">
                    No files in src/uploads yet. Click + or drag files into the editor.
                  </div>
                ) : (
                  <div className="vsc-panel-files-list">
                    {sharedFiles.map((file) => {
                      const fileUrl = resolveAssetUrl(file.url, serverUrl);
                      return (
                        <div key={file.id || file.filename} className="vsc-panel-file-row">
                          <SetiFileIcon filename={file.originalName || file.filename} />
                          <span className="vsc-panel-file-name">
                            {file.originalName || file.filename}
                          </span>
                          <span className="vsc-panel-file-meta">
                            {formatFileSize(file.size)}
                          </span>
                          <a
                            href={fileUrl}
                            download={file.originalName || true}
                            target="_blank"
                            rel="noreferrer"
                            className="vsc-codelens-link"
                          >
                            download
                          </a>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* Authentic Borderless PowerShell Terminal Prompt */
              <div
                className="vsc-real-terminal"
                onClick={() => terminalInputRef.current?.focus()}
              >
                <div className="vsc-term-banner">
                  Windows PowerShell
                  <br />
                  Copyright (C) Microsoft Corporation. All rights reserved.
                </div>

                {selectedFiles.length > 0 && (
                  <div className="vsc-term-staged">
                    <span className="syn-type">staged:</span>{' '}
                    <span>
                      {selectedFiles.map((f) => `${f.name} (${formatFileSize(f.size)})`).join(', ')}
                    </span>
                    <span className="syn-comment"> — press Enter to upload</span>
                    <button
                      type="button"
                      className="vsc-icon-btn tiny"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedFiles([]);
                      }}
                      title="Clear staged files"
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}

                {uploadError && <div className="vsc-upload-error mono">{uploadError}</div>}

                <form className="vsc-term-prompt-line" onSubmit={handleSend}>
                  <span className="vsc-term-cwd">
                    {`PS C:\\AI>`}
                  </span>

                  <textarea
                    ref={terminalInputRef}
                    className="vsc-term-input"
                    rows={1}
                    placeholder={
                      isPublicUnavailable
                        ? 'Restore genetic.py above...'
                        : selectedFiles.length > 0
                        ? 'Optional caption, then press Enter to upload...'
                        : ''
                    }
                    value={inputText}
                    onChange={handleInputChange}
                    onKeyDown={handleKeyDown}
                    disabled={isUploading || isPublicUnavailable}
                    autoFocus
                  />

                  <button
                    type="button"
                    className="vsc-icon-btn tiny vsc-term-attach"
                    onClick={(e) => {
                      e.stopPropagation();
                      fileInputRef.current?.click();
                    }}
                    disabled={isUploading || isPublicUnavailable}
                    title="Upload / Attach Files"
                  >
                    <Paperclip size={13} />
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Subtle VS Code Drop Overlay */}
      {isDraggingOver && (
        <div className="vsc-drop-overlay">
          <div className="vsc-drop-box">
            <Upload size={22} />
            <strong>Drop files to stage in src/uploads</strong>
            <span>Press Enter in TERMINAL to upload · Ctrl+D downloads all</span>
          </div>
        </div>
      )}

      {/* Image Lightbox Modal */}
      {lightboxUrl && (
        <div className="vsc-modal-backdrop" onClick={() => setLightboxUrl(null)}>
          <div className="vsc-lightbox" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="vsc-lightbox-close"
              onClick={() => setLightboxUrl(null)}
            >
              <X size={16} />
            </button>
            <img src={lightboxUrl} alt="Preview" />
          </div>
        </div>
      )}
    </main>
  );
}

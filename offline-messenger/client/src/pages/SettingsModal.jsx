import React, { useState, useEffect } from 'react';
import {
  Settings,
  X,
  User,
  Server,
  Sun,
  Moon,
  Trash2,
  LogOut,
  Wifi,
  WifiOff,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  RefreshCw
} from 'lucide-react';
import {
  normalizeServerUrl,
  parseHostAndPort,
  probeServerConnection
} from '../services/networkDiscovery';

export default function SettingsModal({
  currentUser,
  serverUrl,
  serverInfo,
  connectionStatus,
  manualOfflineSimulated,
  onToggleSimulatedOffline,
  theme,
  onToggleTheme,
  onUpdateUsername,
  onClearHistory,
  onLogout,
  onClose
}) {
  const parsed = parseHostAndPort(serverUrl);
  const [username, setUsername] = useState(currentUser?.username || '');
  const [ipInput, setIpInput] = useState(parsed.ip);
  const [portInput, setPortInput] = useState(parsed.port || '3000');

  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [probeDiag, setProbeDiag] = useState(null);
  const [isTestingIp, setIsTestingIp] = useState(false);
  const [isSavingUser, setIsSavingUser] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  const handleSaveUsername = async (e) => {
    e.preventDefault();
    setStatusMessage('');
    setErrorMessage('');
    if (username.trim().length < 2) {
      setErrorMessage('Username must be at least 2 characters.');
      return;
    }

    setIsSavingUser(true);
    try {
      await onUpdateUsername(username.trim());
      setStatusMessage('Username updated across all connected LAN devices.');
    } catch (err) {
      setErrorMessage(err.message || 'Failed to update username.');
    } finally {
      setIsSavingUser(false);
    }
  };

  const handleTestServerIp = async () => {
    setIsTestingIp(true);
    setStatusMessage('');
    setErrorMessage('');
    setProbeDiag(null);

    try {
      const candidateUrl = normalizeServerUrl(ipInput, portInput);
      const result = await probeServerConnection(candidateUrl, 3800);
      setProbeDiag(result);
      if (result.reachable) {
        localStorage.setItem('lan_messenger_server_url', candidateUrl);
        setStatusMessage(
          `Verified LAN host ${candidateUrl} (${result.latencyMs} ms). Reload or sign in again to switch servers.`
        );
      }
    } finally {
      setIsTestingIp(false);
    }
  };

  const handleClearConversation = async (onlyActive) => {
    setIsClearing(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await onClearHistory(onlyActive);
      setStatusMessage(
        onlyActive
          ? 'Cleared active conversation history from SQLite and IndexedDB.'
          : 'Cleared all your message history from SQLite and IndexedDB.'
      );
    } catch (err) {
      setErrorMessage(err.message || 'Failed to clear chat history.');
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div className="vsc-modal-backdrop" onClick={onClose}>
      <div className="vsc-modal-dialog vsc-settings-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="vsc-modal-header">
          <div className="vsc-modal-title">
            <Settings size={15} />
            <span>Settings — User &amp; LAN Workspace</span>
          </div>
          <button type="button" className="vsc-icon-btn tiny" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="vsc-modal-body vsc-settings-body">
          {statusMessage && (
            <div className="vsc-alert success">
              <CheckCircle2 size={15} />
              <span>{statusMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="vsc-alert error">
              <AlertTriangle size={15} />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* 1. Server IP & Diagnostics */}
          <div className="vsc-setting-block">
            <div className="vsc-setting-heading">
              <Server size={14} />
              <span>Remote: Host IP &amp; Diagnostics</span>
            </div>
            <p className="vsc-setting-desc">
              Session Mode: <code>Anonymous</code> · Device Token: <code>{currentUser?.device_id}</code>
            </p>
            <div className="vsc-kv-table">
              <div className="vsc-kv-row">
                <span>Status</span>
                <span className={`vsc-conn-tag ${connectionStatus}`}>
                  {connectionStatus === 'connected'
                    ? 'Connected (WebSocket Active)'
                    : connectionStatus === 'reconnecting'
                    ? 'Reconnecting...'
                    : 'Disconnected (Offline Queue)'}
                </span>
              </div>
              <div className="vsc-kv-row">
                <span>Endpoint</span>
                <code>{serverUrl}</code>
              </div>
              {serverInfo?.addresses?.length > 0 && (
                <div className="vsc-kv-row">
                  <span>Host IPv4 Interfaces</span>
                  <code>
                    {serverInfo.addresses.map((ip) => `${ip}:${serverInfo.port}`).join(', ')}
                  </code>
                </div>
              )}
              <div className="vsc-kv-row">
                <span>Storage Encryption</span>
                <span className="vsc-enc-inline">
                  <ShieldCheck size={12} /> SQLite + AES-256-GCM
                </span>
              </div>
            </div>

            <div className="vsc-form-row-2" style={{ marginTop: 10 }}>
              <div className="vsc-form-field">
                <label>Probe / Switch Server IP</label>
                <input
                  type="text"
                  className="vsc-input mono"
                  value={ipInput}
                  onChange={(e) => setIpInput(e.target.value)}
                  placeholder="192.168.1.10"
                />
              </div>
              <div className="vsc-form-field port-col">
                <label>Port</label>
                <input
                  type="number"
                  className="vsc-input mono"
                  value={portInput}
                  onChange={(e) => setPortInput(e.target.value)}
                  placeholder="3000"
                />
              </div>
            </div>

            <div className="vsc-btn-row">
              <button
                type="button"
                className="vsc-btn secondary"
                onClick={handleTestServerIp}
                disabled={isTestingIp}
              >
                <RefreshCw size={13} className={isTestingIp ? 'spin' : ''} />
                <span>{isTestingIp ? 'Probing...' : 'Probe IP'}</span>
              </button>

              <button
                type="button"
                className={`vsc-btn secondary ${manualOfflineSimulated ? 'warning-active' : ''}`}
                onClick={onToggleSimulatedOffline}
              >
                {manualOfflineSimulated ? <Wifi size={13} /> : <WifiOff size={13} />}
                <span>
                  {manualOfflineSimulated ? 'Restore Connection' : 'Simulate Wi-Fi Drop'}
                </span>
              </button>
            </div>

            {probeDiag && !probeDiag.reachable && (
              <div className="vsc-alert error" style={{ marginTop: 10 }}>
                <AlertTriangle size={15} />
                <div>
                  <strong>{probeDiag.title}</strong>
                  <p>{probeDiag.message}</p>
                  {Array.isArray(probeDiag.diagnostics) && (
                    <ul className="vsc-diag-list">
                      {probeDiag.diagnostics.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 3. Color Theme */}
          <div className="vsc-setting-block">
            <div className="vsc-setting-heading">
              {theme === 'dark' ? <Moon size={14} /> : <Sun size={14} />}
              <span>Workbench: Color Theme</span>
            </div>
            <div className="vsc-setting-split">
              <span>
                Active Theme: <strong>{theme === 'dark' ? 'Default Dark+' : 'Default Light+'}</strong>
              </span>
              <button type="button" className="vsc-btn secondary" onClick={onToggleTheme}>
                {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
                <span>Switch to {theme === 'dark' ? 'Light+' : 'Dark+'}</span>
              </button>
            </div>
          </div>

          {/* 4. Storage & Session */}
          <div className="vsc-setting-block danger">
            <div className="vsc-setting-heading">
              <Trash2 size={14} />
              <span>Workspace: Storage &amp; Session</span>
            </div>
            <div className="vsc-btn-row">
              <button
                type="button"
                className="vsc-btn danger-outline"
                onClick={() => handleClearConversation(true)}
                disabled={isClearing}
              >
                <Trash2 size={13} />
                <span>Clear Current Chat</span>
              </button>

              <button
                type="button"
                className="vsc-btn danger-outline"
                onClick={() => handleClearConversation(false)}
                disabled={isClearing}
              >
                <Trash2 size={13} />
                <span>Clear All My Messages</span>
              </button>

              <button
                type="button"
                className="vsc-btn secondary"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
              >
                <LogOut size={13} />
                <span>Close Workspace / Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

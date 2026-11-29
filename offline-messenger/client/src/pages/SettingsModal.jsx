import React, { useState } from 'react';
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
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <Settings size={19} />
            <h3>Settings & LAN Configuration</h3>
          </div>
          <button type="button" className="icon-btn small" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body settings-body">
          {statusMessage && (
            <div className="alert-box success">
              <CheckCircle2 size={16} />
              <span>{statusMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="alert-box error">
              <AlertTriangle size={16} />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* 1. Username Management */}
          <div className="settings-section">
            <h4>
              <User size={15} /> Profile & Identity
            </h4>
            <form onSubmit={handleSaveUsername} className="inline-form">
              <input
                type="text"
                className="text-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                maxLength={36}
                placeholder="Display Name"
              />
              <button type="submit" className="primary-btn" disabled={isSavingUser}>
                {isSavingUser ? 'Saving...' : 'Save Name'}
              </button>
            </form>
            <div className="settings-meta-note">
              Persistent Device ID: <code>{currentUser?.device_id}</code>
            </div>
          </div>

          {/* 2. Server IP, Port & Connection Status */}
          <div className="settings-section">
            <h4>
              <Server size={15} /> LAN Server IP, Port & Diagnostics
            </h4>
            <div className="connection-status-card">
              <div className="conn-row">
                <span>Connection Status:</span>
                <span className={`conn-pill ${connectionStatus}`}>
                  {connectionStatus === 'connected'
                    ? 'Connected (WebSocket Active)'
                    : connectionStatus === 'reconnecting'
                    ? 'Reconnecting...'
                    : 'Disconnected (Offline Queue)'}
                </span>
              </div>
              <div className="conn-row">
                <span>Active Server Endpoint:</span>
                <code>{serverUrl}</code>
              </div>
              {serverInfo?.addresses?.length > 0 && (
                <div className="conn-row">
                  <span>Host LAN IPv4 Interfaces:</span>
                  <code>{serverInfo.addresses.map((ip) => `${ip}:${serverInfo.port}`).join(', ')}</code>
                </div>
              )}
              <div className="conn-row">
                <span>At-Rest Database Encryption:</span>
                <span className="enc-tag">
                  <ShieldCheck size={13} /> SQLite + AES-256-GCM
                </span>
              </div>
            </div>

            <div className="form-row-2col" style={{ marginTop: 10 }}>
              <div className="form-group">
                <label>Test / Switch Server IP</label>
                <input
                  type="text"
                  className="text-input mono-input"
                  value={ipInput}
                  onChange={(e) => setIpInput(e.target.value)}
                  placeholder="192.168.1.10"
                />
              </div>
              <div className="form-group port-group">
                <label>Port</label>
                <input
                  type="number"
                  className="text-input mono-input"
                  value={portInput}
                  onChange={(e) => setPortInput(e.target.value)}
                  placeholder="3000"
                />
              </div>
            </div>

            <div className="settings-btn-row">
              <button
                type="button"
                className="secondary-btn"
                onClick={handleTestServerIp}
                disabled={isTestingIp}
              >
                <RefreshCw size={14} className={isTestingIp ? 'spin' : ''} />
                <span>{isTestingIp ? 'Probing IP...' : 'Probe IP & Check Client Isolation'}</span>
              </button>

              <button
                type="button"
                className={`secondary-btn ${manualOfflineSimulated ? 'warning-active' : ''}`}
                onClick={onToggleSimulatedOffline}
              >
                {manualOfflineSimulated ? <Wifi size={14} /> : <WifiOff size={14} />}
                <span>
                  {manualOfflineSimulated
                    ? 'Restore Connection (End Wi-Fi Drop Test)'
                    : 'Simulate Wi-Fi Drop'}
                </span>
              </button>
            </div>

            {probeDiag && !probeDiag.reachable && (
              <div className="alert-box error diagnostic-alert" style={{ marginTop: 10 }}>
                <div className="diagnostic-header">
                  <AlertTriangle size={16} />
                  <strong>{probeDiag.title}</strong>
                </div>
                <p className="diagnostic-summary">{probeDiag.message}</p>
                {Array.isArray(probeDiag.diagnostics) && (
                  <ul className="diagnostic-list">
                    {probeDiag.diagnostics.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* 3. Theme Toggle */}
          <div className="settings-section">
            <h4>
              {theme === 'dark' ? <Moon size={15} /> : <Sun size={15} />} Appearance
            </h4>
            <div className="theme-toggle-row">
              <span>Interface Theme ({theme === 'dark' ? 'Dark Mode' : 'Light Mode'})</span>
              <button type="button" className="secondary-btn" onClick={onToggleTheme}>
                {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
                <span>Switch to {theme === 'dark' ? 'Light' : 'Dark'} Mode</span>
              </button>
            </div>
          </div>

          {/* 4. Clear Chat History & Session */}
          <div className="settings-section danger-zone">
            <h4>
              <Trash2 size={15} /> Storage & Session Actions
            </h4>
            <div className="settings-btn-row">
              <button
                type="button"
                className="danger-outline-btn"
                onClick={() => handleClearConversation(true)}
                disabled={isClearing}
              >
                <Trash2 size={14} />
                <span>Clear Current Chat History</span>
              </button>

              <button
                type="button"
                className="danger-outline-btn"
                onClick={() => handleClearConversation(false)}
                disabled={isClearing}
              >
                <Trash2 size={14} />
                <span>Clear All My Messages</span>
              </button>

              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
              >
                <LogOut size={14} />
                <span>Leave Session / Switch Server</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

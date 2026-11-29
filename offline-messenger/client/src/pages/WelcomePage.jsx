import React, { useState, useEffect } from 'react';
import {
  Wifi,
  Server,
  Radio,
  ShieldCheck,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Laptop,
  Lock,
  Sun,
  Moon
} from 'lucide-react';
import {
  discoverLocalServers,
  normalizeServerUrl,
  parseHostAndPort,
  probeServerConnection
} from '../services/networkDiscovery';

export default function WelcomePage({
  defaultServerUrl,
  onLogin,
  theme,
  onToggleTheme
}) {
  const initialHostPort = parseHostAndPort(defaultServerUrl);
  const [username, setUsername] = useState(() => {
    const saved = localStorage.getItem('lan_last_username') || '';
    if (saved.toLowerCase() === 'lutfan') {
      localStorage.removeItem('lan_last_username');
      return '';
    }
    return saved;
  });
  const [serverIp, setServerIp] = useState(initialHostPort.ip);
  const [serverPort, setServerPort] = useState(initialHostPort.port || '3000');
  const [passcode, setPasscode] = useState('');
  const [useTabIsolation, setUseTabIsolation] = useState(false);

  const [discoveredServers, setDiscoveredServers] = useState([]);
  const [isScanning, setIsScanning] = useState(false);
  const [probeResult, setProbeResult] = useState(null);
  const [isProbing, setIsProbing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [diagnosticError, setDiagnosticError] = useState(null);

  const currentTargetUrl = normalizeServerUrl(serverIp, serverPort);

  const handleScanServers = async () => {
    setIsScanning(true);
    try {
      const list = await discoverLocalServers(currentTargetUrl);
      setDiscoveredServers(list);
      if (list.length > 0) {
        const preferred = list[0];
        setServerIp(preferred.ip);
        setServerPort(String(preferred.port));
      }
    } finally {
      setIsScanning(false);
    }
  };

  const handleTestConnection = async (urlToTest = currentTargetUrl) => {
    setIsProbing(true);
    setErrorMsg('');
    setDiagnosticError(null);
    try {
      const result = await probeServerConnection(urlToTest, 3800);
      setProbeResult(result);
      if (!result.reachable) {
        setDiagnosticError(result);
      }
      return result;
    } finally {
      setIsProbing(false);
    }
  };

  useEffect(() => {
    handleScanServers();
    handleTestConnection(currentTargetUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectDiscovered = (srv) => {
    setServerIp(srv.ip);
    setServerPort(String(srv.port));
    const url = `http://${srv.ip}:${srv.port}`;
    handleTestConnection(url);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setDiagnosticError(null);

    if (username.trim().length < 2) {
      setErrorMsg('Please enter a username (at least 2 characters).');
      return;
    }

    setIsSubmitting(true);
    try {
      localStorage.setItem('lan_last_username', username.trim());
      await onLogin({
        username: username.trim(),
        targetServerUrl: currentTargetUrl,
        passcode,
        useTabIsolation
      });
    } catch (err) {
      setErrorMsg(err.message || 'Failed to join LAN session.');
      if (err.diagnostic) {
        setDiagnosticError(err.diagnostic);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="welcome-page">
      <header className="welcome-topbar">
        <div className="brand-badge">
          <div className="brand-logo-icon">
            <Wifi size={20} />
          </div>
          <div>
            <span className="brand-title">PulseLAN</span>
            <span className="brand-tag">Offline-First Local Network Messenger</span>
          </div>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </header>

      <main className="welcome-container">
        <div className="welcome-grid">
          {/* Left Column: Session Login Form */}
          <section className="welcome-card primary-card">
            <div className="card-header">
              <h1>Join or Host Local Chat</h1>
              <p>
                Communicate across laptops, desktops, and mobile phones on the same Wi-Fi router — zero internet required.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="welcome-form">
              <div className="form-group">
                <label htmlFor="username-input">Your Display Name</label>
                <input
                  id="username-input"
                  type="text"
                  className="text-input"
                  placeholder="e.g., Alex (Laptop) or Sarah (Pixel)"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  maxLength={36}
                  autoFocus
                  required
                />
              </div>

              <div className="form-row-2col">
                <div className="form-group">
                  <label htmlFor="server-ip-input">Host LAN IP Address</label>
                  <input
                    id="server-ip-input"
                    type="text"
                    className="text-input mono-input"
                    placeholder="192.168.1.10"
                    value={serverIp}
                    onChange={(e) => {
                      setServerIp(e.target.value);
                      setProbeResult(null);
                    }}
                    required
                  />
                </div>
                <div className="form-group port-group">
                  <label htmlFor="server-port-input">Port</label>
                  <input
                    id="server-port-input"
                    type="number"
                    className="text-input mono-input"
                    placeholder="3000"
                    value={serverPort}
                    onChange={(e) => {
                      setServerPort(e.target.value);
                      setProbeResult(null);
                    }}
                    required
                  />
                </div>
              </div>

              {probeResult?.health?.requiresPasscode && (
                <div className="form-group">
                  <label htmlFor="passcode-input">LAN Session Passcode</label>
                  <input
                    id="passcode-input"
                    type="password"
                    className="text-input"
                    placeholder="Enter room passcode"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                  />
                </div>
              )}

              <div className="checkbox-row">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={useTabIsolation}
                    onChange={(e) => setUseTabIsolation(e.target.checked)}
                  />
                  <span>
                    <Laptop size={14} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 5 }} />
                    Isolate this browser tab as a separate virtual device (for multi-tab testing on one PC)
                  </span>
                </label>
              </div>

              <div className="connection-verify-row">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => handleTestConnection(currentTargetUrl)}
                  disabled={isProbing}
                >
                  <RefreshCw size={15} className={isProbing ? 'spin' : ''} />
                  {isProbing ? 'Testing LAN Path...' : 'Test IP Connection'}
                </button>

                {probeResult && probeResult.reachable && (
                  <div className="probe-pill success">
                    <CheckCircle2 size={15} />
                    <span>
                      Reachable ({probeResult.latencyMs} ms) · {probeResult.health?.encryption}
                    </span>
                  </div>
                )}
              </div>

              {errorMsg && !diagnosticError && (
                <div className="alert-box error">
                  <AlertTriangle size={18} />
                  <div>
                    <strong>Connection Notice</strong>
                    <p>{errorMsg}</p>
                  </div>
                </div>
              )}

              {diagnosticError && (
                <div className="alert-box error diagnostic-alert">
                  <div className="diagnostic-header">
                    <AlertTriangle size={18} />
                    <strong>{diagnosticError.title}</strong>
                  </div>
                  <p className="diagnostic-summary">{diagnosticError.message}</p>
                  {Array.isArray(diagnosticError.diagnostics) && (
                    <ul className="diagnostic-list">
                      {diagnosticError.diagnostics.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <button
                type="submit"
                className="primary-btn submit-btn"
                disabled={isSubmitting}
              >
                <span>{isSubmitting ? 'Connecting to LAN Session...' : 'Connect to Local Network'}</span>
                <ArrowRight size={18} />
              </button>
            </form>
          </section>

          {/* Right Column: Automatic UDP Server Discovery & Network Info */}
          <section className="welcome-card discovery-card">
            <div className="discovery-header">
              <div className="discovery-title-group">
                <Radio size={18} className="pulse-icon" />
                <div>
                  <h2>Automatic LAN Discovery</h2>
                  <p>UDP Broadcast scan (Port 41234) & local interface detection</p>
                </div>
              </div>
              <button
                type="button"
                className="icon-text-btn"
                onClick={handleScanServers}
                disabled={isScanning}
              >
                <RefreshCw size={14} className={isScanning ? 'spin' : ''} />
                <span>{isScanning ? 'Scanning...' : 'Rescan LAN'}</span>
              </button>
            </div>

            <div className="server-list">
              {discoveredServers.length === 0 ? (
                <div className="empty-discovery">
                  <Server size={28} />
                  <p>No UDP broadcast beacons received yet.</p>
                  <span>
                    If your network blocks UDP broadcasts, enter the host IP address manually on the left.
                  </span>
                </div>
              ) : (
                discoveredServers.map((srv) => {
                  const isSelected =
                    srv.ip === serverIp && String(srv.port) === String(serverPort);
                  return (
                    <button
                      type="button"
                      key={srv.url}
                      className={`discovered-server-item ${isSelected ? 'selected' : ''}`}
                      onClick={() => handleSelectDiscovered(srv)}
                    >
                      <div className="srv-icon">
                        <Server size={18} />
                      </div>
                      <div className="srv-details">
                        <div className="srv-name">{srv.serverName || srv.hostname}</div>
                        <div className="srv-address">
                          http://{srv.ip}:{srv.port}
                        </div>
                      </div>
                      <div className="srv-badge">
                        {isSelected ? 'Selected' : 'Use IP'}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="architecture-notes">
              <h3>
                <ShieldCheck size={16} /> Offline LAN Guarantees
              </h3>
              <ul>
                <li>
                  <strong>No Internet Required:</strong> Works even if the router WAN cable is unplugged or a device has internet access blocked.
                </li>
                <li>
                  <strong>Disk Persistence:</strong> Messages are stored in SQLite (WAL mode) on the host disk plus browser IndexedDB cache.
                </li>
                <li>
                  <strong>AES-256-GCM Security:</strong> Payloads are encrypted at rest with authenticated AES-256-GCM and HMAC session tokens.
                </li>
                <li>
                  <Lock size={12} style={{ display: 'inline', marginRight: 4 }} />
                  <strong>Network Requirement:</strong> Devices must share a LAN without Wi-Fi Client Isolation (AP Isolation).
                </li>
              </ul>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

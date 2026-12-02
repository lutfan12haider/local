import React, { useState, useEffect } from 'react';
import {
  Files,
  Search,
  GitBranch,
  Play,
  Blocks,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Terminal,
  Download,
  Settings,
  UserCircle2,
  X,
  ChevronRight
} from 'lucide-react';
import {
  discoverLocalServers,
  normalizeServerUrl,
  parseHostAndPort,
  probeServerConnection
} from '../services/networkDiscovery';
import {
  VSCodeTitleBar,
  VSCodeStatusBar,
  VSCodeLogoIcon
} from '../components/VSCodeChrome';

export default function WelcomePage({
  defaultServerUrl,
  onLogin,
  theme,
  onToggleTheme
}) {
  const initialHostPort = parseHostAndPort(defaultServerUrl);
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

  const connectAnonymous = async (targetUrl = currentTargetUrl) => {
    setErrorMsg('');
    setDiagnosticError(null);
    setIsSubmitting(true);
    try {
      await onLogin({
        username: 'Anonymous',
        targetServerUrl: targetUrl,
        passcode,
        useTabIsolation
      });
    } catch (err) {
      setErrorMsg(err.message || 'Failed to connect to host.');
      if (err.diagnostic) {
        setDiagnosticError(err.diagnostic);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await connectAnonymous(currentTargetUrl);
  };

  const handleSelectDiscovered = (srv) => {
    setServerIp(srv.ip);
    setServerPort(String(srv.port));
    const url = `http://${srv.ip}:${srv.port}`;
    connectAnonymous(url);
  };

  return (
    <div className="vsc-workbench">
      <VSCodeTitleBar
        activeFileLabel="Welcome"
        theme={theme}
        onToggleTheme={onToggleTheme}
        isLoggedIn={false}
      />

      <div className="vsc-workbench-body">
        {/* Authentic 5-icon VS Code Activity Bar */}
        <nav className="vsc-activitybar" aria-label="Activity Bar">
          <div className="vsc-activity-top">
            <button type="button" className="vsc-activity-btn active" title="Explorer (Ctrl+Shift+E)">
              <Files size={22} strokeWidth={1.5} />
            </button>
            <button type="button" className="vsc-activity-btn" title="Search (Ctrl+Shift+F)" disabled>
              <Search size={22} strokeWidth={1.5} />
            </button>
            <button type="button" className="vsc-activity-btn" title="Source Control (Ctrl+Shift+G)" disabled>
              <GitBranch size={22} strokeWidth={1.5} />
            </button>
            <button type="button" className="vsc-activity-btn" title="Run and Debug (Ctrl+Shift+D)" disabled>
              <Play size={22} strokeWidth={1.5} />
            </button>
            <button type="button" className="vsc-activity-btn" title="Extensions (Ctrl+Shift+X)" disabled>
              <Blocks size={22} strokeWidth={1.5} />
            </button>
          </div>
          <div className="vsc-activity-bottom">
            <button type="button" className="vsc-activity-btn" title="Accounts" disabled>
              <UserCircle2 size={22} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              className="vsc-activity-btn"
              onClick={onToggleTheme}
              title="Manage"
            >
              <Settings size={22} strokeWidth={1.5} />
            </button>
          </div>
        </nav>

        {/* Authentic VS Code "NO FOLDER OPENED" Sidebar */}
        <aside className="vsc-sidebar vsc-welcome-sidebar">
          <div className="vsc-sidebar-header">
            <span className="vsc-sidebar-title">EXPLORER</span>
          </div>
          <div className="vsc-sidebar-body">
            <div className="vsc-section-header static">
              <span>NO FOLDER OPENED</span>
            </div>
            <div className="vsc-empty-explorer-msg">
              <p>You have not yet opened a folder.</p>
              <button
                type="button"
                className="vsc-btn primary full-width"
                onClick={() => connectAnonymous(currentTargetUrl)}
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Connecting...' : 'Open Remote Workspace'}
              </button>
              <p className="vsc-muted-note">
                Enter a LAN IP address in the Welcome tab to connect anonymously.
              </p>
            </div>
          </div>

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
        </aside>

        {/* Main Editor Area with Exact VS Code Welcome Tab */}
        <main className="vsc-editor-column">
          <div className="vsc-tabs-bar">
            <div className="vsc-tabs-strip">
              <div className="vsc-tab active">
                <VSCodeLogoIcon size={13} />
                <span className="vsc-tab-label">Welcome</span>
                <span className="vsc-tab-close disabled" aria-hidden="true">
                  <X size={12} />
                </span>
              </div>
            </div>
          </div>

          <div className="vsc-welcome-editor">
            <div className="vsc-welcome-inner">
              <div className="vsc-welcome-hero">
                <h1>Visual Studio Code</h1>
                <p>Editing evolved</p>
              </div>

              <div className="vsc-welcome-grid">
                {/* Left Column: Start (IP-only Connect) + Recent (Discovered Hosts) */}
                <section className="vsc-welcome-col">
                  <h2 className="vsc-welcome-section-title">Start</h2>

                  <form onSubmit={handleSubmit} className="vsc-ip-connect-box">
                    <div className="vsc-form-row-2">
                      <div className="vsc-form-field">
                        <label htmlFor="server-ip-input">Remote Host IP Address</label>
                        <input
                          id="server-ip-input"
                          type="text"
                          className="vsc-input mono"
                          placeholder="192.168.1.10"
                          value={serverIp}
                          onChange={(e) => {
                            setServerIp(e.target.value);
                            setProbeResult(null);
                          }}
                          autoFocus
                          required
                        />
                      </div>
                      <div className="vsc-form-field port-col">
                        <label htmlFor="server-port-input">Port</label>
                        <input
                          id="server-port-input"
                          type="number"
                          className="vsc-input mono"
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
                      <div className="vsc-form-field">
                        <label htmlFor="passcode-input">Workspace Passcode</label>
                        <input
                          id="passcode-input"
                          type="password"
                          className="vsc-input"
                          placeholder="Enter passcode"
                          value={passcode}
                          onChange={(e) => setPasscode(e.target.value)}
                        />
                      </div>
                    )}

                    <div className="vsc-ip-actions-row">
                      <button
                        type="submit"
                        className="vsc-btn primary"
                        disabled={isSubmitting}
                      >
                        <FolderOpen size={14} />
                        <span>{isSubmitting ? 'Connecting...' : 'Connect'}</span>
                      </button>

                      <button
                        type="button"
                        className="vsc-btn secondary"
                        onClick={() => handleTestConnection(currentTargetUrl)}
                        disabled={isProbing}
                      >
                        <RefreshCw size={13} className={isProbing ? 'spin' : ''} />
                        <span>{isProbing ? 'Testing...' : 'Ping Host'}</span>
                      </button>

                      {probeResult && probeResult.reachable && (
                        <span className="vsc-probe-ok">
                          <CheckCircle2 size={13} />
                          <span>{probeResult.latencyMs}ms</span>
                        </span>
                      )}
                    </div>

                    <label className="vsc-checkbox-row">
                      <input
                        type="checkbox"
                        checked={useTabIsolation}
                        onChange={(e) => setUseTabIsolation(e.target.checked)}
                      />
                      <span>New isolated session in this tab</span>
                    </label>

                    {errorMsg && !diagnosticError && (
                      <div className="vsc-alert error">
                        <AlertTriangle size={14} />
                        <span>{errorMsg}</span>
                      </div>
                    )}

                    {diagnosticError && (
                      <div className="vsc-alert error">
                        <AlertTriangle size={14} />
                        <div>
                          <strong>{diagnosticError.title}</strong>
                          <p>{diagnosticError.message}</p>
                        </div>
                      </div>
                    )}
                  </form>

                  {/* Recent / Auto-Discovered Hosts */}
                  <div className="vsc-recent-block">
                    <div className="vsc-welcome-col-header">
                      <h2 className="vsc-welcome-section-title">Recent</h2>
                      <button
                        type="button"
                        className="vsc-link-btn"
                        onClick={handleScanServers}
                        disabled={isScanning}
                      >
                        {isScanning ? 'Scanning...' : 'Refresh'}
                      </button>
                    </div>

                    {discoveredServers.length === 0 ? (
                      <p className="vsc-muted-note">
                        No local hosts discovered yet. Enter an IP above and press Enter.
                      </p>
                    ) : (
                      <div className="vsc-recent-list">
                        {discoveredServers.map((srv) => (
                          <button
                            type="button"
                            key={srv.url}
                            className="vsc-recent-row"
                            onClick={() => handleSelectDiscovered(srv)}
                          >
                            <span className="vsc-recent-name">
                              {srv.serverName || srv.hostname || 'workspace'}
                            </span>
                            <span className="vsc-recent-path mono">
                              {srv.ip}:{srv.port}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* Right Column: Authentic VS Code Walkthroughs */}
                <section className="vsc-welcome-col">
                  <h2 className="vsc-welcome-section-title">Walkthroughs</h2>

                  <div className="vsc-walkthrough-list">
                    <div
                      className="vsc-walkthrough-card"
                      onClick={() => connectAnonymous(currentTargetUrl)}
                      role="button"
                      tabIndex={0}
                    >
                      <div className="vsc-wt-icon">
                        <Terminal size={20} />
                      </div>
                      <div className="vsc-wt-body">
                        <div className="vsc-wt-title">Get Started with Anonymous Workspace</div>
                        <div className="vsc-wt-desc">
                          Enter the LAN IP address and connect directly as Anonymous — no name required.
                        </div>
                      </div>
                      <div className="vsc-wt-progress">
                        <div className="vsc-wt-progress-fill" style={{ width: '70%' }} />
                      </div>
                    </div>

                    <div className="vsc-walkthrough-card static">
                      <div className="vsc-wt-icon">
                        <Download size={20} />
                      </div>
                      <div className="vsc-wt-body">
                        <div className="vsc-wt-title">Batch Download Files (Ctrl+D)</div>
                        <div className="vsc-wt-desc">
                          Press Ctrl+D anytime to export all files in src/uploads as a single ZIP archive.
                        </div>
                      </div>
                      <div className="vsc-wt-progress">
                        <div className="vsc-wt-progress-fill" style={{ width: '40%' }} />
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          </div>
        </main>
      </div>

      <VSCodeStatusBar
        connectionStatus="disconnected"
        serverUrl={currentTargetUrl}
        theme={theme}
        onToggleTheme={onToggleTheme}
        isLoggedIn={false}
      />
    </div>
  );
}

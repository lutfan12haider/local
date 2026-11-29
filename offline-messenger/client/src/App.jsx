import React, { useState, useEffect } from 'react';
import { useMessenger } from './hooks/useMessenger';
import WelcomePage from './pages/WelcomePage';
import ChatPage from './pages/ChatPage';

export default function App() {
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('lan_messenger_theme') || 'dark';
  });

  const messenger = useMessenger();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('lan_messenger_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  if (!messenger.session || !messenger.user) {
    return (
      <WelcomePage
        defaultServerUrl={messenger.serverUrl}
        onLogin={messenger.login}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <ChatPage
      messenger={messenger}
      theme={theme}
      onToggleTheme={toggleTheme}
    />
  );
}

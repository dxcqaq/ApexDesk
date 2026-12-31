import React from 'react';
import ReactDOM from 'react-dom/client';

import './styles/theme.css';
import './styles/layout.css';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="应用界面发生意外错误">
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);

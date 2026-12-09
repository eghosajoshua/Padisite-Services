/**
 * React entry point and providers.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { SettingsProvider } from './context/SettingsContext';
import { ToastProvider } from './context/ToastContext';
import { CartProvider } from './context/CartContext';
import { ThemeProvider } from './context/ThemeContext';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider><SettingsProvider><AuthProvider><CartProvider><ToastProvider><App /></ToastProvider></CartProvider></AuthProvider></SettingsProvider></ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>,
);

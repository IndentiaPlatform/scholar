import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './thema/stijl.css';
import { App } from './App.tsx';
import { installChunkRecovery } from './reload.ts';

installChunkRecovery();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './mcp.css';
import McpStudioApp from './McpStudioApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <McpStudioApp />
  </StrictMode>
);

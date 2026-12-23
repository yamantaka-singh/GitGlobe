import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { countVisit } from './loading/count';
import { noticeHardRefresh } from './loading/seen';
import { Page } from './Page';
import './index.css';

noticeHardRefresh();
countVisit();

const fonts = document.createElement('link');
fonts.rel = 'stylesheet';
fonts.href = 'https://fonts.googleapis.com/css2?family=Lora:wght@400;500&family=Poppins:wght@400;500&display=swap';
document.head.append(fonts);

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);

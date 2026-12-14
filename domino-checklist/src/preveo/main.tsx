import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { PreveoApp } from './PreveoApp'

document.title = 'PREVEO · Demo de inspecciones'
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename="/preveo">
      <PreveoApp />
    </BrowserRouter>
  </StrictMode>,
)

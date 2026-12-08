import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './tokens.css'
import './v3/v3-studio.css'
import { V3StudioApp } from './v3/V3StudioApp'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <V3StudioApp />
  </StrictMode>,
)

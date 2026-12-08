import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { V3StudioApp } from './v3/V3StudioApp'
import './v3/v3-studio.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <V3StudioApp />
  </StrictMode>,
)

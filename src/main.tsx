import { createRoot } from 'react-dom/client'
import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/be-vietnam-pro/700.css'
import 'katex/dist/katex.min.css'
import './styles.css'
import App from './App'

createRoot(document.getElementById('root')!).render(<App />)

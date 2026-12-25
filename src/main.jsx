import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Feature stylesheets, pinned in today's cascade order so lazy entries cannot reorder them.
import './features/client-portal/clientPortal.css'
import './features/checklists/checklistPhotoGallery.css'
import './features/cleaner-hub/cleanerHub.css'
import './features/install/installInvite.css'
import './features/jobs/compactServiceLifecycle.css'
import './features/jobs/serviceLifecycle.css'
import './features/jobs/CleanerSelectionContext.css'
import './features/cleaner-agenda/cleanerAgenda.css'
import './features/cleaner-alerts/cleanerAlerts.css'
import './components/runtimeErrorBoundary.css'
import App, { currentEntryName, preloadCurrentEntry } from './App.jsx'
import '@fontsource-variable/inter/wght.css'
import './index.css'
import './styles/system.css'
import './styles/shell.css'
import './styles/signIn.css'
import './styles/workspace.css'
import './styles/services.css'
import './styles/checklist.css'
import './styles/checklistReview.css'
import './styles/directories.css'
import './styles/recordPage.css'
import './styles/formPage.css'
import './styles/periodPage.css'
import './styles/devcenter.css'
import { TranslationProvider } from './i18n/translations.js'
import { EnvironmentBanner } from './components/EnvironmentBanner.jsx'
import { installGlobalRuntimeErrorCapture, recordRuntimeError } from './features/telemetry/runtimeErrorCapture.js'
import { captureInstallPrompt } from './features/install/installPrompt.js'
import { detachManagerManifest, holdAppScale } from './features/install/installEnvironment.js'
import { prepareHomeScreenPicture } from './features/install/homeScreenPicture.js'

preloadCurrentEntry()
installGlobalRuntimeErrorCapture({ getEntry: currentEntryName })
// The browser may offer its install dialog before the lazy entry mounts; keep it for later.
captureInstallPrompt()
// A link page (owner portal, report, checklist, offer) must not install as the manager app.
detachManagerManifest(currentEntryName())
holdAppScale(currentEntryName())
prepareHomeScreenPicture()

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const cleanerEntry = location.pathname.startsWith('/agenda')
      || document.querySelector('link[rel="manifest"][href="/agenda.webmanifest"]')
    const workers = navigator.serviceWorker
    // An installed Minha agenda app has its own storage on iOS, so a legacy root
    // worker there belongs to it alone. In a shared browser tab the root worker
    // belongs to the manager entry and stays.
    const installedApp = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
    const registration = cleanerEntry
      ? (installedApp ? workers.getRegistration('/') : Promise.resolve(null)).then((existing) => {
        if (existing?.scope === new URL('/', location.origin).href
          && [existing.active, existing.waiting, existing.installing].some(
            (worker) => worker?.scriptURL === new URL('/sw.js', location.origin).href,
          )) return existing.unregister()
      })
      : workers.register('/sw.js', { updateViaCache: 'none' })
    registration.catch(() => window.__cleanflowStartup?.workerFailed())
  })
}

const startup = window.__cleanflowStartup
createRoot(document.getElementById('root'), startup ? {
  onUncaughtError: (error, errorInfo) => {
    recordRuntimeError({
      source: 'react_boundary',
      error,
      entry: currentEntryName(),
      componentStack: errorInfo?.componentStack,
    })
    startup.renderFailed()
  },
} : undefined).render(
  <StrictMode>
    <TranslationProvider>
      <EnvironmentBanner />
      <App />
    </TranslationProvider>
  </StrictMode>,
)

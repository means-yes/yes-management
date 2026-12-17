import { useCallback, useEffect, useState } from 'react'

function detectStandalone() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator?.standalone === true
  )
}

function detectIos() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isIosDevice = /iPad|iPhone|iPod/.test(ua)
  const isIpadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
  return isIosDevice || isIpadOs
}

/**
 * จัดการการติดตั้งแอปแบบ PWA สำหรับทั้ง Android/Desktop (beforeinstallprompt) และ iOS Safari
 */
export default function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState(null)
  const [isStandalone, setIsStandalone] = useState(detectStandalone)
  const isIos = detectIos()

  useEffect(() => {
    const mq = window.matchMedia?.('(display-mode: standalone)')
    const onDisplayModeChange = () => setIsStandalone(detectStandalone())
    mq?.addEventListener?.('change', onDisplayModeChange)

    const onBeforeInstallPrompt = (event) => {
      event.preventDefault()
      setDeferredPrompt(event)
    }

    const onAppInstalled = () => {
      setDeferredPrompt(null)
      setIsStandalone(true)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onAppInstalled)

    return () => {
      mq?.removeEventListener?.('change', onDisplayModeChange)
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [])

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return false
    deferredPrompt.prompt()
    const choice = await deferredPrompt.userChoice.catch(() => null)
    setDeferredPrompt(null)
    return choice?.outcome === 'accepted'
  }, [deferredPrompt])

  const canPromptInstall = !isStandalone && Boolean(deferredPrompt)
  const isIosGuide = !isStandalone && !deferredPrompt && isIos
  const canInstall = canPromptInstall || isIosGuide

  return {
    canInstall,
    canPromptInstall,
    isIosGuide,
    isStandalone,
    promptInstall,
  }
}

/** หน้าจอขนาดมือถือ (≤ 767px ตรงกับ breakpoint ใน CSS) */
export function isMobileViewport() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(max-width: 767px)').matches)
}

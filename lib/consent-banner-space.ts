/**
 * Reserves page space for the fixed cookie consent banner.
 *
 * While the banner is on screen, its measured height is published as the CSS
 * variable `--consent-banner-h` on `<html>`. globals.css pads the body by it and
 * pinned elements (sticky or fixed bottoms) offset themselves by it, so the banner
 * never sits over a page control. The variable is removed when the banner goes away,
 * so the reserved space disappears with it.
 */
export const CONSENT_BANNER_HEIGHT_VAR = '--consent-banner-h'

interface Measurable {
  getBoundingClientRect(): { height: number }
}

interface RootLike {
  style: {
    setProperty(name: string, value: string): void
    removeProperty(name: string): unknown
  }
}

interface ObserverLike {
  observe(target: unknown): void
  disconnect(): void
}

type ObserverCtor = new (callback: () => void) => ObserverLike

/**
 * Publishes `el`'s height to `root` now and whenever it resizes (text wraps at
 * narrow widths). Returns a cleanup that stops observing and clears the variable.
 */
export function trackBannerHeight(
  el: Measurable,
  root: RootLike,
  Observer: ObserverCtor | undefined = typeof ResizeObserver === 'undefined'
    ? undefined
    : (ResizeObserver as unknown as ObserverCtor)
): () => void {
  const publish = () => {
    root.style.setProperty(
      CONSENT_BANNER_HEIGHT_VAR,
      `${Math.ceil(el.getBoundingClientRect().height)}px`
    )
  }
  publish()
  const observer = Observer ? new Observer(publish) : undefined
  observer?.observe(el)
  return () => {
    observer?.disconnect()
    root.style.removeProperty(CONSENT_BANNER_HEIGHT_VAR)
  }
}

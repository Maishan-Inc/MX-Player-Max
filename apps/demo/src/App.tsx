import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { gsap } from 'gsap'
import { MXPlayer, type MXPlayerComponentHandle } from '@mx-player-max/react'
import type { MXPlayer as SdkPlayer } from '@mx-player-max/sdk'
import type { SourceDescriptor } from '@mx-player-max/types'
import type { PlayerRenderMode, RenderModeAdapter, TheaterModeAdapter } from '@mx-player-max/ui'
import { DiagnosticsPanel } from './components/DiagnosticsPanel'
import { IntegrationSection } from './components/IntegrationSection'
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CloudIcon,
  FileUpIcon,
  GithubMark,
  LanguagesIcon,
  MoonIcon,
  SunIcon,
} from './components/icons'
import { displayBuildVersion, REPOSITORY_URL, resolveAiModelBaseUrl, resolveDefaultMediaUrl, resolveSdkBaseUrl } from './deployment'
import { acceptMediaFile, formatBytes, normalizeMediaUrl, type SourceRejection } from './landing'
import { mediaSummaryParts } from './media-summary'
import {
  RENDER_MODE_INTENT_VALUES,
  intentValueFromRenderMode,
  renderModeFromIntentValue,
  renderModePlayerOptions,
} from './render-mode'
import {
  DEMO_LANGUAGES,
  DEMO_LOCALE_STORAGE_KEY,
  demoCopy,
  detectDemoLocale,
  format,
  type DemoCopy,
  type DemoLocale,
} from './i18n'
import { initializeDemoReveal } from './reveal'

const BUILD_VERSION = displayBuildVersion(import.meta.env.VITE_APP_VERSION)
const THEME_KEY = 'mx-player-max:theme'

type DemoTheme = 'dark' | 'light'

/** Kept structural so the summary line re-renders in the newly picked language. */
type SourceLabel =
  | { readonly kind: 'default' }
  | { readonly kind: 'file'; readonly name: string; readonly size: number }
  | { readonly kind: 'host'; readonly host: string }
  | { readonly kind: 'subtitle'; readonly name: string }

type InputFault = SourceRejection | 'subtitle'

class DemoTheaterMode implements TheaterModeAdapter {
  #active = false
  readonly #listeners = new Set<(active: boolean) => void>()

  getState(): boolean { return this.#active }
  setState(active: boolean): void {
    if (active === this.#active) return
    this.#active = active
    for (const listener of this.#listeners) listener(active)
  }
  subscribe(listener: (active: boolean) => void): () => void {
    this.#listeners.add(listener)
    return (): void => { this.#listeners.delete(listener) }
  }
}

/**
 * The launcher selector and the player's settings panel are two views of one render path, so
 * both write through this adapter and neither can drift from the other.
 */
class DemoRenderMode implements RenderModeAdapter {
  #mode: PlayerRenderMode = 'native'
  readonly #listeners = new Set<(mode: PlayerRenderMode) => void>()

  getState(): PlayerRenderMode { return this.#mode }
  setState(mode: PlayerRenderMode): void {
    if (mode === this.#mode) return
    this.#mode = mode
    for (const listener of this.#listeners) listener(mode)
  }
  subscribe(listener: (mode: PlayerRenderMode) => void): () => void {
    this.#listeners.add(listener)
    return (): void => { this.#listeners.delete(listener) }
  }
}

function readStoredTheme(): DemoTheme {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function readStoredLocale(): DemoLocale {
  let stored: string | null = null
  try { stored = localStorage.getItem(DEMO_LOCALE_STORAGE_KEY) } catch { stored = null }
  const preferences = typeof navigator === 'undefined' ? [] : [...(navigator.languages ?? []), navigator.language]
  return detectDemoLocale(stored, preferences)
}

function faultMessage(fault: InputFault, copy: DemoCopy): string {
  switch (fault) {
    case 'no-file': return copy.errors.noFile
    case 'not-media': return copy.errors.notMedia
    case 'empty-url': return copy.errors.emptyUrl
    case 'bad-url': return copy.errors.badUrl
    case 'bad-protocol': return copy.errors.badProtocol
    case 'subtitle': return copy.player.subtitleError
  }
}

function sourceMessage(label: SourceLabel, copy: DemoCopy): string {
  if (label.kind === 'default') return copy.player.defaultSample
  if (label.kind === 'host') return label.host
  if (label.kind === 'subtitle') return format(copy.player.subtitleAttached, { name: label.name })
  return `${label.name} · ${formatBytes(label.size) ?? copy.player.unknownSize}`
}

export default function App() {
  const defaultMediaUrl = resolveDefaultMediaUrl(import.meta.env.BASE_URL, window.location.href)
  const sdkBaseUrl = resolveSdkBaseUrl(import.meta.env.BASE_URL, window.location.href)
  const aiModelBaseUrl = resolveAiModelBaseUrl(import.meta.env.MODE, window.location.href)
  const rootRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<MXPlayerComponentHandle>(null)
  const languageRef = useRef<HTMLDivElement>(null)
  const theaterMode = useMemo(() => new DemoTheaterMode(), [])
  const renderModeAdapter = useMemo(() => new DemoRenderMode(), [])
  const [theater, setTheater] = useState(false)
  const [theme, setTheme] = useState<DemoTheme>(readStoredTheme)
  const [locale, setLocale] = useState<DemoLocale>(readStoredLocale)
  const [languageOpen, setLanguageOpen] = useState(false)
  const [url, setUrl] = useState(defaultMediaUrl)
  const [mediaUrl, setMediaUrl] = useState(defaultMediaUrl)
  const [source, setSource] = useState<SourceDescriptor>(() => ({ kind: 'url', url: defaultMediaUrl }))
  const [renderMode, setRenderMode] = useState<PlayerRenderMode>(() => renderModeAdapter.getState())
  const [label, setLabel] = useState<SourceLabel>({ kind: 'default' })
  const [fault, setFault] = useState<InputFault | null>(null)
  const [dragging, setDragging] = useState(false)
  const [diagnosticPlayer, setDiagnosticPlayer] = useState<SdkPlayer | null>(null)
  const [diagnosticRevision, setDiagnosticRevision] = useState(0)
  const [mediaParts, setMediaParts] = useState<readonly string[]>([])

  const copy = demoCopy(locale)
  const activeLanguage = DEMO_LANGUAGES.find((language) => language.code === locale) ?? DEMO_LANGUAGES[0]

  useLayoutEffect(() => theaterMode.subscribe(setTheater), [theaterMode])

  // A new render path is a new session, so the diagnostics panels reset with it.
  useLayoutEffect(() => renderModeAdapter.subscribe((mode) => {
    setRenderMode(mode)
    setDiagnosticRevision((revision) => revision + 1)
  }), [renderModeAdapter])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem(THEME_KEY, theme) } catch { /* private mode: keep the session value */ }
  }, [theme])

  useEffect(() => {
    document.documentElement.lang = copy.htmlLang
    document.title = copy.documentTitle
    document.querySelector('meta[name="description"]')?.setAttribute('content', copy.documentDescription)
    try { localStorage.setItem(DEMO_LOCALE_STORAGE_KEY, locale) } catch { /* private mode: keep the session value */ }
  }, [locale, copy])

  useEffect(() => {
    if (!languageOpen) return
    const dismiss = (event: PointerEvent): void => {
      const target = event.target
      if (target instanceof Node && languageRef.current?.contains(target)) return
      setLanguageOpen(false)
    }
    const escape = (event: KeyboardEvent): void => { if (event.key === 'Escape') setLanguageOpen(false) }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return (): void => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [languageOpen])

  useEffect(() => {
    let frame = 0
    const connect = (): void => {
      const player = playerRef.current?.player ?? null
      if (player) { setDiagnosticPlayer(player); return }
      frame = window.requestAnimationFrame(connect)
    }
    connect()
    return (): void => window.cancelAnimationFrame(frame)
  }, [])

  /**
   * The summary under the player names the file that is actually decoding: resolution, frame rate,
   * codecs, channels and the selected backend. Only `ready` and `load` snapshots can change it, so
   * the string is compared before committing and the landing page is not re-rendered on every
   * time update.
   */
  useEffect(() => {
    const player = diagnosticPlayer
    if (!player) return
    const read = (): void => {
      let parts: readonly string[] = []
      try {
        parts = mediaSummaryParts({
          media: player.media,
          backend: player.selection?.backend.kind ?? null,
          pendingLabel: copy.player.mediaPending,
        })
      } catch { parts = [copy.player.mediaPending] }
      setMediaParts((current) => current.join('\0') === parts.join('\0') ? current : parts)
    }
    read()
    const offReady = player.on('ready', read)
    const offPlayback = player.on('playbackchange', ({ reason }) => { if (reason === 'load' || reason === 'capabilities') read() })
    const offError = player.on('error', read)
    return (): void => { offReady(); offPlayback(); offError() }
  }, [diagnosticPlayer, diagnosticRevision, copy.player.mediaPending])

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    return initializeDemoReveal(root, reduce, (scope, reducedMotion) => {
      const context = gsap.context(() => {
        if (reducedMotion) { gsap.set('[data-demo-reveal]', { autoAlpha: 1 }); return }
        // The compositing hint lives on the shell for the duration of the entrance only; see the
        // note beside `[data-demo-revealing]` in styles.css.
        scope.dataset.demoRevealing = 'true'
        gsap.fromTo('[data-demo-reveal]', { y: 12, autoAlpha: 0 }, {
          y: 0,
          autoAlpha: 1,
          duration: 0.55,
          stagger: 0.06,
          ease: 'power2.out',
          clearProps: 'transform,visibility,opacity',
          onComplete: () => { delete scope.dataset.demoRevealing },
        })
      }, scope)
      return (): void => { delete scope.dataset.demoRevealing; context.revert() }
    })
  }, [])

  const playerOptions = useMemo(() => {
    const { intent, renderer } = renderModePlayerOptions(renderMode)
    return {
      source,
      intent,
      native: { preload: 'metadata' as const, crossOrigin: 'anonymous' as const },
      subtitles: { enabled: true },
      ...(renderer === null ? {} : { customVideo: { renderer, hardwareAcceleration: 'no-preference' as const, maxDecodedFrames: 12 } }),
      ...(renderer !== 'webgpu' ? {} : { aiPostProcess: { interpolation: 'auto' as const, superResolution: 'x2' as const, maxTier: 'high' as const, frameBudgetRatio: 0.8, allowDegradation: false } }),
      ...(aiModelBaseUrl === undefined ? {} : { aiModelBaseUrl }),
    }
  }, [source, renderMode, aiModelBaseUrl])

  const uiOptions = useMemo(() => ({
    theme,
    locale,
    theaterMode,
    renderMode: renderModeAdapter,
    features: { theater: true, nextEpisode: false, statistics: true, about: true, preview: true },
    share: { pageUrl: window.location.href, videoUrl: mediaUrl, title: copy.documentTitle },
  }), [theme, locale, theaterMode, renderModeAdapter, mediaUrl, copy.documentTitle])

  const mediaReadout = mediaParts.join('  ·  ')

  const playSource = (next: SourceDescriptor, nextLabel: SourceLabel): void => {
    setSource(next)
    setLabel(nextLabel)
    setFault(null)
    setMediaUrl(next.kind === 'url' ? next.url : window.location.href)
    setDiagnosticRevision((revision) => revision + 1)
  }

  const playFile = (file: File | undefined): void => {
    const outcome = acceptMediaFile(file)
    if (!outcome.ok) { setFault(outcome.reason); return }
    playSource({ kind: 'file', file: outcome.value }, { kind: 'file', name: outcome.value.name, size: outcome.value.size })
  }

  const playUrl = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    const outcome = normalizeMediaUrl(url, window.location.href)
    if (!outcome.ok) { setFault(outcome.reason); return }
    playSource({ kind: 'url', url: outcome.value }, { kind: 'host', host: new URL(outcome.value).hostname })
  }

  const pickFile = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    event.target.value = ''
    playFile(file)
  }

  const attachSubtitle = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const track = await playerRef.current?.player?.addSubtitleTrack({ kind: 'file', file }, { name: file.name })
      if (track) await playerRef.current?.player?.selectSubtitleTrack(track.id)
      setLabel({ kind: 'subtitle', name: file.name })
      setFault(null)
    } catch {
      setFault('subtitle')
    }
  }

  return (
    <div ref={rootRef} className={theater ? 'app-shell is-theater' : 'app-shell'}>
      <header className="topbar" data-demo-reveal>
        <div className="brand-block">
          {/* Case-sensitive wordmark: the inverted chip highlights the middle word only. */}
          <span className="brand-wordmark">MX <span className="brand-chip">Player</span> Max</span>
        </div>
        <nav className="topbar-nav" aria-label={copy.player.heading}>
          <a href="#demo-player">{copy.nav.demo}</a>
          <a href="#capabilities">{copy.nav.capabilities}</a>
          <a href="#integration">{copy.nav.integration}</a>
        </nav>
        <div className="topbar-actions">
          <span className="runtime-status"><i aria-hidden="true" /><span>{copy.development.status}</span></span>
          <div className="lang-switch" ref={languageRef}>
            <button
              type="button"
              className="lang-trigger"
              aria-haspopup="listbox"
              aria-expanded={languageOpen}
              aria-label={copy.nav.language}
              onClick={() => setLanguageOpen(!languageOpen)}
            >
              <LanguagesIcon size={15} />
              <span>{activeLanguage?.short}</span>
              <ChevronDownIcon size={11} />
            </button>
            {languageOpen && (
              <ul className="lang-menu" role="listbox" aria-label={copy.nav.language}>
                {DEMO_LANGUAGES.map((language) => (
                  <li key={language.code}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={language.code === locale}
                      lang={language.code}
                      onClick={() => { setLocale(language.code); setLanguageOpen(false) }}
                    >
                      <span>{language.name}</span>
                      {language.code === locale && <CheckIcon size={13} />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            className="icon-button"
            title={copy.nav.theme}
            aria-label={copy.nav.theme}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? <SunIcon size={17} /> : <MoonIcon size={17} />}
          </button>
          <a className="github-link" href={REPOSITORY_URL} target="_blank" rel="noreferrer">
            <GithubMark /><span>{copy.nav.repository}</span>
          </a>
        </div>
      </header>

      <main className="home-main">
        <section className="landing-intro" aria-labelledby="landing-heading" data-demo-reveal>
          <span className="landing-eyebrow">{copy.development.eyebrow}</span>
          <h1 id="landing-heading">{copy.development.heading}</h1>
          <p>{copy.development.intro}</p>
          <span className="landing-build">MX Player Max {BUILD_VERSION}</span>
        </section>
        <section id="demo-player" className="player-launcher" aria-labelledby="player-heading" data-demo-reveal>
          <h2 id="player-heading" className="sr-only">{copy.player.heading}</h2>
          <div
            className={dragging ? 'player-stage is-dragging' : 'player-stage'}
            data-testid="player-stage"
            onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); playFile(event.dataTransfer.files[0]) }}
          >
            <MXPlayer ref={playerRef} className="player-mount" playerOptions={playerOptions} uiOptions={uiOptions} />
            {dragging && (
              <span className="stage-dropzone">
                <span className="empty-player-icon"><FileUpIcon size={34} /></span>
                <strong className="empty-player-title">{copy.player.dropTitle}</strong>
                <span className="empty-player-copy">{copy.player.dropCopy}</span>
              </span>
            )}
          </div>
          <div className="source-summary">
            <span>{source.kind === 'file' ? copy.player.localFile : copy.player.remoteUrl}</span>
            <strong>{sourceMessage(label, copy)}</strong>
            <span className="media-readout" aria-label={copy.player.mediaLabel} title={mediaReadout || copy.player.mediaPending}>
              {mediaParts.length > 0 ? mediaParts.map((part) => <em key={part}>{part}</em>) : <em>{copy.player.mediaPending}</em>}
            </span>
          </div>

          <form className="url-form" onSubmit={playUrl}>
            <CloudIcon size={18} />
            <label className="sr-only" htmlFor="media-url">{copy.player.urlLabel}</label>
            <input
              id="media-url"
              value={url}
              onChange={(event) => { setUrl(event.target.value); setFault(null) }}
              placeholder={copy.player.urlPlaceholder}
              inputMode="url"
              spellCheck={false}
            />
            <button type="submit" className="primary-button" disabled={!url.trim()}>
              {copy.player.play} <ArrowRightIcon size={17} />
            </button>
          </form>

          <div className="launcher-actions">
            <label className="file-action">
              <FileUpIcon size={15} />{copy.player.openLocal}
              <input type="file" accept="video/*,audio/*,.mkv,.webm,.mp4,.mov" onChange={pickFile} />
            </label>
            <label className="file-action quiet">
              {copy.player.attachSubtitle}
              <input type="file" accept=".srt,.ass,.ssa,text/plain" onChange={(event) => { void attachSubtitle(event) }} />
            </label>
            <div className="mode-field">
              <label htmlFor="playback-intent">{copy.player.intentLabel}</label>
              <select
                id="playback-intent"
                value={intentValueFromRenderMode(renderMode)}
                onChange={(event) => renderModeAdapter.setState(renderModeFromIntentValue(event.target.value))}
              >
                {RENDER_MODE_INTENT_VALUES.map((value) => (
                  <option key={value} value={value}>{copy.player.renderModes[value]}</option>
                ))}
              </select>
            </div>
          </div>
          <p className="development-note"><i aria-hidden="true" />{copy.development.playerNote}</p>
          {fault && <p className="input-error" role="alert">{faultMessage(fault, copy)}</p>}
        </section>

        <section id="capabilities" className="feature-strip" aria-label={copy.player.featuresLabel} data-demo-reveal>
          {copy.features.map((feature) => (
            <div className="feature-item" key={feature.title}>
              <span className="feature-item-head"><strong>{feature.title}</strong><small data-stage={feature.stage}>{feature.stage === 'preview' ? copy.development.preview : copy.development.inProgress}</small></span>
              <span>{feature.text}</span>
            </div>
          ))}
        </section>

        <WhyChoose copy={copy} />
        <IntegrationSection sdkBaseUrl={sdkBaseUrl} version={BUILD_VERSION} copy={copy.integration} developmentNote={copy.development.integrationNote} />
        <HowItWorks copy={copy} />
        <DiagnosticsPanel player={diagnosticPlayer} resetKey={`${diagnosticRevision}:${renderMode}`} copy={copy.diagnostics} />
        <FAQ copy={copy} />
      </main>

      <footer className="site-footer" data-demo-reveal>
        <span>{copy.footer.stack}</span>
        <span>{format(copy.footer.license, { version: BUILD_VERSION })}</span>
      </footer>
    </div>
  )
}

function WhyChoose({ copy }: { readonly copy: DemoCopy }) {
  return (
    <section className="why-choose" aria-labelledby="why-heading" data-demo-reveal>
      <div className="why-intro">
        <h2 id="why-heading">{copy.why.heading}</h2>
        <p>{copy.why.intro}</p>
      </div>
      <div className="why-grid">
        {copy.why.reasons.map((reason) => (
          <article className="why-card" key={reason.title}>
            <strong>{reason.title}</strong><span>{reason.text}</span>
          </article>
        ))}
      </div>
    </section>
  )
}

function HowItWorks({ copy }: { readonly copy: DemoCopy }) {
  return (
    <section className="how-it-works" aria-labelledby="how-heading" data-demo-reveal>
      <div className="how-intro">
        <h2 id="how-heading">{copy.how.heading}</h2>
        <p>{copy.how.intro}</p>
      </div>
      <ol className="how-steps">
        {copy.how.steps.map((item) => (
          <li className="how-step" key={item.step}>
            <span className="how-step-index" aria-hidden="true">{item.step}</span>
            <div className="how-step-body"><strong>{item.title}</strong><span>{item.text}</span></div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function FAQ({ copy }: { readonly copy: DemoCopy }) {
  const [openQa, setOpenQa] = useState<number | null>(0)
  return (
    <section className="faq" aria-labelledby="faq-heading" data-demo-reveal>
      <h2 id="faq-heading">{copy.faq.heading}</h2>
      <div className="faq-list">
        {copy.faq.items.map((item, index) => {
          const open = openQa === index
          return (
            <div className={open ? 'faq-item is-open' : 'faq-item'} key={item.q}>
              <button
                type="button"
                id={`faq-question-${index}`}
                className="faq-question"
                aria-expanded={open}
                aria-controls={`faq-panel-${index}`}
                onClick={() => setOpenQa(open ? null : index)}
              >
                <span>{item.q}</span>
                <span className={open ? 'faq-chevron is-open' : 'faq-chevron'}><ChevronDownIcon size={16} /></span>
              </button>
              <div className="faq-answer" id={`faq-panel-${index}`} role="region" aria-labelledby={`faq-question-${index}`}>
                <p>{item.a}</p>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

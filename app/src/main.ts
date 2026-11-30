import './style.css'
import { CareLoopController, type UpdateInfo } from './care/controller.ts'
import { BUNDLED_SNAPSHOT_BUNDLE } from './care/bundled-snapshot.ts'
import { CITIES } from './data/cities.ts'
import { renderSpecimenLabel } from './render/label.ts'
import { currentCanvasSource, mountCreature } from './ui/creature-view.ts'
import { browserDownload, browserSvgDeps, readStageSvg, saveSpecimenPng, specimenFileName } from './ui/save-png.ts'
import { computeDataAge, firstScreenCopy, type Phase } from './ui/copy.ts'
import type { Fixture } from './ui/fixture.ts'
import type { CityPreset, FeedResult, HealthState } from './types.ts'

// Page assembly only. The controller owns the timer, the operation sequence, the
// displayed result and the loading flag; this module renders what onUpdate emits.
// Externally sourced strings are escaped inside renderSvg / renderSpecimenLabel,
// and all copy text is inserted via textContent.

const HEALTH_TEXT: Record<HealthState, string> = {
  fresh: 'Fresh',
  stale: 'Wilted (stale data)',
  emergency: 'Wilted (placeholder data)',
}

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

function buildPage(root: HTMLElement): void {
  root.innerHTML = `
<main class="card">
  <header class="card-header">
    <h1>Chimera Menagerie</h1>
    <p class="tagline">A creature stitched together from the weather, the earthquakes and a species of one city.</p>
  </header>
  <div class="controls">
    <label for="city-picker">City</label>
    <select id="city-picker"></select>
  </div>
  <section class="stage" id="stage" aria-live="polite"></section>
  <p class="status-row"><span id="health-badge" class="badge"></span> <span id="data-age" class="data-age"></span></p>
  <section id="label" class="label-wrap"></section>
  <section class="feed-copy" aria-labelledby="feed-copy-title">
    <h2 id="feed-copy-title" class="visually-hidden">What you are seeing</h2>
    <p id="copy-born" class="copy-born"></p>
    <p id="copy-status" class="copy-status"></p>
    <p id="copy-revive" class="copy-revive"></p>
    <ul id="copy-cases" class="copy-cases"></ul>
  </section>
  <div class="feed-row">
    <button id="feed-button" type="button">Feed</button>
    <button id="save-png-button" type="button">Save specimen PNG</button>
    <span id="loading" class="loading" hidden>Feeding: fetching live data...</span>
  </div>
  <p id="save-note" class="error-note" role="alert" hidden></p>
  <p id="error-note" class="error-note" role="alert" hidden></p>
  <p class="sources">Sources: Open-Meteo (weather), USGS (earthquakes), GBIF (species). Each part and its freshness is listed on the label above.</p>
  <footer class="footer"><p>Weather data by Open-Meteo.com, licensed CC-BY 4.0.</p></footer>
</main>`
}

function renderCopy(result: FeedResult, evaluatedAtUtc: string, phase: Phase): void {
  const copy = firstScreenCopy(result, evaluatedAtUtc, phase)
  const born = el<HTMLParagraphElement>('copy-born')
  born.textContent = copy.born ?? ''
  born.hidden = copy.born === null
  el('copy-status').textContent = copy.status
  el('copy-revive').textContent = copy.revive
  const list = el<HTMLUListElement>('copy-cases')
  list.replaceChildren(
    ...copy.cases.map((c) => {
      const li = document.createElement('li')
      li.textContent = c.text
      if (c.active) li.className = 'active-case'
      return li
    }),
  )
}

let shown: FeedResult | null = null

function render(result: FeedResult, info: UpdateInfo, phase: Phase): void {
  shown = result
  void mountCreature(el('stage'), result.model, result.health)
  el('label').innerHTML = renderSpecimenLabel(result)
  const badge = el('health-badge')
  badge.textContent = HEALTH_TEXT[result.health]
  badge.className = `badge badge-${result.health}`
  el('data-age').textContent = computeDataAge(result, info.evaluatedAtUtc).text
  renderCopy(result, info.evaluatedAtUtc, phase)

  el('loading').hidden = !info.loading
  el<HTMLButtonElement>('feed-button').disabled = info.loading
  const note = el('error-note')
  note.textContent = info.errorNote ?? ''
  note.hidden = info.errorNote === null
}

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLDivElement>('#app')!
  buildPage(root)

  let bundle = BUNDLED_SNAPSHOT_BUNDLE
  let nowUtc = (): string => new Date().toISOString()
  let executeFeed: ConstructorParameters<typeof CareLoopController>[0]['executeFeed']
  let fixture: Fixture | null = null
  let initialCity: CityPreset = CITIES[0]

  // Test build only: __FIXTURE__ is the literal false in the production build,
  // so this branch (and the dynamic import) is removed from the bundle.
  if (__FIXTURE__ && new URLSearchParams(location.search).get('fixture') === '1') {
    fixture = (await import('./ui/fixture.ts')).createFixture()
    bundle = fixture.bundle
    nowUtc = fixture.nowUtc
    executeFeed = fixture.executeFeed
    initialCity = CITIES.find((c) => c.id === 'tokyo') ?? initialCity
  }

  // Display-only bookkeeping for which copy variant applies: a city selection
  // shows birth copy; the first settled update after a Feed shows fed copy.
  let phase: Phase = 'birth'
  let feedPending = false

  const controller = new CareLoopController({
    bundle,
    nowUtc,
    executeFeed,
    onUpdate: (result, info) => {
      if (info.loading) feedPending = true
      else if (feedPending) {
        feedPending = false
        phase = 'fed'
      }
      render(result, info, phase)
    },
  })

  const picker = el<HTMLSelectElement>('city-picker')
  for (const c of CITIES) {
    const opt = document.createElement('option')
    opt.value = c.id
    opt.textContent = c.label
    picker.appendChild(opt)
  }
  picker.addEventListener('change', () => {
    const city = CITIES.find((c) => c.id === picker.value)
    if (city === undefined) return
    phase = 'birth'
    feedPending = false
    controller.selectCity(city)
  })
  el<HTMLButtonElement>('feed-button').addEventListener('click', () => {
    void controller.feed()
  })

  el<HTMLButtonElement>('save-png-button').addEventListener('click', () => {
    const result = shown
    if (result === null) return
    const note = el('save-note')
    note.hidden = true
    // Synchronous up to the capture call: redraw and toBlob run in this click tick.
    saveSpecimenPng({
      fileName: specimenFileName(result.cityId, result.health),
      source: currentCanvasSource(),
      svg: readStageSvg(el('stage')),
      download: browserDownload,
      svgDeps: browserSvgDeps,
    }).catch((e: unknown) => {
      note.textContent = `Could not save the PNG: ${e instanceof Error ? e.message : String(e)}`
      note.hidden = false
    })
  })

  if (fixture !== null) fixture.mountPanel(controller)

  picker.value = initialCity.id
  controller.selectCity(initialCity)
}

void boot()

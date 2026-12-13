import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const tick = async () => { for (let i = 0; i < 30; i++) await new Promise(setImmediate) }
function makeForm(initial, defaults = {}) {
  let snapshot = initial
  const listeners = new Set(), writes = []
  const form = {
    allowed: true, writes,
    getSnapshot: () => snapshot,
    subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    publish(value) { snapshot = value; for (const fn of [...listeners]) fn() },
    async set(key, value) {
      writes.push({ key, value, accepted: form.allowed })
      if (!form.allowed) return false
      if (snapshot?.value?.[key] !== value) form.publish({ status: 'ready', value: { ...snapshot?.value, [key]: value } })
      return true
    },
    async unset(key) {
      if (!form.allowed) return false
      const value = { ...snapshot?.value }; delete value[key]
      form.publish({ status: 'ready', value: { ...defaults, ...value } }); return true
    },
  }
  return form
}
function boot({ themeReady = true, themeName = 'Original Theme', displayName = 'Custom Name', avatarDataUrl = '', receipt = '', themeAllowed = true } = {}) {
  const defaults = { enabled: true, displayName, avatarDataUrl, themeNameState: receipt }
  const identity = makeForm({ status: 'ready', value: defaults }, { themeNameState: '' })
  const theme = makeForm(themeReady ? { status: 'ready', value: { username: themeName } } : undefined)
  const absent = makeForm(undefined)
  theme.allowed = themeAllowed
  const components = [], cleanups = []
  let plugin
  const react = { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useEffect: () => {}, useRef: () => ({ current: null }), useState: (x) => [x, () => {}] }
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load: (row) => {
    plugin = row.factory((id) => {
      if (id === 'react') return react
      throw new Error('Unexpected dependency: ' + id)
    })
  } } }, console, Set, Date, Boolean, Error }, { timeout: 1000 })
  const ctx = {
    effect(fn) { const stop = fn(); if (typeof stop === 'function') cleanups.push(stop) },
    locale: { register: () => () => {}, bind: () => (x) => x, getSnapshot: () => ({ active: 'en' }) },
    configForms: { get: (id) => id === 'account-identity' ? identity : id === 'ui-skin-claude-style' ? theme : absent },
    slots: { inject: (_, fn) => fn(), register: (desc, component) => { components.push({ desc, component }); return () => {} } },
  }
  plugin.apply(ctx)
  return { identity, theme, components, async dispose() { for (const stop of cleanups.reverse()) await stop() } }
}
const checks = []
async function check(name, run) { await run(); checks.push(name); console.log('PASS ' + name) }
await check('native launcher owns all menus, account operations and notices', async () => {
  const f = boot(); await tick()
  assert.deepEqual(f.components.map(x => x.desc.id), ['account-identity-crop', 'account-identity'])
  assert.equal(f.theme.writes.length, 0)
  assert.equal(f.identity.writes.length, 0)
  await f.dispose()
})
await check('legacy name restored only while owned', async () => {
  const receipt = JSON.stringify({version:1, entryId:'ui-skin-claude-style', original:'old', applied:'alias'})
  for (const themeName of ['alias','independent']) {
    const f = boot({receipt, themeName}); await tick()
    assert.equal(f.theme.getSnapshot().value.username, themeName === 'alias' ? 'old' : 'independent')
    assert.equal(f.identity.getSnapshot().value.themeNameState, '')
    await f.identity.set('displayName', 'other')
    assert.equal(f.theme.writes.length, themeName === 'alias' ? 1 : 0)
    await f.dispose()
  }
})
await check('pending or refused legacy restore preserves receipt', async () => {
  const receipt = JSON.stringify({version:1, entryId:'ui-skin-claude-style', original:'old', applied:'alias'})
  const f = boot({receipt, themeReady:false, themeAllowed:false}); await tick()
  assert.equal(f.identity.getSnapshot().value.themeNameState, receipt)
  f.theme.publish({status:'ready',value:{username:'alias'}}); await tick()
  assert.equal(f.identity.getSnapshot().value.themeNameState, receipt)
  f.theme.allowed = true
  f.theme.publish({status:'ready',value:{username:'alias'}}); await tick()
  assert.equal(f.theme.getSnapshot().value.username,'old')
  assert.equal(f.identity.getSnapshot().value.themeNameState,'')
  await f.dispose()
})
await check('no sync into a theme on name, image, pause, resume or disposal', async () => {
  const f = boot(); await tick()
  for (const [k,v] of [['displayName','new'],['enabled',false],['enabled',true],['avatarDataUrl','data:image/png;base64,abcd']]) await f.identity.set(k,v)
  await f.dispose()
  assert.equal(f.theme.writes.length,0)
})
await check('runtime dependency and styling contract excludes host internals', async () => {
  assert.deepEqual([...source.matchAll(/require\('([^']+)'\)/g)].map((x) => x[1]), ['react'])
  assert.doesNotMatch(source, /createPortal|document\.body\.append|hjANda_|--dsw-(?!alias-)/)
  assert.doesNotMatch(source, /(?:background|color):(?:#|rgba?\()/)
  assert.doesNotMatch(source, /settings\.launcher|remote\.account|LauncherMenu|SignOutDialog/)
})

// A deterministic clock lets these tests cross the trigger/menu gap without sleeping.
function hoverFixture() {
  const timers = new Set()
  const flush = () => {
    for (const fn of [...timers]) if (timers.delete(fn)) fn()
  }
  class Element {
    listeners = new Map()
    hovering = false
    isConnected = true
    addEventListener(type, listener, { signal }) {
      this.listeners.set(type, listener)
      signal.addEventListener('abort', () => this.listeners.delete(type))
    }
    emit(type, event) { this.listeners.get(type)?.(event) }
    contains(target) { return target === this }
    matches(selector) { return !selector.endsWith(':hover') || this.hovering }
  }
  const doc = new Element(), button = new Element(), menu = new Element(), other = new Element()
  let open = false, unrelated = false, closes = 0
  const style = (key, value) => ({ getPropertyValue: name => name === key ? value : '' })
  button.getAttribute = key => key === 'aria-expanded' ? String(open) : null
  button.hasAttribute = () => false
  button.parentElement = { style: style('anchor-name', '--account') }
  button.click = () => { open = !open }
  menu.style = style('position-anchor', '--account')
  other.style = style('position-anchor', '--other')
  other.dispatchEvent = () => assert.fail('Unrelated menu received an event')
  menu.dispatchEvent = event => {
    assert.equal(event.key, 'Escape')
    closes++
    open = false
  }
  doc.querySelectorAll = () => unrelated ? [other] : [other, menu]
  doc.querySelector = () => null
  let bind
  const moduleLoader = { load(row) { bind = row.factory(() => ({})).bindHover } }
  const win = Object.assign(new Element(), { __ModuleLoader__: moduleLoader })
  vm.runInNewContext(source.replace('module.exports = { apply, inject }', 'module.exports = { bindHover }'), {
    window: win, document: doc, Node: Element, AbortController,
    KeyboardEvent: class { constructor(type, options) { this.key = options.key } },
    setTimeout(fn) { timers.add(fn); return fn },
    clearTimeout(fn) { timers.delete(fn) },
  }, { timeout: 1000 })
  const stop = bind(button)
  return {
    button, menu, stop, flush,
    enter(pointerType = 'mouse') {
      button.hovering = true
      button.emit('pointerenter', { pointerType, buttons: 0 })
    },
    leave(target) {
      target.hovering = false
      doc.emit('pointerout', { target, relatedTarget: null })
    },
    intoMenu() { menu.hovering = true; doc.emit('pointerover', { target: menu }) },
    keyboard() { doc.emit('keydown', { target: menu }) },
    detachPopup() { unrelated = true },
    get open() { return open },
    get closes() { return closes },
  }
}
await check('hover crosses the gap, stays open in the menu and closes once outside', () => {
  const f = hoverFixture()
  f.enter(); f.flush(); assert.equal(f.open, true)
  f.leave(f.button); f.intoMenu(); f.flush(); assert.equal(f.open, true)
  f.leave(f.menu); f.flush(); assert.equal(f.open, false); assert.equal(f.closes, 1)
  f.stop()
})
await check('direct exit dismisses the popup and rapid re-entry cancels dismissal', () => {
  const f = hoverFixture()
  f.enter(); f.flush(); f.leave(f.button); f.enter(); f.flush()
  assert.equal(f.open, true)
  f.leave(f.button); f.flush(); assert.equal(f.open, false)
  f.stop()
})
await check('touch, keyboard interaction and unrelated popups stay with the host', () => {
  for (const action of ['keyboard', 'detachPopup']) {
    const f = hoverFixture()
    f.enter('touch'); f.flush(); assert.equal(f.open, false)
    f.enter(); f.flush(); assert.equal(f.open, true)
    f[action](); f.leave(f.button); f.flush(); assert.equal(f.closes, 0)
    f.stop()
  }
})
await check('dispose cancels an outstanding hover and releases listeners', () => {
  const f = hoverFixture()
  f.enter(); f.stop(); f.flush(); f.enter(); f.flush()
  assert.equal(f.open, false)
})

// Pure event-lifetime and geometry tests supplement, rather than emulate, the real-browser suite.
let helpers
vm.runInNewContext(source.replace('module.exports = { apply, inject }', 'module.exports = { observeComposition, cropRect, createOverlayStore, loadAvatar, encodeAvatar }'), {
  window: { __ModuleLoader__: { load: (row) => { helpers = row.factory((id) => {
    assert.equal(id, 'react'); return {}
  }) } } }, Set, Date, Boolean, Error,
}, { timeout: 1000 })
await check('composition closing key is protected once, then released', async () => {
  // Node 24's boolean capture removal differs from the DOM; normalize its options.
  class BrowserEventTarget extends EventTarget {
    addEventListener(type, listener, capture) { return super.addEventListener(type, listener, capture === true ? { capture: true } : capture) }
    removeEventListener(type, listener, capture) { return super.removeEventListener(type, listener, capture === true ? { capture: true } : capture) }
  }
  const target = new BrowserEventTarget(); target.defaultView = new BrowserEventTarget()
  const guard = helpers.observeComposition(target)
  target.dispatchEvent(new Event('compositionstart'))
  assert.equal(guard.guards({ keyCode: 27 }), true)
  target.dispatchEvent(new Event('compositionend'))
  assert.equal(guard.guards({ keyCode: 27, isComposing: false }), true)
  target.dispatchEvent(new Event('keyup'))
  assert.equal(guard.guards({ keyCode: 27 }), false)
  target.dispatchEvent(new Event('compositionstart')); target.defaultView.dispatchEvent(new Event('blur'))
  assert.equal(guard.guards({ keyCode: 27 }), false)
  guard.dispose(); target.dispatchEvent(new Event('compositionstart'))
  assert.equal(guard.guards({ keyCode: 27 }), false)
})
await check('crop begins centred and preserves the selected off-centre subject', async () => {
  const first = helpers.cropRect(3200, 1800, { zoom: 1 })
  assert.equal(first.x, 700); assert.equal(first.y, 0); assert.equal(first.edge, 1800)
  const chosen = helpers.cropRect(3200, 1800, { zoom: 3, cx: 700, cy: 500 })
  assert.equal(chosen.x, 400); assert.equal(chosen.y, 200); assert.equal(chosen.edge, 600)
})
await check('crop movement clamps to image edges at each zoom', async () => {
  for (const [w, h] of [[3200,1800], [1800,3200], [2400,2400], [1,1]]) {
    for (const zoom of [1,2,4]) for (const [cx,cy] of [[-1e6,-1e6], [1e6,1e6], [w/2,h/2]]) {
      const r = helpers.cropRect(w,h,{zoom,cx,cy})
      assert.ok(r.x >= 0 && r.y >= 0)
      assert.ok(r.x+r.edge <= w+1e-9 && r.y+r.edge <= h+1e-9)
      assert.equal(r.edge,Math.min(w,h)/zoom)
    }
  }
})
await check('independent overlay owners cannot erase another active surface', async () => {
  const surface=helpers.createOverlayStore(), ownerA={}, ownerB={}
  surface.show(ownerA,'crop')
  surface.show(ownerB,null); assert.equal(surface.observable.getSnapshot().content,'crop')
  surface.clear(ownerB); assert.equal(surface.observable.getSnapshot().content,'crop')
  surface.clear(ownerA); assert.equal(surface.observable.getSnapshot(),null)
})
await check('switch and avatar masks declare real round corners and border-box thumb', async () => {
  assert.match(source,/switchThumb\{box-sizing:border-box;/)
  assert.match(source,/switchTrack\{[^']*corner-shape:round/)
  assert.match(source,/__preview\{[^']*corner-shape:round/)
  assert.match(source,/__picture\{[^']*corner-shape:round/)
  assert.match(source,/root\.showModal\(\)/)
})

function imageHelpers(createBitmap, document) {
  let result
  vm.runInNewContext(source.replace('module.exports = { apply, inject }', 'module.exports = { loadAvatar, encodeAvatar }'), {
    window: { __ModuleLoader__: { load: (row) => { result = row.factory(() => ({})) } } },
    createImageBitmap: createBitmap, document,
  }, { timeout:1000 })
  return result
}
await check('large editing bitmap is resized with aspect ratio and original released', async () => {
  const original={width:7200,height:3600,closed:0,close(){this.closed++}}
  const resized={width:4096,height:2048,closed:0,close(){this.closed++}}
  let options
  const image=imageHelpers(async (input,opts)=> {if(opts){assert.equal(input,original);options=opts;return resized}return original})
  const result=await image.loadAvatar({})
  assert.equal(options.resizeWidth,4096);assert.equal(options.resizeHeight,2048)
  assert.equal(original.closed,1);assert.equal(resized.closed,0);assert.equal(result.bitmap,resized)
})
await check('invalid image dimensions release decoded bitmap', async () => {
  const bitmap={width:10000,height:10000,closed:0,close(){this.closed++}}
  const image=imageHelpers(async()=>bitmap)
  await assert.rejects(image.loadAvatar({}),/dimensions unsupported/)
  assert.equal(bitmap.closed,1)
})
await check('failed bitmap resize releases original without leaking ownership', async () => {
  const bitmap={width:7200,height:3600,closed:0,close(){this.closed++}}
  const image=imageHelpers(async(_,opts)=> {if(opts)throw Error('resize failed');return bitmap})
  await assert.rejects(image.loadAvatar({}),/resize failed/);assert.equal(bitmap.closed,1)
})
await check('export uses chosen off-centre square and exactly 128 pixels', async () => {
  let args
  const canvas={width:0,height:0,getContext(){return {drawImage(...v){args=v}}},toDataURL(type){assert.equal(type,'image/png');return 'data:image/png;synthetic'}}
  const image=imageHelpers(()=>{}, {createElement(name){assert.equal(name,'canvas');return canvas}})
  const bitmap={};const result=image.encodeAvatar({bitmap,width:3200,height:1800},{zoom:3,cx:700,cy:500})
  assert.equal(result,'data:image/png;synthetic');assert.equal(canvas.width,128);assert.equal(canvas.height,128)
  assert.deepEqual(args,[bitmap,400,200,600,600,0,0,128,128])
})
console.log(JSON.stringify({passed:checks.length,failed:0,scope:'state, hover, menu ownership, crop geometry, decode ownership and export contract; browser pixel validation separate'}))

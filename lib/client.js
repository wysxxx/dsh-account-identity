window.__ModuleLoader__.load({
  id: 'dsh-account-identity',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    const React = require('react')
    const { createElement: h, useEffect, useLayoutEffect, useRef, useState } = React

    /** Host settings entry id, which is also the Client's settings namespace. */
    const ENTRY_ID = 'account-identity'

    /** Rejected above this size before any decode is attempted. */
    const MAX_SOURCE_BYTES = 8 * 1024 * 1024

    /** Longest edge of the stored square, in pixels. */
    const AVATAR_EDGE = 128

    /** Longest accepted display name, matching the Host schema. */
    const NAME_LIMIT = 40

    const inject = ['slots', 'locale', 'configForms']

    /**
     * Read the accepted value section of the plugin settings form.
     * @param form - the form returned by `ctx.configForms.get`.
     * @returns current display name and avatar data URL, empty when unset.
     */
    function readSettings(form) {
      const snapshot = form && typeof form.getSnapshot === 'function' ? form.getSnapshot() : undefined
      const section = snapshot ? snapshot.value : undefined
      return {
        // Absent means "not written yet", which is the enabled default.
        enabled: section === undefined || section.enabled !== false,
        displayName: section && typeof section.displayName === 'string' ? section.displayName : '',
        avatarDataUrl: section && typeof section.avatarDataUrl === 'string' ? section.avatarDataUrl : '',
      }
    }

    /**
     * Whether the configured override changes what the sidebar shows.
     * @param settings - current values.
     * @returns whether to decorate the account row.
     */
    function hasOverride(settings) {
      if (!settings.enabled) return false
      return settings.displayName.trim() !== '' || settings.avatarDataUrl !== ''
    }

    /**
     * Build a tiny observable over a mutable cell.
     * @param read - returns the current value.
     * @returns the observable plus a publish function.
     */
    function createCell(read) {
      const listeners = new Set()
      let published = read()
      return {
        observable: {
          getSnapshot: () => published,
          subscribe: (listener) => {
            listeners.add(listener)
            return () => listeners.delete(listener)
          },
        },
        publish: () => {
          published = read()
          for (const listener of [...listeners]) listener()
        },
      }
    }

    /** One selection model is shared by rendering, pointer/keyboard moves and PNG export. */
    function cropRect(width, height, selection) {
      const zoom = Math.max(1, Math.min(4, Number(selection.zoom) || 1))
      const edge = Math.min(width, height) / zoom
      const cx = Math.max(edge / 2, Math.min(width - edge / 2,
        Number.isFinite(selection.cx) ? selection.cx : width / 2))
      const cy = Math.max(edge / 2, Math.min(height - edge / 2,
        Number.isFinite(selection.cy) ? selection.cy : height / 2))
      return { x: cx - edge / 2, y: cy - edge / 2, edge, cx, cy, zoom }
    }

    /** Decode locally, cap the editing surface, and transfer ownership to the setting page. */
    async function loadAvatar(file) {
      let bitmap = await createImageBitmap(file)
      try {
        if (bitmap.width <= 0 || bitmap.height <= 0 || bitmap.width * bitmap.height > 40 * 1024 * 1024)
          throw new Error('account-identity: image dimensions unsupported')
        const ratio = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height))
        if (ratio < 1) {
          const resized = await createImageBitmap(bitmap, { resizeWidth: Math.max(1, Math.round(bitmap.width * ratio)),
            resizeHeight: Math.max(1, Math.round(bitmap.height * ratio)), resizeQuality: 'high' })
          bitmap.close(); bitmap = resized
        }
        return { bitmap, width: bitmap.width, height: bitmap.height }
      } catch (cause) { bitmap.close(); throw cause }
    }

    /** Store only the chosen square, never the original file or a baked circular mask. */
    function encodeAvatar(source, selection) {
      const rect = cropRect(source.width, source.height, selection)
      const canvas = document.createElement('canvas')
      canvas.width = AVATAR_EDGE; canvas.height = AVATAR_EDGE
      const context = canvas.getContext('2d')
      if (!context) throw new Error('account-identity: no 2D context')
      context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high'
      context.drawImage(source.bitmap, rect.x, rect.y, rect.edge, rect.edge, 0, 0, AVATAR_EDGE, AVATAR_EDGE)
      return canvas.toDataURL('image/png')
    }

    /** Native top layer keeps this plugin-owned dialog above the host settings dialog. */
    function AvatarCropDialog({ source, busy, error, onCancel, onConfirm, returnFocus, t }) {
      const initial = () => ({ zoom: 1, cx: source.width / 2, cy: source.height / 2 })
      const [selection, setSelection] = useState(initial)
      const [limits, setLimits] = useState(undefined)
      const dialog = useRef(null), stage = useRef(null), canvas = useRef(null), preview = useRef(null)
      const drag = useRef(null), latest = useRef({ busy, onCancel }), composition = useRef(null), resizeCrop = useRef(null)
      latest.current = { busy, onCancel }
      const rect = cropRect(source.width, source.height, selection)
      const move = (dx, dy) => {
        const view = stage.current?.getBoundingClientRect()
        if (!view || view.width <= 0) return
        setSelection((old) => {
          const r = cropRect(source.width, source.height, old)
          return cropRect(source.width, source.height, { zoom: r.zoom,
            cx: r.cx - dx * r.edge / (view.width * .72), cy: r.cy - dy * r.edge / (view.height * .72) })
        })
      }
      const setZoom = (zoom) => setSelection((old) => cropRect(source.width, source.height, { ...old, zoom }))

      useLayoutEffect(() => {
        const root = dialog.current
        if (!root) return
        const previousFocus = document.activeElement
        if (!root.open) root.showModal()
        stage.current?.focus({ preventScroll: true })
        const resize = () => {
          const box = root.getBoundingClientRect()
          // Preserve fractional CSS widths: offsetWidth rounds them and can
          // feed a different zoom back into the observer on narrow viewports.
          const cssWidth = parseFloat(getComputedStyle(root).width)
          const scale = cssWidth > 0 ? box.width / cssWidth : 1
          const maxWidth = Math.max(160, Math.floor((window.innerWidth - 32) / scale))
          const maxHeight = Math.max(160, Math.floor((window.innerHeight - 32) / scale))
          const nonImageHeight = root.scrollHeight - (stage.current?.offsetHeight || 0)
            + root.offsetHeight - root.clientHeight
          const edge = Math.max(96, Math.min(320, Math.floor(maxHeight - nonImageHeight))) + 'px'
          setLimits((old) => old?.maxWidth === maxWidth && old?.maxHeight === maxHeight
            && old?.['--dsh-account-identity-crop-edge'] === edge ? old
            : { maxWidth, maxHeight, '--dsh-account-identity-crop-edge': edge })
        }
        resizeCrop.current = resize
        resize(); window.addEventListener('resize', resize)
        const layoutObserver = new ResizeObserver(resize); layoutObserver.observe(root)
        composition.current = observeComposition(document)
        // Host modals listen on document. Own only Escape/Tab here, before
        // that handler, while our native top-layer dialog owns the interaction.
        const keyboard = (event) => {
          if (!root.open || !['Escape', 'Tab'].includes(event.key)) return
          if (!root.contains(event.target) && !root.contains(document.activeElement) && document.activeElement !== document.body) return
          event.preventDefault(); event.stopImmediatePropagation()
          if (composition.current?.guards(event)) return
          if (event.key === 'Escape') {
            if (!latest.current.busy) latest.current.onCancel()
            return
          }
          const items = focusableIn(root), index = items.indexOf(document.activeElement)
          const nextIndex = index < 0 ? (event.shiftKey ? items.length - 1 : 0)
            : (index + (event.shiftKey ? -1 : 1) + items.length) % items.length
          const next = items.length ? items[nextIndex] : root
          next.focus({ preventScroll: true })
        }
        window.addEventListener('keydown', keyboard, true)
        return () => {
          composition.current?.dispose(); composition.current = null
          resizeCrop.current = null; layoutObserver.disconnect()
          window.removeEventListener('resize', resize)
          window.removeEventListener('keydown', keyboard, true)
          const active = document.activeElement
          const shouldReturn = root.contains(active) || active === document.body
          if (root.open) root.close()
          if (shouldReturn) queueMicrotask(() => {
            const target = returnFocus.current
            if (target?.isConnected && !target.disabled &&
                (document.activeElement === previousFocus || document.activeElement === document.body || root.contains(document.activeElement)))
              target.focus({ preventScroll: true })
          })
        }
      }, [])

      useLayoutEffect(() => { resizeCrop.current?.() }, [error])

      useLayoutEffect(() => {
        const root = stage.current
        if (!root) return
        const draw = () => {
          const size = root.clientWidth
          if (!size) return
          const pixelRatio = Math.min(2, window.devicePixelRatio || 1)
          const target = canvas.current
          const pixels = Math.max(1, Math.round(size * pixelRatio))
          if (target.width !== pixels) { target.width = pixels; target.height = pixels }
          const ctx = target.getContext('2d')
          const r = cropRect(source.width, source.height, selection)
          const scale = size * .72 / r.edge
          ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
          ctx.clearRect(0, 0, size, size)
          ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(source.bitmap, size / 2 - r.cx * scale, size / 2 - r.cy * scale,
            source.width * scale, source.height * scale)
          const small = preview.current.getContext('2d')
          small.clearRect(0, 0, 64, 64); small.imageSmoothingQuality = 'high'
          small.drawImage(source.bitmap, r.x, r.y, r.edge, r.edge, 0, 0, 64, 64)
        }
        draw()
        const observer = new ResizeObserver(draw); observer.observe(root)
        return () => observer.disconnect()
      }, [source, selection])

      return h('dialog', { ref: dialog, className: 'dsh-account-identity__cropDialog',
        style: limits, 'aria-label': t('cropTitle'), 'aria-describedby': 'account-identity-crop-help',
        onKeyDown: (event) => {
          event.stopPropagation()
          if (composition.current?.guards(event)) { if (event.key === 'Escape') event.preventDefault(); return }
          if (event.key === 'Escape') {
            event.preventDefault(); if (!busy) onCancel(); return
          }
          if (event.target !== stage.current || busy || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return
          event.preventDefault()
          const distance = (stage.current?.getBoundingClientRect().width || 0) * (event.shiftKey ? .08 : .02)
          move(event.key === 'ArrowLeft' ? -distance : event.key === 'ArrowRight' ? distance : 0,
            event.key === 'ArrowUp' ? -distance : event.key === 'ArrowDown' ? distance : 0)
        },
        onCancel: (event) => { event.preventDefault(); if (!busy) onCancel() },
        onClose: () => { if (!busy) onCancel() },
        onPointerDown: (event) => {
          if (event.target !== event.currentTarget || busy) return
          const box = event.currentTarget.getBoundingClientRect()
          if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onCancel()
        },
      },
        h('h3', { className: 'dsh-account-identity__dialogTitle' }, t('cropTitle')),
        h('p', { id: 'account-identity-crop-help', className: 'dsh-account-identity__cropHelp' }, t('cropHelp')),
        h('div', { ref: stage, className: 'dsh-account-identity__cropStage', tabIndex: 0,
          role: 'group', 'aria-label': t('cropPosition'),
          onPointerDown: (event) => {
            if (busy || (event.pointerType === 'mouse' && event.button !== 0) || drag.current) return
            event.preventDefault(); event.currentTarget.focus({ preventScroll: true })
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
          },
          onPointerMove: (event) => {
            const previous = drag.current
            if (!previous || previous.id !== event.pointerId || busy) return
            move(event.clientX - previous.x, event.clientY - previous.y)
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
          },
          onPointerUp: () => { drag.current = null },
          onPointerCancel: () => { drag.current = null },
          onLostPointerCapture: () => { drag.current = null },
        }, h('canvas', { ref: canvas, 'aria-hidden': true }),
          h('div', { className: 'dsh-account-identity__cropWindow', 'aria-hidden': true })),
        h('div', { className: 'dsh-account-identity__cropControls' },
          h('label', { className: 'dsh-account-identity__cropZoom' },
            h('span', null, t('cropZoom')),
            h('input', { type: 'range', min: 1, max: 4, step: .01, value: rect.zoom, disabled: busy,
              'aria-label': t('cropZoom'), 'aria-valuetext': Math.round(rect.zoom * 100) + '%',
              onChange: (event) => setZoom(Number(event.target.value)) })),
          h('canvas', { ref: preview, width: 64, height: 64, role: 'img',
            'aria-label': t('cropPreview'), className: 'dsh-account-identity__cropPreview' })),
        error && h('div', { role: 'alert', className: 'dsh-account-identity__error' }, error),
        h('div', { className: 'dsh-account-identity__dialogActions' },
          h('button', { type: 'button', className: 'dsh-account-identity__button', disabled: busy,
            onClick: () => setSelection(initial()) }, t('cropReset')),
          h('button', { type: 'button', className: 'dsh-account-identity__button', disabled: busy,
            onClick: onCancel }, t('cancel')),
          h('button', { type: 'button', className: 'dsh-account-identity__button dsh-account-identity__buttonPrimary', disabled: busy,
            onClick: () => onConfirm(selection) }, busy ? t('cropSaving') : t('cropConfirm'))))
    }

    /** Independent surfaces only withdraw their own content. No resource lives in a module factory. */
    function createOverlayStore() {
      let value = null
      const cell = createCell(() => value)
      return {
        observable: cell.observable,
        show(owner, content) {
          if (content === null && value?.owner !== owner) return
          value = content === null ? null : { owner, content }; cell.publish()
        },
        clear(owner) { if (value?.owner === owner) { value = null; cell.publish() } },
      }
    }


    // DSH owns the launcher and its portal. Avoid private React state, generated
    // class names and extra account requests. Unknown surfaces stay untouched.
    const TRIGGER = 'button[aria-haspopup="menu"][data-signed-out="false"]'
    const NAME = 'data-dsh-identity-label'
    const IMAGE = 'data-dsh-identity-picture'
    const HEADER = '.dsh-claude-account-inject .dsh-claude-account-popover-name'
    const decoration = `
      [data-dsh-identity-label] { font-size:0!important }
      [data-dsh-identity-label]::before {
        content:attr(data-dsh-identity-label)!important; font-size:var(--identity-text-size);
        color:inherit; font-weight:inherit; white-space:inherit; pointer-events:none;
      }
      [data-dsh-identity-picture] {
        background:var(--identity-image) center/cover no-repeat!important;
        overflow:hidden; border-radius:50%;
      }
      [data-dsh-identity-picture] > img, [data-dsh-identity-picture] > svg {
        visibility:hidden!important;
      }
      [data-dsh-identity-picture]::before, [data-dsh-identity-picture]::after {
        content:none!important;
      }
    `

    // In 0.3 DSH anchors portaled menus to a named wrapper. Never treat an
    // unrelated menu, dialog or the whole sidebar as the account popup.
    function popupFor(button) {
      if (button.getAttribute('aria-expanded') !== 'true') return null
      const id = button.getAttribute('aria-controls')
      const linked = id && document.getElementById(id)
      if (linked && linked.matches('[role="menu"]')) return linked
      const key = button.parentElement?.style.getPropertyValue('anchor-name')
      if (key) {
        for (const menu of document.querySelectorAll('[role="menu"]')) {
          if (menu.style.getPropertyValue('position-anchor') === key) return menu
        }
      }
      if (button.hasAttribute('data-dsh-claude-account-host-row')) {
        const themed = document.querySelectorAll('[role="menu"][data-dsh-claude-account-menu]')
        if (themed.length === 1) return themed[0]
      }
      return null
    }

    function bindHover(button) {
      let opening, closing, pointer = false, keyboard = false
      const life = new AbortController()
      const listen = (target, type, fn) => target.addEventListener(type, fn, { capture: true, signal: life.signal })
      const expanded = () => button.getAttribute('aria-expanded') === 'true'
      function inside(node) {
        return node instanceof Node && (button.contains(node) || !!popupFor(button)?.contains(node))
      }
      function cancel() { clearTimeout(opening); clearTimeout(closing) }
      function leave() {
        cancel()
        closing = setTimeout(() => {
          if (!pointer || keyboard || !button.isConnected) return
          const popup = popupFor(button)
          if (button.matches(':hover') || popup?.matches(':hover')) return
          pointer = false
          if (!expanded() || !popup || document.querySelector('dialog[open], [aria-modal="true"]')) return
          // Escape goes to the host's own focused menu and invokes its normal
          // close path even when the skin intercepts clicks on an open row.
          popup.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        }, 210)
      }
      listen(button, 'pointerenter', event => {
        if (event.pointerType !== 'mouse' || event.buttons || !button.matches(TRIGGER)) return
        cancel()
        if (expanded() && keyboard) return
        keyboard = false
        pointer = true
        opening = setTimeout(() => {
          if (button.isConnected && button.matches(TRIGGER + ':hover') && !expanded()
            && !document.querySelector('dialog[open], [aria-modal="true"], [role="menu"]:not([aria-hidden="true"])')) button.click()
        }, 225)
      })
      listen(document, 'pointerout', event => {
        if (pointer && inside(event.target) && !inside(event.relatedTarget)) leave()
      })
      listen(document, 'pointerover', event => {
        if (pointer && inside(event.target)) clearTimeout(closing)
      })
      listen(document, 'pointerdown', event => {
        cancel()
        if (!inside(event.target)) pointer = false
      })
      listen(document, 'keydown', event => {
        if (inside(event.target)) { keyboard = true; pointer = false; cancel() }
      })
      listen(window, 'blur', leave)
      return () => { cancel(); life.abort() }
    }

    function installIdentity(form) {
      if (typeof document === 'undefined') return
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-account-identity'
      style.textContent = decoration
      document.head.append(style)
      const bindings = new Map(), marks = new Set()
      const clear = node => {
        node.removeAttribute(NAME)
        node.removeAttribute(IMAGE)
        node.style.removeProperty('--identity-image')
        node.style.removeProperty('--identity-text-size')
        marks.delete(node)
      }
      let raf = 0
      function refresh() {
        raf = 0
        const settings = readSettings(form)
        const rows = hasOverride(settings) ? [...document.querySelectorAll(TRIGGER)] : []
        const keep = new Set()
        const name = settings.displayName.trim()
        const picture = settings.avatarDataUrl
        function label(node) {
          if (!node || !name) return
          if (!node.hasAttribute(NAME)) {
            node.style.setProperty('--identity-text-size', getComputedStyle(node).fontSize)
          }
          if (node.getAttribute(NAME) !== name) node.setAttribute(NAME, name)
          keep.add(node)
        }
        for (const [node, stop] of bindings) {
          if (!rows.includes(node)) { stop(); bindings.delete(node) }
        }
        for (const row of rows) {
          if (!bindings.has(row)) bindings.set(row, bindHover(row))
          const avatar = row.querySelector(':scope > [data-avatar-status]') ||
            row.querySelector(':scope > span:first-child:has(> img, > svg)')
          if (avatar) {
            const text = avatar.nextElementSibling
            if (text?.matches('span') && row.dataset.collapsed !== 'true') label(text)
            if (/^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(picture)) {
              const value = 'url("' + picture + '")'
              if (avatar.style.getPropertyValue('--identity-image') !== value) avatar.style.setProperty('--identity-image', value)
              if (!avatar.hasAttribute(IMAGE)) avatar.setAttribute(IMAGE, '')
              keep.add(avatar)
            }
          }
          const popup = popupFor(row)
          if (popup) label(popup.querySelector(HEADER))
        }
        for (const n of marks) if (!keep.has(n)) clear(n)
        for (const n of keep) marks.add(n)
      }
      const enqueue = () => { if (!raf) raf = requestAnimationFrame(refresh) }
      const interest = TRIGGER + ', [role="menu"], .dsh-claude-account-inject, .dsh-claude-account-popover-name'
      const observer = new MutationObserver(records => {
        for (const r of records) {
          if (bindings.has(r.target) || r.target.closest?.(TRIGGER) || r.target.matches?.(TRIGGER)) return enqueue()
          if (r.type !== 'childList') continue
          for (const node of [...r.addedNodes, ...r.removedNodes]) {
            if (node.nodeType === 1 && (node.matches(interest) || node.querySelector(interest))) return enqueue()
          }
        }
      })
      observer.observe(document.documentElement, { subtree:true, childList:true, attributes:true,
        attributeFilter:['data-signed-out', 'data-collapsed', 'data-avatar-status', 'aria-expanded'] })
      const unsub = form.subscribe(enqueue)
      refresh()
      return () => {
        observer.disconnect(); unsub(); cancelAnimationFrame(raf)
        for (const stop of bindings.values()) stop()
        for (const node of marks) clear(node)
        style.remove()
      }
    }

    // Older builds borrowed the Claude Style username. Retire only a proven
    // old write, never overwrite an independent edit or borrow the field again.
    function retireLegacyName(ctx, form) {
      const themes = new Map(['ui-skin-claude-style', 'dsh-claude-style'].map(id => [id, ctx.configForms.get(id)]))
      let running = false, stopped = false
      async function restore() {
        if (stopped || running) return
        const saved = form.getSnapshot()?.value?.themeNameState
        if (!saved) return
        running = true
        try {
          const receipt = JSON.parse(saved)
          const target = themes.get(receipt?.entryId)
          const theme = target?.getSnapshot()
          if (theme?.status !== 'ready' || receipt.version !== 1 || typeof receipt.original !== 'string'
            || typeof receipt.applied !== 'string' || !receipt.applied) return
          const current = theme.value?.username || ''
          if (current === receipt.applied && current !== receipt.original) {
            if (!(await target.set('username', receipt.original))) return
          }
          if (!stopped && form.getSnapshot()?.value?.themeNameState === saved) await form.unset('themeNameState')
        } catch { /* Retain the receipt on refusal or an unknown version. */ }
        finally { running = false }
      }
      const stops = [form, ...themes.values()].map(source => source.subscribe(restore))
      void restore()
      return () => { stopped = true; for (const stop of stops) stop() }
    }

    function apply(ctx) {
      ctx.effect(
        () => ctx.locale.register('account-identity', { zh: ZH, en: EN }),
        'account-identity: dictionaries',
      )
      const t = ctx.locale.bind('account-identity')

      const form = ctx.configForms.get(ENTRY_ID)

      const cropOverlays = createOverlayStore()
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay', id: 'account-identity-crop', locale: 'account-identity',
        inject: () => ({ hooks: { overlay: cropOverlays.observable } }),
      }, AccountOverlay))

      // ---- configured identity -------------------------------------------
      const settingsCell = createCell(() => readSettings(form))
      ctx.effect(
        () => form.subscribe(settingsCell.publish),
        'account-identity: settings subscription',
      )

      ctx.effect(() => installIdentity(form), 'account-identity: native account display')
      ctx.effect(() => retireLegacyName(ctx, form), 'account-identity: release legacy name')

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'account-identity',
        order: 45,
        label: () => t('pageTitle'),
        locale: 'account-identity',
        inject: () => ({
          hooks: { identity: settingsCell.observable },
          // `set`/`unset` resolve to whether the Host accepted the write; a
          // refusal is a normal outcome rather than a thrown error, so it is
          // turned into a rejection here for every caller to report.
          save: async (field, value) => {
            if (!(await form.set(field, value))) throw new Error('account-identity: write refused')
          },
          reset: async () => {
            if (!(await form.unset('displayName'))) throw new Error('account-identity: write refused')
            if (!(await form.unset('avatarDataUrl'))) throw new Error('account-identity: write refused')
          },
          loadAvatar, encodeAvatar, cropOverlays,
          maxBytes: MAX_SOURCE_BYTES,
        }),
      }, IdentityPage))
    }

    // ---- components --------------------------------------------------------

    /**
     * Stylesheet element. A packaged bundle cannot load a stylesheet module, so
     * the CSS ships as an element rendered by each surface that needs it.
     * @returns the style element.
     */
    function StyleSheet() {
      return h('style', { 'data-plugin': 'dsh-account-identity' }, CSS)
    }

    /** Plugin-owned popup. Its DOM is mounted only by the public shell.overlay slot. */
    function AccountOverlay({ useOverlay }) {
      const value = useOverlay((snapshot) => snapshot)
      if (value === null) return null
      return h(React.Fragment, null, h(StyleSheet), value.content)
    }

    function isComposing(event) {
      return event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229
    }

    /** Match the host's composition lifetime, including the trailing closing key. */
    function observeComposition(target) {
      let active = false, trailing = false
      const start = () => { active = true; trailing = false }
      const end = () => { active = false; trailing = true }
      const release = () => { trailing = false }
      const blur = () => { active = false; trailing = false }
      target.addEventListener('compositionstart', start, true)
      target.addEventListener('compositionend', end, true)
      target.addEventListener('keyup', release, true)
      target.defaultView?.addEventListener('blur', blur)
      return {
        guards(event) { const result = active || trailing || isComposing(event); trailing = false; return result },
        dispose() {
          target.removeEventListener('compositionstart', start, true)
          target.removeEventListener('compositionend', end, true)
          target.removeEventListener('keyup', release, true)
          target.defaultView?.removeEventListener('blur', blur)
        },
      }
    }

    /** All focusable controls, including controls inserted by the crop dialog. */
    function focusableIn(root) {
      return [...root.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')]
        .filter((node) => !node.disabled && node.getAttribute('aria-disabled') !== 'true'
          && node.tabIndex >= 0 && !node.closest('[hidden], [inert], [aria-hidden="true"]')
          && node.getClientRects().length > 0)
    }

    /**
     * Fallback account glyph, matching the shipped icon seat.
     * @returns the glyph.
     */
    function AccountGlyph() {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 16,
        height: 16,
        'aria-hidden': true,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        style: { flex: 'none' },
      },
        h('circle', { cx: 8, cy: 5.2, r: 2.6 }),
        h('path', { d: 'M3 13.2c0-2.7 2.2-4.6 5-4.6s5 1.9 5 4.6' }),
      )
    }

    /**
     * The account identity page: enable switch, display name, and picture.
     * @param props - identity, the write callbacks, and the encoder.
     * @returns the settings page.
     */
    function IdentityPage({ useIdentity, save, reset, loadAvatar, encodeAvatar, cropOverlays, maxBytes, t }) {
      const identity = useIdentity((value) => value)
      const nameState = useState(identity.displayName)
      const name = nameState[0]
      const setName = nameState[1]
      const busyState = useState(false)
      const busy = busyState[0]
      const setBusy = busyState[1]
      const errorState = useState(undefined)
      const error = errorState[0]
      const setError = errorState[1]
      const fileInput = useRef(null), chooseButton = useRef(null)
      const cropOwner = useRef({}), sourceRef = useRef(null), generation = useRef(0)
      const savingCrop = useRef(false), mounted = useRef(true), focusAfterCrop = useRef(false)
      const [cropSource, setCropSource] = useState(null)
      const [cropError, setCropError] = useState(undefined)
      const closeCrop = () => {
        focusAfterCrop.current = true
        generation.current += 1
        sourceRef.current?.bitmap.close(); sourceRef.current = null
        setCropSource(null); setCropError(undefined)
        cropOverlays.clear(cropOwner.current)
      }
      const cancelCrop = () => { if (!savingCrop.current) closeCrop() }
      useEffect(() => {
        mounted.current = true
        return () => {
          mounted.current = false
          generation.current += 1; sourceRef.current?.bitmap.close(); sourceRef.current = null
          cropOverlays.clear(cropOwner.current)
        }
      }, [cropOverlays])

      useEffect(() => {
        setName(identity.displayName)
      }, [identity.displayName])

      const commitName = async () => {
        const next = name.trim()
        if (next === identity.displayName) return
        setBusy(true)
        setError(undefined)
        try {
          await save('displayName', next)
        } catch (cause) {
          setError(t('saveFailed'))
        } finally {
          setBusy(false)
        }
      }

      const pickFile = async (event) => {
        const file = event.target.files && event.target.files[0]
        event.target.value = ''
        if (!file) return
        const token = ++generation.current
        if (file.size > maxBytes) { setBusy(false); setError(t('avatarTooLarge')); return }
        setBusy(true); setError(undefined)
        try {
          const source = await loadAvatar(file)
          if (token !== generation.current) { source.bitmap.close(); return }
          sourceRef.current?.bitmap.close(); sourceRef.current = source
          setCropError(undefined); setCropSource(source)
        } catch (cause) {
          if (token === generation.current) setError(t('avatarInvalid'))
        } finally {
          if (token === generation.current) setBusy(false)
        }
      }
      const confirmCrop = async (selection) => {
        if (!sourceRef.current || busy || savingCrop.current) return
        savingCrop.current = true
        const token = generation.current, source = sourceRef.current
        setBusy(true); setCropError(undefined)
        try {
          const dataUrl = encodeAvatar(source, selection)
          await save('avatarDataUrl', dataUrl)
          if (token === generation.current) closeCrop()
        } catch (cause) {
          if (token === generation.current) setCropError(t('saveFailed'))
        } finally {
          // Successful close advances the generation; this page still needs its controls restored.
          savingCrop.current = false
          if (mounted.current && (sourceRef.current === null || token === generation.current)) setBusy(false)
        }
      }
      useEffect(() => {
        if (cropSource === null) { cropOverlays.clear(cropOwner.current); return }
        cropOverlays.show(cropOwner.current, h(AvatarCropDialog, { source: cropSource, busy, error: cropError,
          onCancel: cancelCrop, onConfirm: confirmCrop, returnFocus: chooseButton, t }))
      }, [cropSource, busy, cropError, cropOverlays, t])
      useEffect(() => {
        if (!focusAfterCrop.current || busy || cropSource !== null) return
        // A save can unmount the external overlay before the page's busy flag
        // commits, and the host may restore its selected navigation item. Wait
        // for the completed frame; never take focus from a new input or modal.
        const frame = requestAnimationFrame(() => {
          focusAfterCrop.current = false
          const target = chooseButton.current, active = document.activeElement
          const selectedNavigation = active instanceof HTMLElement && active.getAttribute('aria-current') === 'true'
            && target?.closest('[role="dialog"],dialog')?.contains(active)
          if (target?.isConnected && !target.disabled &&
              (active === document.body || active === target || selectedNavigation))
            target.focus({ preventScroll: true })
        })
        return () => cancelAnimationFrame(frame)
      }, [busy, cropSource])

      const clearPicture = async () => {
        setBusy(true)
        setError(undefined)
        try {
          await save('avatarDataUrl', '')
        } catch (cause) {
          setError(t('saveFailed'))
        } finally {
          setBusy(false)
        }
      }

      const resetAll = async () => {
        setBusy(true)
        setError(undefined)
        try {
          await reset()
          setName('')
        } catch (cause) {
          setError(t('saveFailed'))
        } finally {
          setBusy(false)
        }
      }

      const custom = identity.avatarDataUrl !== ''

      const toggleEnabled = async () => {
        setBusy(true)
        setError(undefined)
        try {
          await save('enabled', !identity.enabled)
        } catch (cause) {
          setError(t('saveFailed'))
        } finally {
          setBusy(false)
        }
      }

      return h('div', { className: 'dsh-account-identity__page' },
        h(StyleSheet),
        h('div', { className: 'dsh-account-identity__header' },
          h('div', { className: 'dsh-account-identity__headerCopy' },
            h('h2', { className: 'dsh-account-identity__title' }, t('pageTitle')),
            h('p', { className: 'dsh-account-identity__subtitle' }, t('pageDescription')),
          ),
          h('button', {
            type: 'button',
            role: 'switch',
            'aria-checked': identity.enabled,
            'aria-label': t('enabledLabel'),
            className: 'dsh-account-identity__switch',
            'data-on': identity.enabled,
            disabled: busy,
            onClick: toggleEnabled,
          },
            h('span', { className: 'dsh-account-identity__switchTrack' },
              h('span', { className: 'dsh-account-identity__switchThumb' }),
            ),
            h('span', { className: 'dsh-account-identity__switchText' },
              identity.enabled ? t('enabledOn') : t('enabledOff')),
          ),
        ),
        h('p', { className: 'dsh-account-identity__hint' }, t('enabledHint')),
        !identity.enabled && h('div', { className: 'dsh-account-identity__paused' }, t('pausedNotice')),
        h('div', {
          className: 'dsh-account-identity__body',
          'data-disabled': !identity.enabled,
        },
          h('div', { className: 'dsh-account-identity__field' },
            h('span', { className: 'dsh-account-identity__fieldLabel' }, t('nameLabel')),
            h('input', {
              type: 'text',
              className: 'dsh-account-identity__input',
              value: name,
              maxLength: NAME_LIMIT,
              placeholder: t('namePlaceholder'),
              disabled: busy,
              onChange: (event) => setName(event.target.value),
              onBlur: commitName,
              onKeyDown: (event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              },
            }),
          ),
          h('div', { className: 'dsh-account-identity__field' },
            h('span', { className: 'dsh-account-identity__fieldLabel' }, t('avatarLabel')),
            h('div', { className: 'dsh-account-identity__avatars' },
              h('span', { className: 'dsh-account-identity__preview' },
                custom
                  ? h('img', { className: 'dsh-account-identity__picture', src: identity.avatarDataUrl, alt: '' })
                  : h(AccountGlyph),
              ),
              h('button', {
                ref: chooseButton,
                type: 'button',
                className: 'dsh-account-identity__button',
                disabled: busy,
                onClick: () => {
                  if (fileInput.current !== null) fileInput.current.click()
                },
              }, t('avatarChoose')),
              h('input', {
                ref: fileInput,
                type: 'file',
                accept: 'image/*',
                style: { display: 'none' },
                onChange: pickFile,
              }),
              custom && h('button', {
                type: 'button',
                className: 'dsh-account-identity__button dsh-account-identity__buttonQuiet',
                disabled: busy,
                onClick: clearPicture,
              }, t('avatarRemove')),
            ),
          ),
          error !== undefined && h('div', { className: 'dsh-account-identity__error' }, error),
          (identity.displayName !== '' || custom) && h('button', {
            type: 'button',
            className: 'dsh-account-identity__button dsh-account-identity__buttonQuiet',
            disabled: busy,
            onClick: resetAll,
          }, t('reset')),
        ),
      )
    }

    /** Stylesheet using only host theme tokens. */
    const CSS = [
      '.dsh-account-identity__cropDialog{box-sizing:border-box;width:440px;max-width:calc(100% - 32px);max-height:calc(100% - 32px);padding:20px;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;corner-shape:round;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);overflow:auto;overscroll-behavior:contain;font:inherit}',
      '.dsh-account-identity__cropDialog:not([open]){display:none}',
      '.dsh-account-identity__cropDialog::backdrop{background:var(--dsw-alias-bg-mask-1)}',
      '.dsh-account-identity__cropDialog h3{margin:0}',
      '.dsh-account-identity__cropHelp{margin:8px 0 16px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.dsh-account-identity__cropStage{box-sizing:border-box;position:relative;width:100%;max-width:var(--dsh-account-identity-crop-edge,320px);aspect-ratio:1;margin:0 auto;overflow:hidden;touch-action:none;user-select:none;cursor:grab;background:var(--dsw-alias-bg-layer-1);border-radius:12px;corner-shape:round}',
      '.dsh-account-identity__cropStage:active{cursor:grabbing}',
      '.dsh-account-identity__cropStage:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:3px}',
      '.dsh-account-identity__cropStage canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}',
      '.dsh-account-identity__cropWindow{box-sizing:border-box;position:absolute;inset:14%;border:2px solid var(--dsw-alias-label-primary-foreground);border-radius:50%;corner-shape:round;box-shadow:0 0 0 999px var(--dsw-alias-bg-mask-1);pointer-events:none}',
      '.dsh-account-identity__cropControls{display:flex;align-items:center;gap:16px;margin-top:16px}',
      '.dsh-account-identity__cropZoom{display:flex;align-items:center;gap:12px;flex:1;min-width:0;color:var(--dsw-alias-label-secondary);font-size:13px}',
      '.dsh-account-identity__cropZoom input{flex:1;min-width:0;accent-color:var(--dsw-alias-state-business-primary)}',
      '.dsh-account-identity__cropPreview{width:48px;height:48px;flex:none;border-radius:50%;corner-shape:round;object-fit:cover;background:var(--dsw-alias-bg-layer-1)}',
      '.dsh-account-identity__cropDialog .dsh-account-identity__dialogActions{flex-wrap:wrap}',
      '.dsh-account-identity__switch:focus-visible,.dsh-account-identity__button:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}',
      '.dsh-account-identity__picture{width:100%;height:100%;border-radius:50%;corner-shape:round;object-fit:cover;display:block}',
      '.dsh-account-identity__page{display:flex;flex-direction:column;gap:14px;padding:4px 0 16px;max-width:640px}',
      '.dsh-account-identity__header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}',
      '.dsh-account-identity__headerCopy{min-width:0}',
      '.dsh-account-identity__title{margin:0;color:var(--dsw-alias-label-primary);font-size:16px;line-height:24px;font-weight:600}',
      '.dsh-account-identity__subtitle{margin:4px 0 0;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:20px}',
      '.dsh-account-identity__hint{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}',
      '.dsh-account-identity__paused{box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.dsh-account-identity__body{display:flex;flex-direction:column;gap:14px;max-width:360px}',
      '.dsh-account-identity__body[data-disabled=true]{opacity:.55}',
      '.dsh-account-identity__switch{display:inline-flex;align-items:center;gap:8px;flex:none;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}',
      '.dsh-account-identity__switch:disabled{opacity:.5;cursor:default}',
      '.dsh-account-identity__switchTrack{position:relative;display:block;box-sizing:border-box;width:36px;height:20px;flex:none;border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-layer-3);transition:background-color .15s ease}',
      '.dsh-account-identity__switch[data-on=true] .dsh-account-identity__switchTrack{background:var(--dsw-alias-state-business-primary)}',
      '.dsh-account-identity__switchThumb{box-sizing:border-box;position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-label-primary-foreground);border:1px solid var(--dsw-alias-border-l2);transition:transform .15s ease}',
      '.dsh-account-identity__switch[data-on=true] .dsh-account-identity__switchThumb{transform:translateX(16px)}',
      '.dsh-account-identity__switchText{white-space:nowrap}',
      '.dsh-account-identity__field{display:flex;flex-direction:column;gap:6px}',
      '.dsh-account-identity__fieldLabel{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:16px}',
      '.dsh-account-identity__input{box-sizing:border-box;width:100%;height:32px;padding:0 8px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}',
      '.dsh-account-identity__input:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}',
      '.dsh-account-identity__avatars{display:flex;align-items:center;gap:8px}',
      '.dsh-account-identity__preview{width:32px;height:32px;flex:none;border-radius:50%;corner-shape:round;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-tertiary);display:flex;align-items:center;justify-content:center;overflow:hidden}',
      '.dsh-account-identity__button{box-sizing:border-box;height:28px;padding:0 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}',
      '.dsh-account-identity__button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsh-account-identity__button:disabled{opacity:.5;cursor:default}',
      '.dsh-account-identity__buttonPrimary{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}',
      '.dsh-account-identity__buttonQuiet{border-color:transparent;background:transparent;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-account-identity__error{color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:16px}',
      '.dsh-account-identity__dialogActions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}',
    ].join('\n')

    /** Chinese copy for the settings page and crop dialog. */
    const ZH = {
      cropTitle: '调整头像',
      cropHelp: '拖动图片或使用方向键调整位置，使用滑块缩放。圆框内即为头像显示区域。',
      cropPosition: '头像选区；使用方向键移动图片，按住 Shift 加快移动',
      cropZoom: '缩放',
      cropPreview: '头像预览',
      cropReset: '重置选区',
      cropConfirm: '使用此头像',
      cropSaving: '保存中…',
      cancel: '取消',
      rowTitle: '账号身份',
      rowDescription: '自定义侧边栏账号菜单中显示的昵称与头像。',
      pageTitle: '账号身份',
      pageDescription: '用自定义昵称与头像替换侧边栏账号菜单中的 DeepSeek 账号信息。',
      enabledLabel: '启用自定义账号身份',
      enabledOn: '已启用',
      enabledOff: '已暂停',
      enabledHint: '暂停后立即恢复显示 DeepSeek 账号原本的昵称与头像，已保存的内容不会删除。',
      pausedNotice: '当前已暂停，侧边栏显示的是 DeepSeek 账号原本的昵称与头像。',
      nameLabel: '显示名称',
      namePlaceholder: '留空则使用账号名',
      avatarLabel: '头像',
      avatarChoose: '选择图片',
      avatarRemove: '移除',
      avatarInvalid: '该文件无法作为图片读取。',
      avatarTooLarge: '图片过大（上限 8 MB）。',
      saveFailed: '保存失败，请重试。',
      reset: '恢复账号名称与头像',
    }

    /** English copy for the settings page and crop dialog. */
    const EN = {
      cropTitle: 'Adjust avatar',
      cropHelp: 'Drag the image or use arrow keys to reposition. Use the slider to zoom. The circle previews your avatar.',
      cropPosition: 'Avatar crop; arrow keys move the image, Shift moves faster',
      cropZoom: 'Zoom',
      cropPreview: 'Avatar preview',
      cropReset: 'Reset crop',
      cropConfirm: 'Use avatar',
      cropSaving: 'Saving…',
      cancel: 'Cancel',
      rowTitle: 'Account identity',
      rowDescription: 'Customize the name and picture shown in the sidebar account menu.',
      pageTitle: 'Account identity',
      pageDescription: "Replace the DeepSeek account name and picture in the sidebar account menu with your own.",
      enabledLabel: 'Enable custom account identity',
      enabledOn: 'On',
      enabledOff: 'Paused',
      enabledHint: 'Pausing shows the DeepSeek account name and picture again right away. Saved values are kept.',
      pausedNotice: 'Paused. The sidebar shows the DeepSeek account name and picture.',
      nameLabel: 'Display name',
      namePlaceholder: 'Leave empty to use your account name',
      avatarLabel: 'Avatar',
      avatarChoose: 'Choose image',
      avatarRemove: 'Remove',
      avatarInvalid: 'That file could not be read as an image.',
      avatarTooLarge: 'That image is too large (limit 8 MB).',
      saveFailed: 'Could not save. Try again.',
      reset: 'Use account name and picture',
    }

    module.exports = { apply, inject }
    return module.exports
  },
})

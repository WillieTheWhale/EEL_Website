// EEL - Experimental Engineering Lab
// Golden Ratio Cybercore System with Radial Panel Layout

const PHI = 1.618033988749;
const PHI_INV = 0.618033988749;

// Mobile portrait CSS hides the drone canvas and circuit network completely.
// Keep their state available for orientation changes, but do not spend every
// frame rendering elements that cannot contribute a pixel to the page.
const _initialTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const _initialNarrowViewport = window.innerWidth <= 768;
const _initialMobileDevice =
    (_initialTouchDevice && window.matchMedia('(pointer: coarse)').matches &&
        window.matchMedia('(hover: none)').matches) ||
    (_initialTouchDevice && _initialNarrowViewport);

const RuntimeVisibility = {
    // Match MobileHandler's existing device test synchronously so hidden work
    // never starts during the handler's short initialization delay.
    mobilePortrait: _initialMobileDevice && window.innerHeight > window.innerWidth,

    setMobilePortrait: function(isMobilePortrait) {
        const wasHidden = this.mobilePortrait;
        this.mobilePortrait = isMobilePortrait;

        // The circuit network is skipped during an initial mobile-portrait
        // load. Create it lazily if an orientation change makes it visible.
        if (wasHidden && !isMobilePortrait &&
            radialPanelPhysics && radialPanelPhysics.initialized &&
            !CircuitGridMatrix.initialized) {
            TetherSystem.init();
            TetherSystem.update();
        }

        if (wasHidden !== isMobilePortrait) startVisualRuntime();
    }
};

window.EELRuntime = RuntimeVisibility;

// ============================================
// AMBIENT RENDERER HOST
// ============================================
// Feeds the pre-rendered background engine (ambient.js) with the geometry,
// colours and keyframes it needs. Everything is read from the live CSS, so
// styles.css stays the single source of truth for how the scene looks.

const AmbientHost = {
    engine: null,          // engine instance when running on this thread
    worker: null,          // worker running the engine, when supported
  
    mode: 'off',           // 'worker' | 'main' | 'off'
    nebulaCanvas: null,
    glowCanvas: null,
    droneCanvas: null,
    gearCanvases: [],
    droneState: 'idle',    // idle | loading | ready | failed
   
    _probe: null,
    _resizeTimer: 0,
    _mobilePortrait: null,
    _statsResolvers: [],

    supported: function() {
        return typeof window.EELAmbient !== 'undefined' && !!document.createElement('canvas').getContext;
    },

    testMode: function() {
        return !!window.__EEL_TEST__ || /[?&]ambient=main\b/.test(location.search);
    },

    init: function() {
        if (this.mode !== 'off' || !this.supported()) return;

        const nebula = document.querySelector('.organic-nebula');
        if (nebula) {
            this.nebulaCanvas = document.createElement('canvas');
            this.nebulaCanvas.className = 'nebula-canvas';
            this.nebulaCanvas.setAttribute('aria-hidden', 'true');
            nebula.appendChild(this.nebulaCanvas);
        }
        const medallion = document.getElementById('centralMedallion');
        if (medallion) {
            this.glowCanvas = document.createElement('canvas');
            this.glowCanvas.className = 'medallion-shadow-canvas';
            this.glowCanvas.setAttribute('aria-hidden', 'true');
            // Painted after the glass so it stays out of the glass's
            // backdrop-filter input, like the box-shadow it replaces.
            medallion.appendChild(this.glowCanvas);
        }
       this.droneCanvas = document.getElementById('drone-canvas');
        this.createGearIcons(document.querySelectorAll('.panel-icon'));

        const canWorker = !this.testMode() &&
            typeof Worker !== 'undefined' &&
            typeof OffscreenCanvas !== 'undefined' &&
            typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function';

        const theme = document.body.getAttribute('data-theme') || 'light';
        const base = { type: 'init', theme: theme, mobilePortrait: RuntimeVisibility.mobilePortrait };

        if (canWorker) {
            try {
                const scriptEl = document.querySelector('script[src$="ambient.js"]');
                this.worker = new Worker(scriptEl ? scriptEl.src : 'ambient.js');
                const transfer = [];
                const off = (c) => { if (!c) return null; const o = c.transferControlToOffscreen(); transfer.push(o); return o; };
                const msg = Object.assign({}, base, {
                    mainTimeOrigin: performance.timeOrigin,
                   
                    canvases: {
                        nebula: off(this.nebulaCanvas),
                        glow: off(this.glowCanvas),
                        gears: this.gearCanvases.map(off),
                        drone: off(this.droneCanvas)
                    }
                });
                this.worker.onmessage = (e) => this.onEngineMessage(e.data);
                this.worker.onerror = () => this.fallbackToMain();
                this.worker.postMessage(msg, transfer);
                this.mode = 'worker';
                // If the worker never comes up, render on this thread instead.
                this._readyTimer = setTimeout(() => { if (!this._workerReady) this.fallbackToMain(); }, 4000);
            } catch (e) {
                console.warn('Ambient worker unavailable; rendering on the main thread.', e);
                this.worker = null;
            }
        }

        if (this.mode !== 'worker') this.startMainEngine();

        this.whenStylesReady(() => {
            this.configureNebula();
            this.configureGlow();
            this.configureGears();
        });
        // The medallion and panels are positioned/revealed asynchronously;
        // refresh the pixel alignment once layout has settled.
        window.addEventListener('load', () => setTimeout(() => this.configureLayout(), 50));

        window.addEventListener('themechange', (e) => {
            this.post({ type: 'theme', theme: e.detail.theme });
            this.configureNebula();
            this.configureGlow();
        });
        window.addEventListener('resize', () => {
            clearTimeout(this._resizeTimer);
            this._resizeTimer = setTimeout(() => {
                this.configureLayout();
                this.post({ type: 'drone', config: this.droneConfig() });
            }, 100);
        }, { passive: true });
        document.addEventListener('visibilitychange', () => {
            this.post({ type: 'visibility', hidden: document.hidden });
        });
    },

    startMainEngine: function() {
        this.engine = new window.EELAmbient.Engine({
                       onMessage: (m) => this.onEngineMessage(m)
        });
        this.engine.handle({
            type: 'init',
            theme: document.body.getAttribute('data-theme') || 'light',
            mobilePortrait: RuntimeVisibility.mobilePortrait,
            canvases: { nebula: this.nebulaCanvas, glow: this.glowCanvas, gears: this.gearCanvases, drone: this.droneCanvas }
        });
        this.mode = 'main';
    },

    // The worker failed (script error, or it never started): its canvases
    // cannot be taken back, so swap in fresh ones and render here.
    fallbackToMain: function() {
        if (this.mode !== 'worker' || this._fellBack) return;
        this._fellBack = true;
        console.warn('Ambient worker failed; rendering on the main thread.');
        clearTimeout(this._readyTimer);
        
        try { this.worker.terminate(); } catch (e) { /* already gone */ }
        this.worker = null;
        const swap = (c) => {
            if (!c || !c.parentNode) return c;
            const fresh = document.createElement('canvas');
            fresh.className = c.className;
            if (c.id) fresh.id = c.id;
            fresh.style.cssText = c.style.cssText;
            fresh.setAttribute('aria-hidden', 'true');
            c.parentNode.replaceChild(fresh, c);
            return fresh;
        };
        this.nebulaCanvas = swap(this.nebulaCanvas);
        this.glowCanvas = swap(this.glowCanvas);
        this.droneCanvas = swap(this.droneCanvas);
        this.gearCanvases = this.gearCanvases.map(swap);
       if (typeof _cachedDroneCanvas !== 'undefined') _cachedDroneCanvas = null;
        this.startMainEngine();
        if (this._bgPausedState) this.engine.handle({ type: 'bgPaused', paused: true, time: performance.now() });
        this.configureLayout();
        if (this.droneState !== 'idle') { this.droneState = 'loading'; this.post({ type: 'drone', config: this.droneConfig() }); }
        if (this._circuitPayload) {
            const canvas = swap(this._circuitCanvas);
            if (CircuitGridMatrix.canvas === this._circuitCanvas) CircuitGridMatrix.canvas = canvas;
            this.initCircuits(canvas, this._circuitPayload);
        }
        wakeScene();
    },

    configureLayout: function() {
        this.configureNebula();
        this.configureGlow();
        this.configureGears();
    },

        post: function(msg) {
        if (this.worker) this.worker.postMessage(msg);
        else if (this.engine) this.engine.handle(msg);
    },

    // Called every frame by the main scene loop.
    mainFrame: function(now) {
        if (this.engine) this.engine.frame(now);
    },

    onEngineMessage: function(msg) {
        if (msg.type === 'ready') {
            this._workerReady = true;
            clearTimeout(this._readyTimer);
            return;
        }
        if (msg.type === 'droneReady') {
            this.droneState = 'ready';
        } else if (msg.type === 'droneFailed') {
            this.droneState = 'failed';
            console.warn('The decorative drone could not load.', msg.message);
        } else if (msg.type === 'stats') {
            const r = this._statsResolvers.shift();
            if (r) r(msg.stats);
        }
    },

    initCircuits: function(canvas, payload) {
        this._circuitCanvas = canvas;
        this._circuitPayload = payload;
        const msg = {
            type: 'circuitsInit', size: payload.size, styles: payload.styles, time: payload.time,
            packets: payload.packets.map((p) => ({ conn: p.conn, progress: p.progress, speed: p.speed, direction: p.direction }))
        };
        if (this.worker) {
            msg.canvas = canvas.transferControlToOffscreen();
            msg.autoTick = true;
            this.worker.postMessage(msg, [msg.canvas]);
        } else if (this.engine) {
            msg.canvas = canvas;
            msg.autoTick = false;
            this.engine.handle(msg);
        }
    },

    // On the main thread the packets advance exactly when the old code
    // advanced them; in a worker the engine keeps that cadence itself.
    circuitTick: function(now) {
        if (!this.worker && this.engine) this.engine.handle({ type: 'circuitTick', time: now });
    },

    droneConfig: function() {
        return { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 };
    },

    startDrone: function() {
        if (this.mode === 'off') return;
        if (this.droneState === 'idle') this.droneState = 'loading';
        this.post({ type: 'drone', config: this.droneConfig() });
    },

   
    setMobilePortrait: function(value) {
        if (this._mobilePortrait === value) return;
        this._mobilePortrait = value;
        this.post({ type: 'mobilePortrait', value: value });
        clearTimeout(this._resizeTimer);
        this._resizeTimer = setTimeout(() => this.configureLayout(), 100);
    },

    setBgPaused: function(paused) {
        this._bgPausedState = paused;
        this.post({ type: 'bgPaused', paused: paused, time: performance.now() });
    },

    // Worker frame-time statistics (for performance testing).
    workerStats: function() {
        return new Promise((resolve) => {
            if (this.worker) { this._statsResolvers.push(resolve); this.worker.postMessage({ type: 'stats' }); }
            else if (this.engine) { const s = this.engine.stats; this.engine.stats = { frames: 0, busyMs: 0, maxMs: 0 }; resolve(s); }
            else resolve(null);
        });
    },

    dispose: function() {
        if (this.worker) this.worker.terminate();
        if (this.engine && this.engine.drone) this.engine.drone.dispose();
    },

    // styles.css is loaded asynchronously; wait until its rules apply.
    stylesReady: function() {
        const blob = document.querySelector('.nebula-blob');
        if (!blob) return true;
        const container = blob.parentNode;
        const had = container.classList.contains('eel-prerendered');
        if (had) container.classList.remove('eel-prerendered');
        const ready = /blur\(/.test(getComputedStyle(blob).filter);
        if (had) container.classList.add('eel-prerendered');
        return ready;
    },

    whenStylesReady: function(cb) {
        if (this.stylesReady()) { cb(); return; }
        const started = Date.now();
        const check = () => {
            if (this.stylesReady()) cb();
            else if (Date.now() - started < 15000) setTimeout(check, 30);
        };
        setTimeout(check, 30);
    },

    // ---- CSS reading helpers ------------------------------------------
    probe: function() {
        if (!this._probe) {
            const p = document.createElement('div');
            p.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:0;height:0;';
            document.body.appendChild(p);
            this._probe = p;
        }
        return this._probe;
    },

    lengthPx: function(expr) {
        const p = this.probe();
        p.style.marginLeft = expr;
        const v = parseFloat(getComputedStyle(p).marginLeft);
        p.style.marginLeft = '';
        return isFinite(v) ? v : 0;
    },

    splitTopLevel: function(str, sep) {
        const parts = [];
        let depth = 0, cur = '';
        for (let i = 0; i < str.length; i++) {
            const ch = str[i];
            if (ch === '(') depth++;
            else if (ch === ')') depth--;
            if (depth === 0 && (sep === ' ' ? /\s/.test(ch) : ch === sep)) {
                if (cur.trim()) parts.push(cur.trim());
                cur = '';
            } else {
                cur += ch;
            }
        }
        if (cur.trim()) parts.push(cur.trim());
        return parts;
    },

    parseColor: function(str) {
        const m = /rgba?\(([^)]+)\)/.exec(str);
        if (!m) return { r: 0, g: 0, b: 0, a: 0 };
        const v = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
        return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 };
    },

    parseRadialGradient: function(str) {
        const m = /radial-gradient\((.*)\)\s*$/.exec(str.trim());
        if (!m) return null;
        const parts = this.splitTopLevel(m[1], ',');
        let cx = 0.5, cy = 0.5;
        if (!/^(rgb|#|transparent)/.test(parts[0])) {
            const at = /at\s+([-\d.]+)%\s+([-\d.]+)%/.exec(parts[0]);
            if (at) { cx = parseFloat(at[1]) / 100; cy = parseFloat(at[2]) / 100; }
            parts.shift();
        }
        const stops = parts.map((p) => {
            const colorEnd = p.lastIndexOf(')') + 1;
            const color = this.parseColor(p.slice(0, colorEnd));
            const rest = p.slice(colorEnd).trim();
            color.pos = rest ? parseFloat(rest) / 100 : null;
            return color;
        });
        if (stops.length && stops[0].pos === null) stops[0].pos = 0;
        if (stops.length && stops[stops.length - 1].pos === null) stops[stops.length - 1].pos = 1;
        for (let i = 1; i < stops.length; i++) {
            if (stops[i].pos === null) {
                let j = i;
                while (stops[j].pos === null) j++;
                const a = stops[i - 1].pos, b = stops[j].pos;
                for (let k = i; k < j; k++) stops[k].pos = a + (b - a) * (k - i + 1) / (j - i + 1);
            }
            if (stops[i].pos < stops[i - 1].pos) stops[i].pos = stops[i - 1].pos;
        }
        return { cx: cx, cy: cy, stops: stops };
    },

    findKeyframes: function(name) {
        for (const sheet of Array.from(document.styleSheets)) {
            let rules;
            try { rules = sheet.cssRules; } catch (e) { continue; }
            if (!rules) continue;
            for (const rule of Array.from(rules)) {
                if (rule.type === CSSRule.KEYFRAMES_RULE && rule.name === name) return rule;
            }
        }
        return null;
    },

    // translate/scale/rotate keyframes -> [{offset, v:[tx, ty, scale, deg]}]
    transformKeyframes: function(name) {
        const rule = this.findKeyframes(name);
        if (!rule) return null;
        const frames = [];
        for (const kf of Array.from(rule.cssRules)) {
            const v = [0, 0, 1, 0];
            const text = kf.style.getPropertyValue('transform');
            const fnRe = /([a-zA-Z]+)\(/g;
            let m;
            while ((m = fnRe.exec(text))) {
                let depth = 1, i = fnRe.lastIndex;
                while (i < text.length && depth > 0) { if (text[i] === '(') depth++; else if (text[i] === ')') depth--; i++; }
                const args = this.splitTopLevel(text.slice(fnRe.lastIndex, i - 1), ',');
                fnRe.lastIndex = i;
                if (m[1] === 'translate') { v[0] = this.lengthPx(args[0]); v[1] = args[1] ? this.lengthPx(args[1]) : 0; }
                else if (m[1] === 'scale') v[2] = parseFloat(args[0]);
                else if (m[1] === 'rotate') v[3] = parseFloat(args[0]);
            }
            kf.keyText.split(',').forEach((k) => {
                k = k.trim();
                const off = k === 'from' ? 0 : k === 'to' ? 1 : parseFloat(k) / 100;
                frames.push({ offset: off, v: v.slice() });
            });
        }
        frames.sort((a, b) => a.offset - b.offset);
        return frames;
    },

    configureNebula: function() {
        if (!this.nebulaCanvas) return;
        const container = this.nebulaCanvas.parentNode;
        const W = container.clientWidth, H = container.clientHeight;
        if (!W || !H) return;

        // Read the original (un-overridden) blob styles.
        container.classList.remove('eel-prerendered');
        const blobs = [];
        container.querySelectorAll('.nebula-blob').forEach((el) => {
            const cs = getComputedStyle(el);
            const blur = /blur\(([\d.]+)px\)/.exec(cs.filter);
            const kf = this.transformKeyframes(cs.animationName);
            const grad = this.parseRadialGradient(cs.backgroundImage);
            if (!blur || !kf || !grad) return;
            blobs.push({
                left: parseFloat(cs.left), top: parseFloat(cs.top),
                width: parseFloat(cs.width), height: parseFloat(cs.height),
                sigma: parseFloat(blur[1]),
                opacity: parseFloat(cs.opacity),
                gradient: grad,
                anim: {
                    duration: parseFloat(cs.animationDuration) * (cs.animationDuration.indexOf('ms') > 0 ? 1 : 1000),
                    direction: cs.animationDirection,
                    easing: cs.animationTimingFunction,
                    keyframes: kf
                }
            });
        });
        container.classList.add('eel-prerendered');
        if (!blobs.length) return;

        const sigma = Math.min.apply(null, blobs.map((b) => b.sigma));
        const h = sigma / 8;
        const grid = { h: h, x0: -h, y0: -h, cols: Math.ceil(W / h) + 2, rows: Math.ceil(H / h) + 2 };
        const c = this.nebulaCanvas;
        c.style.left = grid.x0 + 'px';
        c.style.top = grid.y0 + 'px';
        c.style.width = (grid.cols * h) + 'px';
        c.style.height = (grid.rows * h) + 'px';
        this.post({ type: 'nebula', config: { grid: grid, spriteTexel: sigma / 12, blobs: blobs } });
    },

    // ---- medallion glow: the animated box-shadow ------------------------
    parseShadowList: function(text) {
        const p = this.probe();
        p.style.boxShadow = text;
        const computed = getComputedStyle(p).boxShadow;
        p.style.boxShadow = '';
        if (!computed || computed === 'none') return [];
        return this.splitTopLevel(computed, ',').map((sh) => {
            const colorEnd = sh.indexOf(')') + 1;
            const c = this.parseColor(sh.slice(0, colorEnd));
            const nums = sh.slice(colorEnd).trim().split(/\s+/).map(parseFloat);
            return { r: c.r, g: c.g, b: c.b, a: c.a, x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0, spread: nums[3] || 0 };
        });
    },

    configureGlow: function() {
        if (!this.glowCanvas) return;
        const medallion = this.glowCanvas.parentNode;
        const glass = medallion.querySelector('.medallion-glass-container');
        if (!glass) return;
        medallion.classList.remove('eel-prerendered');
        const cs = getComputedStyle(glass);
        const name = cs.animationName;
        const duration = parseFloat(cs.animationDuration) * (cs.animationDuration.indexOf('ms') > 0 ? 1 : 1000);
        const easing = cs.animationTimingFunction, direction = cs.animationDirection;
        medallion.classList.add('eel-prerendered');
        const rule = name && name !== 'none' ? this.findKeyframes(name) : null;
        if (!rule) return;

        const frames = [];
        let count = 0;
        for (const kf of Array.from(rule.cssRules)) {
            const list = this.parseShadowList(kf.style.getPropertyValue('box-shadow'));
            count = Math.max(count, list.length);
            const v = [];
            list.forEach((sh) => v.push(sh.r * sh.a, sh.g * sh.a, sh.b * sh.a, sh.a, sh.x, sh.y, sh.blur, sh.spread));
            kf.keyText.split(',').forEach((k) => {
                k = k.trim();
                frames.push({ offset: k === 'from' ? 0 : k === 'to' ? 1 : parseFloat(k) / 100, v: v.slice() });
            });
        }
        if (!frames.length || frames.some((f) => f.v.length !== count * 8)) return;
        frames.sort((a, b) => a.offset - b.offset);

        // Shadows that never change across the keyframes stay a real
        // box-shadow on the glass (painted by the browser, so their sharp
        // edges sit exactly where they always did); only the animated glow
        // is drawn on the canvas.
        const staticList = [];
        for (let sIdx = 0; sIdx < count; sIdx++) {
            const v0 = frames[0].v.slice(sIdx * 8, sIdx * 8 + 8);
            const constant = frames.every((f) => f.v.slice(sIdx * 8, sIdx * 8 + 8).every((x, j) => Math.abs(x - v0[j]) < 1e-9));
            if (!constant) continue;
            const a = v0[3];
            const col = 'rgba(' + [0, 1, 2].map((j) => Math.round(a > 0 ? v0[j] / a : 0)).join(', ') + ', ' + a + ')';
            staticList.push(col + ' ' + v0[4] + 'px ' + v0[5] + 'px ' + v0[6] + 'px ' + v0[7] + 'px');
        }
        glass.style.boxShadow = staticList.length ? staticList.join(', ') : 'none';

        let pad = 4;
        frames.forEach((f) => {
            for (let s = 0; s < count; s++) {
                const o = s * 8;
                pad = Math.max(pad, 1.5 * f.v[o + 6] + Math.max(0, f.v[o + 7]) + Math.max(Math.abs(f.v[o + 4]), Math.abs(f.v[o + 5])) + 4);
            }
        });

        // Geometry in the medallion's own (pre-transform) layout space. Blink
        // paints box decorations on a pixel-snapped border box, and snaps the
        // canvas' layout position; the medallion's fractional translate(-50%)
        // then applies to both alike.
        const dpr = window.devicePixelRatio || 1;
        const rect = glass.getBoundingClientRect();
        const mrect = medallion.getBoundingClientRect();
        if (!rect.width) return;
        const m = /matrix\(([^)]+)\)/.exec(getComputedStyle(medallion).transform);
        const mt = m ? m[1].split(',').map(parseFloat) : [1, 0, 0, 1, 0, 0];
        const Mx = mrect.left - mt[4], My = mrect.top - mt[5];
        const gx = Mx + (rect.left - mrect.left), gy = My + (rect.top - mrect.top);
        const GL = Math.round(gx * dpr), GR = Math.round((gx + rect.width) * dpr);
        const GT = Math.round(gy * dpr), GB = Math.round((gy + rect.height) * dpr);
        const originX = Math.floor((gx - pad) * dpr), originY = Math.floor((gy - pad) * dpr);
        const width = Math.ceil((gx + rect.width + pad) * dpr) - originX;
        const height = Math.ceil((gy + rect.height + pad) * dpr) - originY;
        const c = this.glowCanvas;
        c.style.left = (originX / dpr - Mx) + 'px';
        c.style.top = (originY / dpr - My) + 'px';
        c.style.width = (width / dpr) + 'px';
        c.style.height = (height / dpr) + 'px';
        this.post({
            type: 'glow',
            config: {
                width: width, height: height, dpr: dpr,
                cx: (GL + GR) / 2 - originX,
                cy: (GT + GB) / 2 - originY,
                r: (GR - GL) / 2,
                shadowCount: count,
                staticByHost: true,
                anim: { duration: duration, easing: easing, direction: direction, keyframes: frames }
            }
        });
    },

    // ---- gear icons -------------------------------------------------------
    createGearIcons: function(iconEls) {
        if (this.gearCanvases.length || !iconEls.length) return;
        iconEls.forEach((el) => {
            const c = document.createElement('canvas');
            c.className = 'panel-icon-canvas';
            c.setAttribute('aria-hidden', 'true');
            el.textContent = '';
            el.appendChild(c);
            this.gearCanvases.push(c);
        });
    },

    configureGears: function() {
        if (!this.gearCanvases.length) return;
        const dpr = window.devicePixelRatio || 1;
        const icons = this.gearCanvases.map((c) => {
            const box = c.parentNode;
            const cssW = box.clientWidth, cssH = box.clientHeight;
            return { cssW: cssW, cssH: cssH, dpr: dpr, width: Math.max(1, Math.round(cssW * dpr)), height: Math.max(1, Math.round(cssH * dpr)) };
        });
        this.post({ type: 'gears', config: { icons: icons } });
    }
};

window.EELAmbientHost = AmbientHost;

// ============================================
// THEME MANAGER
// ============================================

const ThemeManager = {
    init: function() {
        const hasVisited = localStorage.getItem('eel-has-visited');
        const savedTheme = localStorage.getItem('eel-theme');
        const userHasSetTheme = localStorage.getItem('eel-theme-manually-set') === 'true';
        
        let systemPrefersDark = false;
        if (window.matchMedia) {
            systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        }
        
        let initialTheme;
        
        if (!hasVisited) {
            initialTheme = systemPrefersDark ? 'dark' : 'light';
            localStorage.setItem('eel-has-visited', 'true');
            localStorage.setItem('eel-theme', initialTheme);
            localStorage.setItem('eel-theme-manually-set', 'false');
        } else if (userHasSetTheme && savedTheme) {
            initialTheme = savedTheme;
        } else {
            initialTheme = systemPrefersDark ? 'dark' : (savedTheme || 'light');
            localStorage.setItem('eel-theme', initialTheme);
        }
        
        this.setTheme(initialTheme, false);
        
        const toggleBtn = document.getElementById('themeToggle');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => this.toggleTheme());
            toggleBtn.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.toggleTheme();
                }
            });
        }
        
        if (window.matchMedia) {
            window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
                const manuallySet = localStorage.getItem('eel-theme-manually-set') === 'true';
                if (!manuallySet) {
                    this.setTheme(e.matches ? 'dark' : 'light', true);
                }
            });
        }
        
               console.log('%cTheme initialized: ' + initialTheme + ' mode',
            'color: ' + (initialTheme === 'dark' ? '#9482ff' : '#7ec8e3') + '; font-weight: bold;');
    },
    
    setTheme: function(theme, animate, isManual) {
        animate = animate !== false;
        const body = document.body;
        const toggleBtn = document.getElementById('themeToggle');
        
        if (animate && toggleBtn) {
            toggleBtn.classList.add('toggling');
            setTimeout(() => toggleBtn.classList.remove('toggling'), 600);
        }
        
        body.setAttribute('data-theme', theme);
        localStorage.setItem('eel-theme', theme);
        
        if (isManual) {
            localStorage.setItem('eel-theme-manually-set', 'true');
        }
        
        const metaThemeColor = document.querySelector('meta[name="theme-color"]');
        if (metaThemeColor) {
            metaThemeColor.content = theme === 'dark' ? '#0a0b0f' : '#f0f0f0';
        }
        
        if (toggleBtn) {
            toggleBtn.setAttribute('aria-label', 'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' mode');
        }
        
        window.dispatchEvent(new CustomEvent('themechange', { detail: { theme: theme } }));
    },
    
    toggleTheme: function() {
        const currentTheme = document.body.getAttribute('data-theme') || 'light';
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        this.setTheme(newTheme, true, true);
    },
    
};

// ============================================
// MEDALLION SYSTEM
// ============================================

const MedallionSystem = {
    element: null,
    position: { x: 0, y: 0 },
    
    init: function() {
        this.element = document.getElementById('centralMedallion');
        this.updatePosition();
        window.addEventListener('resize', () => this.updatePosition());
    },
    
    updatePosition: function() {
        this.position.x = window.innerWidth / 2;
        this.position.y = window.innerHeight / 2;
    },
    
    getCenter: function() {
        return this.position;
    }
};

// ============================================
// CIRCUIT GRID MATRIX SYSTEM
// ============================================

const CircuitGridMatrix = {
    svg: null,
    gridGroup: null,
    tracesGroup: null,
    canvas: null,
    initialized: false,
    cachedMedallionEl: null,
    cachedMedallionRadius: 100,

    // Grid configuration
    gridSize: 40, // Grid cell size in pixels
    gridOpacity: 0.08,

    // Connection data
    connections: new Map(),
    connectionList: [],
    packets: [],

    packetSpeed: 0.2, // Progress per second (reduced by 50%)

    // The grid pattern and the trace glows are static SVG. The dashed traces,
    // nodes and data packets animate, so they are simulated and drawn by the
    // ambient engine (ambient.js) on a canvas, off the main thread when the
    // browser supports it. This object only computes the routes.
    init: function() {
        const container = document.getElementById('engineeringNetwork');
        if (!container || this.initialized) return;

        this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        this.svg.setAttribute('class', 'circuit-grid-svg');
        this.svg.setAttribute('width', '100%');
        this.svg.setAttribute('height', '100%');
        this.svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'defs'));

        this.gridGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        this.gridGroup.setAttribute('class', 'circuit-grid-layer');
        this.svg.appendChild(this.gridGroup);

        this.tracesGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        this.tracesGroup.setAttribute('class', 'circuit-traces-layer');
        this.svg.appendChild(this.tracesGroup);

        this.createGridBackground();

        const panels = ['projects', 'people', 'about', 'join'];
        panels.forEach((id, index) => {
            const connection = { panelId: 'panel-' + id, index: index, pathPoints: [], glowElement: null };
            this.connections.set(connection.panelId, connection);
            this.connectionList.push(connection);
            for (let p = 0; p < 2; p++) {
                this.packets.push({
                    conn: index,
                    progress: (p * 0.5) + (index * 0.1), // Stagger packet positions
                    direction: 1,
                    speed: this.packetSpeed * (0.8 + Math.random() * 0.4)
                });
            }
        });

        container.appendChild(this.svg);

        this.canvas = document.createElement('canvas');
        this.canvas.className = 'circuit-canvas';
        this.canvas.setAttribute('aria-hidden', 'true');
        container.appendChild(this.canvas);
        const size = this.canvasSize();

        this.initialized = true;
        this.cachedMedallionEl = document.getElementById('centralMedallion');
        if (this.cachedMedallionEl) {
            this.cachedMedallionRadius = this.cachedMedallionEl.offsetWidth / 2;
        }

        AmbientHost.initCircuits(this.canvas, {
            size: size,
            styles: this.readStyles(),
            packets: this.packets,
            time: performance.now()
        });
        window.addEventListener('themechange', () => {
            AmbientHost.post({ type: 'circuitStyles', styles: this.readStyles(), time: performance.now() });
        });

        console.log('%cCircuit Grid Matrix initialized', 'color: #7ec8e3; font-weight: bold;');
    },

    canvasSize: function() {
        const dpr = window.devicePixelRatio || 1;
        const w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
        this.canvas.style.width = (w / dpr) + 'px';
        this.canvas.style.height = (h / dpr) + 'px';
        return { width: w, height: h, dpr: dpr };
    },

    createGridBackground: function() {
        while (this.gridGroup.firstChild) {
            this.gridGroup.removeChild(this.gridGroup.firstChild);
        }

        const width = window.innerWidth;
        const height = window.innerHeight;
        const gridSize = this.gridSize;
        const ns = 'http://www.w3.org/2000/svg';
        const defs = this.svg.querySelector('defs');

        const oldPattern = defs.querySelector('#circuitGridPattern');
        if (oldPattern) oldPattern.remove();

        const pattern = document.createElementNS(ns, 'pattern');
        pattern.setAttribute('id', 'circuitGridPattern');
        pattern.setAttribute('width', gridSize);
        pattern.setAttribute('height', gridSize);
        pattern.setAttribute('patternUnits', 'userSpaceOnUse');

        const pathD = 'M ' + gridSize + ' 0 L ' + gridSize + ' ' + gridSize + ' M 0 ' + gridSize + ' L ' + gridSize + ' ' + gridSize;
        const pathEl = document.createElementNS(ns, 'path');
        pathEl.setAttribute('d', pathD);
        pathEl.setAttribute('class', 'circuit-grid-line');
        pathEl.setAttribute('fill', 'none');
        pattern.appendChild(pathEl);
        defs.appendChild(pattern);

        const rect = document.createElementNS(ns, 'rect');
        rect.setAttribute('width', width);
        rect.setAttribute('height', height);
        rect.setAttribute('fill', 'url(#circuitGridPattern)');
        this.gridGroup.appendChild(rect);
    },

    readStyles: function() {
        const ns = 'http://www.w3.org/2000/svg';
        if (!this._probeSvg) {
            const svg = document.createElementNS(ns, 'svg');
            svg.setAttribute('class', 'circuit-style-probe');
            svg.setAttribute('aria-hidden', 'true');
            const mk = (tag, cls) => { const el = document.createElementNS(ns, tag); el.setAttribute('class', cls); svg.appendChild(el); return el; };
            this._probes = {
                trace: mk('path', 'circuit-trace'),
                junction: mk('rect', 'circuit-junction'),
                junctionP: mk('rect', 'circuit-junction pulsing'),
                port: mk('circle', 'circuit-medallion-port'),
                portP: mk('circle', 'circuit-medallion-port pulsing'),
                endpoint: mk('circle', 'circuit-endpoint'),
                packet: mk('rect', 'circuit-packet'),
                glow: mk('rect', 'circuit-packet-glow')
            };
            document.getElementById('engineeringNetwork').appendChild(svg);
            this._probeSvg = svg;
        }
        const P = this._probes;
        const color = (v) => { const m = /rgba?\(([^)]+)\)/.exec(v); if (!m) return [0, 0, 0, 0]; const a = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat); return [a[0], a[1], a[2], a.length > 3 ? a[3] : 1]; };
        const shadowBlur = (f) => { const m = /drop-shadow\((.*)\)/.exec(f || ''); if (!m) return 0; const nums = m[1].replace(/rgba?\([^)]*\)/, '').match(/[-\d.]+px/g) || []; return nums.length >= 3 ? parseFloat(nums[2]) : 0; };
        const cs = (el) => getComputedStyle(el);
        const t = cs(P.trace), j = cs(P.junction), jp = cs(P.junctionP), p = cs(P.port), pp = cs(P.portP), e = cs(P.endpoint), k = cs(P.packet), g = cs(P.glow);
        return ({
            trace: { stroke: color(t.stroke), opacity: +t.opacity, width: parseFloat(t.strokeWidth), dash: t.strokeDasharray.split(/[\s,]+/).map(parseFloat) },
            junction: { fill: color(j.fill), opacity: +j.opacity, pulseFill: color(jp.fill), pulseOpacity: +jp.opacity },
            port: { fill: color(p.fill), opacity: +p.opacity, shadow: shadowBlur(p.filter), shadowColor: color((/drop-shadow\((rgba?\([^)]*\))/.exec(p.filter) || [])[1] || p.fill), pulseFill: color(pp.fill), pulseOpacity: +pp.opacity },
            endpoint: { fill: color(e.fill), opacity: +e.opacity },
            packet: { fill: color(k.fill), opacity: +k.opacity },
            glow: { fill: color(g.fill), opacity: +g.opacity }
        });
    },

    snapToGrid: function(x, y) {
        return { x: this._snapVal(x), y: this._snapVal(y) };
    },

    _snapVal: function(v) {
        const gs = this.gridSize;
        return Math.round(v / gs) * gs;
    },

    // Calculate Manhattan/orthogonal route from medallion edge to panel edge
    calculateRoute: function(medallionCenter, medallionRadius, panelRect, panelAngle) {
        const points = [];
        const gridSize = this.gridSize;
        const panelCenterX = panelRect.x + panelRect.width / 2;
        const panelCenterY = panelRect.y + panelRect.height / 2;
        const actualAngle = Math.atan2(panelCenterY - medallionCenter.y, panelCenterX - medallionCenter.x);
        const startX = medallionCenter.x + Math.cos(actualAngle) * medallionRadius;
        const startY = medallionCenter.y + Math.sin(actualAngle) * medallionRadius;
        const start = { x: startX, y: startY };
        const leadOutDistance = gridSize * 1.5;
        const leadOutX = medallionCenter.x + Math.cos(actualAngle) * (medallionRadius + leadOutDistance);
        const leadOutY = medallionCenter.y + Math.sin(actualAngle) * (medallionRadius + leadOutDistance);
        const leadOut = this.snapToGrid(leadOutX, leadOutY);
        const dx = panelCenterX - medallionCenter.x;
        const dy = panelCenterY - medallionCenter.y;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);
        let endX, endY;
        const horizontalBias = (absDx / panelRect.width) > (absDy / panelRect.height);

        if (horizontalBias) {
            if (dx > 0) {
                endX = panelRect.x;
                const t = (panelRect.x - medallionCenter.x) / dx;
                endY = medallionCenter.y + t * dy;
                endY = Math.max(panelRect.y + 10, Math.min(endY, panelRect.y + panelRect.height - 10));
            } else {
                endX = panelRect.x + panelRect.width;
                const t = (panelRect.x + panelRect.width - medallionCenter.x) / dx;
                endY = medallionCenter.y + t * dy;
                endY = Math.max(panelRect.y + 10, Math.min(endY, panelRect.y + panelRect.height - 10));
            }
        } else {
            if (dy > 0) {
                endY = panelRect.y;
                const t = (panelRect.y - medallionCenter.y) / dy;
                endX = medallionCenter.x + t * dx;
                endX = Math.max(panelRect.x + 10, Math.min(endX, panelRect.x + panelRect.width - 10));
            } else {
                endY = panelRect.y + panelRect.height;
                const t = (panelRect.y + panelRect.height - medallionCenter.y) / dy;
                endX = medallionCenter.x + t * dx;
                endX = Math.max(panelRect.x + 10, Math.min(endX, panelRect.x + panelRect.width - 10));
            }
        }

        const end = { x: endX, y: endY };
        const preEndX = horizontalBias ? (dx > 0 ? endX - gridSize * 2 : endX + gridSize * 2) : endX;
        const preEndY = horizontalBias ? endY : (dy > 0 ? endY - gridSize * 2 : endY + gridSize * 2);
        const preEnd = this.snapToGrid(preEndX, preEndY);

        points.push(start);
        points.push(leadOut);

        const isRightOfCenter = dx > 0;
        const isAboveCenter = dy < 0;

        if (horizontalBias) {
            const xSign = isRightOfCenter ? 1 : -1;
            const turn1X = this._snapVal(leadOut.x + xSign * gridSize * 2);
            const yForTurn2 = isAboveCenter ? Math.min(leadOut.y, preEnd.y) - gridSize : Math.max(leadOut.y, preEnd.y) + gridSize;
            const turn2Y = this._snapVal(yForTurn2);
            points.push({ x: turn1X, y: leadOut.y });
            points.push({ x: turn1X, y: turn2Y });
            points.push({ x: preEnd.x, y: turn2Y });
            points.push({ x: preEnd.x, y: end.y });
        } else {
            const ySign = isAboveCenter ? -1 : 1;
            const turn1Y = this._snapVal(leadOut.y + ySign * gridSize * 2);
            const xForTurn2 = isRightOfCenter ? Math.max(leadOut.x, preEnd.x) + gridSize : Math.min(leadOut.x, preEnd.x) - gridSize;
            const turn2X = this._snapVal(xForTurn2);
            points.push({ x: leadOut.x, y: turn1Y });
            points.push({ x: turn2X, y: turn1Y });
            points.push({ x: turn2X, y: preEnd.y });
            points.push({ x: end.x, y: preEnd.y });
        }

        points.push(end);
        return points;
    },

    createPathFromPoints: function(points) {
        if (points.length < 2) return '';
        const parts = ['M', points[0].x, points[0].y];
        for (let i = 1; i < points.length; i++) {
            parts.push('L', points[i].x, points[i].y);
        }
        return parts.join(' ');
    },

    calculatePathLength: function(points, segmentLengths) {
        let length = 0;
        let prevX = points[0].x, prevY = points[0].y;
        for (let i = 1, len = points.length; i < len; i++) {
            const px = points[i].x, py = points[i].y;
            const dx = px - prevX, dy = py - prevY;
            const segmentLength = Math.sqrt(dx * dx + dy * dy);
            if (segmentLengths) segmentLengths[i - 1] = segmentLength;
            length += segmentLength;
            prevX = px;
            prevY = py;
        }
        return length;
    },

    _tempPoint: { x: 0, y: 0 },

    getPointAtProgress: function(points, segmentLengths, progress, precomputedLength) {
        if (points.length < 2) {
            const p = points[0] || this._tempPoint;
            this._tempPoint.x = p.x;
            this._tempPoint.y = p.y;
            return this._tempPoint;
        }
        const totalLength = precomputedLength || this.calculatePathLength(points);
        const targetLength = progress * totalLength;
        let currentLength = 0;
        for (let i = 1; i < points.length; i++) {
            const dx = points[i].x - points[i - 1].x;
            const dy = points[i].y - points[i - 1].y;
            const segmentLength = segmentLengths[i - 1];
            if (currentLength + segmentLength >= targetLength) {
                const t = segmentLength > 0 ? (targetLength - currentLength) / segmentLength : 0;
                this._tempPoint.x = points[i - 1].x + dx * t;
                this._tempPoint.y = points[i - 1].y + dy * t;
                return this._tempPoint;
            }
            currentLength += segmentLength;
        }
        const last = points[points.length - 1];
        this._tempPoint.x = last.x;
        this._tempPoint.y = last.y;
        return this._tempPoint;
    },

    _tempRect: { x: 0, y: 0, width: 0, height: 0 },
    _frameSkip: 0,

    // Same cadence as before (every other call); routes are recomputed only
    // when a panel moved, and sent to the renderer.
    update: function() {
        if (!this.initialized || !radialPanelPhysics) return;

        this._frameSkip++;
        if (this._frameSkip & 1) return;

        const now = performance.now();
        const center = MedallionSystem.getCenter();
        const medallionRadius = this.cachedMedallionRadius;
        const tempRect = this._tempRect;
        let routes = null;

        for (let connectionIndex = 0; connectionIndex < this.connectionList.length; connectionIndex++) {
            const conn = this.connectionList[connectionIndex];
            const panelData = radialPanelPhysics.panels.get(conn.panelId);
            if (!panelData) continue;

            tempRect.x = panelData.position.x;
            tempRect.y = panelData.position.y;
            tempRect.width = panelData.width || 180;
            tempRect.height = panelData.height || 240;

            const posKey = tempRect.x | 0;
            const posKeyY = tempRect.y | 0;
            if (conn._lastPosX === posKey && conn._lastPosY === posKeyY && conn.pathPoints.length > 0) continue;
            conn._lastPosX = posKey;
            conn._lastPosY = posKeyY;
            if (conn._cachedAngle === undefined) {
                conn._cachedAngle = parseFloat(panelData.element.dataset.angle) || 0;
            }
            const points = this.calculateRoute(center, medallionRadius, tempRect, conn._cachedAngle);
            conn.pathPoints = points;
            if (!conn.glowElement) {
                conn.glowElement = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                conn.glowElement.setAttribute('class', 'circuit-trace-glow');
                this.tracesGroup.appendChild(conn.glowElement);
            }
            conn.glowElement.setAttribute('d', this.createPathFromPoints(points));
            if (!routes) routes = new Array(this.connectionList.length).fill(null);
            routes[connectionIndex] = points.map((p) => ({ x: p.x, y: p.y }));
        }

        if (routes) AmbientHost.post({ type: 'circuitRoutes', routes: routes, time: now });
        AmbientHost.circuitTick(now);
    },

    onResize: function() {
        if (!this.initialized) return;
        this.createGridBackground();
        AmbientHost.post({ type: 'circuitSize', size: this.canvasSize() });
        if (this.cachedMedallionEl) {
            this.cachedMedallionRadius = this.cachedMedallionEl.offsetWidth / 2;
        }
    },

    // The whole network (static SVG + canvas) fades as one group.
    fadeOut: function() {
        const el = document.getElementById('engineeringNetwork');
        if (el) {
            el.style.transition = 'opacity 0.5s ease-out';
            el.style.opacity = '0';
        }
        AmbientHost.post({ type: 'circuitVisible', visible: false, time: performance.now() });
    },

    fadeIn: function() {
        const el = document.getElementById('engineeringNetwork');
        if (el) {
            el.style.transition = 'opacity 0.5s ease-in';
            el.style.opacity = '1';
        }
        AmbientHost.post({ type: 'circuitVisible', visible: true, time: performance.now() });
    }
};

// Legacy alias for compatibility
const EngineeringNetwork = CircuitGridMatrix;

// ============================================
// TETHER SYSTEM (Now uses CircuitGridMatrix)
// ============================================

const TetherSystem = {
    initialized: false,
    
    init: function() {
        // Hide the old SVG tethers container - we're using CircuitGridMatrix instead
        const oldContainer = document.getElementById('tethersContainer');
        if (oldContainer) {
            oldContainer.style.display = 'none';
        }
        
        // Initialize the Circuit Grid Matrix
        CircuitGridMatrix.init();
        this.initialized = true;
    },
    
    update: function() {
        // Update the Circuit Grid Matrix
        CircuitGridMatrix.update();
    },
    
    fadeOut: function() {
        CircuitGridMatrix.fadeOut();
    },
    
    fadeIn: function() {
        CircuitGridMatrix.fadeIn();
    }
};

// ============================================
// RADIAL PANEL PHYSICS WITH COLLISION
// ============================================

class RadialPanelPhysics {
    constructor() {
        this.panels = new Map();
        this.draggedPanel = null;
        this.initialized = false;
        this.frameCounter = 0;
        this.updateFrequency = 2;
        
        this.dragState = {
            offsetX: 0, offsetY: 0, velocityTracking: [],
            mouseDownTime: 0, mouseDownX: 0, mouseDownY: 0, hasMoved: false
        };
        
        this.springConstants = {
            stiffness: PHI_INV * 0.08,
            damping: PHI_INV * 0.9,
            minVelocity: 0.01
        };
        
        this.collisionSettings = {
            enabled: true,
            repulsionStrength: 0.5,
            iterations: 3,
            minDistance: 20
        };
        
        this.setupDocumentHandlers();
        
        // Use requestAnimationFrame for better timing to ensure DOM is ready
        requestAnimationFrame(() => {
            requestAnimationFrame(() => this.initializePanels());
        });
    }
    
    // Calculate separate horizontal and vertical distances for elliptical 2x2 grid layout
    calculateDistances() {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        
        // Get panel dimensions (use CSS values as fallback)
        const panelWidth = Math.max(vw * 0.15, 180);
        const panelHeight = Math.max(vh * 0.30, 240);
        
        // Calculate available space from center to edge (minus panel size and padding)
        const padding = 20;
        const availableX = (vw / 2) - (panelWidth / 2) - padding;
        const availableY = (vh / 2) - (panelHeight / 2) - padding;
        
        // Reserve space for medallion and title
        const medallionClearanceY = vh * 0.14;
        
        // Calculate distances - increased multipliers for more spacing
        // Horizontal distance - use more of the available horizontal space
        const distanceX = Math.min(availableX * 1.0, vw * 0.42);
        // Vertical distance - increased for more vertical separation
        const distanceY = Math.min(availableY * 0.95, vh * 0.38);
        
        return {
            x: Math.max(distanceX, panelWidth * 0.85),
            y: Math.max(distanceY, medallionClearanceY + panelHeight * 0.45)
        };
    }
    
    setupDocumentHandlers() {
        // Flag to batch tether updates into the next rAF instead of per-mousemove
        let _dragTetherDirty = false;
        
        document.addEventListener('mousemove', (e) => {
            if (!this.draggedPanel) return;
            const panelData = this.panels.get(this.draggedPanel);
            if (!panelData || !panelData.isDragging) return;
            
            const dx = e.clientX - this.dragState.mouseDownX;
            const dy = e.clientY - this.dragState.mouseDownY;
            if (dx * dx + dy * dy > 25) this.dragState.hasMoved = true; // avoid sqrt
            
            const newX = e.clientX - this.dragState.offsetX;
            const newY = e.clientY - this.dragState.offsetY;
            
            this.dragState.velocityTracking.push({ x: newX - panelData.position.x, y: newY - panelData.position.y });
            if (this.dragState.velocityTracking.length > 5) this.dragState.velocityTracking.shift();
            
            panelData.position.x = newX;
            panelData.position.y = newY;
            panelData.element.style.transform = 'translate3d(' + newX + 'px, ' + newY + 'px, 0) rotateZ(' + panelData.angle + 'deg)';
            
            // Batch tether update to rAF (avoids multiple SVG reflows per frame during drag)
            if (!_dragTetherDirty) {
                _dragTetherDirty = true;
                requestAnimationFrame(() => {
                    _dragTetherDirty = false;
                    TetherSystem.update();
                });
            }
        }, { passive: true });
        
        document.addEventListener('mouseup', (e) => {
            if (!this.draggedPanel) return;
            const panelId = this.draggedPanel;
            const panelData = this.panels.get(panelId);
            if (!panelData) return;
            
            panelData.element.classList.remove('dragging');
            panelData.isDragging = false;
            
            const clickDuration = Date.now() - this.dragState.mouseDownTime;
            const isClick = !this.dragState.hasMoved && clickDuration < 200;
            
            if (isClick) {
                const contentType = panelData.element.dataset.contentType;
                if (contentType && !isExpanded && !isCollapsing) {
                    expandPanel(panelId, contentType);
                }
            } else if (this.dragState.hasMoved) {
                // Panel was dragged - update anchor position to current position
                // so it stays where the user placed it
                panelData.anchorX = panelData.position.x;
                panelData.anchorY = panelData.position.y;
                panelData.hasBeenMoved = true;
                
                // Apply throw velocity for natural feel
                if (this.dragState.velocityTracking.length > 0) {
                    const avgVel = this.dragState.velocityTracking.reduce((acc, vel) => ({ x: acc.x + vel.x, y: acc.y + vel.y }), { x: 0, y: 0 });
                    panelData.velocity.x = (avgVel.x / this.dragState.velocityTracking.length) * PHI_INV * 0.3;
                    panelData.velocity.y = (avgVel.y / this.dragState.velocityTracking.length) * PHI_INV * 0.3;
                    panelData.angularVelocity = panelData.velocity.x * (1 / PHI) * 0.05;
                }
            }
            
            this.draggedPanel = null;
            this.dragState.velocityTracking = [];
            wakeScene();
        }, { passive: true });
        
                document.addEventListener('keydown', (e) => {
            if (!isExpanded || isCollapsing) return;

            if (e.key === 'Escape') {
                e.preventDefault();
                collapsePanel();
                return;
            }

            if (e.key !== 'Tab') return;

            _getExpandedEls();

            if (!_cachedExpandedContainer) return;

            const focusable = Array.from(
                _cachedExpandedContainer.querySelectorAll(
                    'a[href], button, input, select, textarea, [tabindex]'
                )
            ).filter(el =>
                !el.disabled &&
                el.tabIndex >= 0 &&
                !el.closest('[inert]') &&
                el.getClientRects().length > 0 &&
                getComputedStyle(el).visibility !== 'hidden'
            );

            if (!focusable.length) return;

            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            const active = document.activeElement;

            if (!focusable.includes(active)) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            } else if (e.shiftKey && active === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && active === last) {
                e.preventDefault();
                first.focus();
            }
        });
    }
    
    initializePanels() {
        if (this.initialized) return;
        this.initialized = true;
        
        MedallionSystem.init();
        if (!RuntimeVisibility.mobilePortrait) EngineeringNetwork.init();
        
        const center = MedallionSystem.getCenter();
        const distances = this.calculateDistances();
        
        document.querySelectorAll('.nav-panel').forEach((panel) => {
            const angle = parseFloat(panel.dataset.angle) || 0;
            const angleRad = (angle * Math.PI) / 180;
            
            // Use separate distances for X and Y (elliptical distribution)
            const panelWidth = panel.offsetWidth || Math.max(window.innerWidth * 0.15, 180);
            const panelHeight = panel.offsetHeight || Math.max(window.innerHeight * 0.30, 240);
            
            let x = center.x + Math.cos(angleRad) * distances.x - panelWidth / 2;
            let y = center.y + Math.sin(angleRad) * distances.y - panelHeight / 2;
            
            // Boundary checking to ensure panels stay within viewport
            const padding = 10;
            x = Math.max(padding, Math.min(x, window.innerWidth - panelWidth - padding));
            y = Math.max(padding, Math.min(y, window.innerHeight - panelHeight - padding));
            
            const panelData = {
                element: panel,
                position: { x: x, y: y },
                velocity: { x: 0, y: 0 },
                anchorAngle: angle,
                anchorDistanceX: distances.x,
                anchorDistanceY: distances.y,
                anchorX: x,  // Explicit anchor position - can be updated when dragged
                anchorY: y,  // Explicit anchor position - can be updated when dragged
                hasBeenMoved: false,  // Track if user has manually repositioned this panel
                angle: 0,
                angularVelocity: 0,
                isDragging: false,
                isMoving: false,
                physicsDisabled: false,
                mass: PHI,
                width: panelWidth,
                height: panelHeight
            };
            
            this.panels.set(panel.id, panelData);
            
            panel.style.left = '0px';
            panel.style.top = '0px';
            panel.style.transform = 'translate3d(' + x + 'px, ' + y + 'px, 0)';
            panel.style.willChange = 'transform';
            
            panel.setAttribute('tabindex', '0');
            panel.setAttribute('role', 'button');
            panel.setAttribute('aria-expanded', 'false');
            const title = panel.querySelector('.panel-title');
            panel.setAttribute('aria-label', (title ? title.textContent : 'Navigation') + ' panel');
            
            this.addPanelListeners(panel);
        });
                      if (!RuntimeVisibility.mobilePortrait) {
            TetherSystem.init();
            TetherSystem.update();
        }

        this.revealPositionedElements();
        EELRouteManager.init();
    }
    
    revealPositionedElements() {
        document.querySelectorAll('.js-positioned').forEach(el => el.classList.add('ready'));
               console.log('%cElements positioned and revealed', 'color: #7ec8e3; font-weight: bold;');
    }
    
       addPanelListeners(panel) {
        const preview = () => {
            if (panel.dataset.contentType) PagePrerender.preview(panel.dataset.contentType);
        };
        panel.addEventListener('pointerenter', preview, { passive: true });
        panel.addEventListener('touchstart', preview, { passive: true });
        panel.addEventListener('focus', preview);

        panel.addEventListener('mousedown', (e) => {
            const panelData = this.panels.get(panel.id);
            if (!panelData) return;
            
            this.dragState.mouseDownTime = Date.now();
            this.dragState.mouseDownX = e.clientX;
            this.dragState.mouseDownY = e.clientY;
            this.dragState.hasMoved = false;
            
            this.draggedPanel = panel.id;
            panelData.isDragging = true;
            panelData.isMoving = true;
            panel.classList.add('dragging');
            wakeScene();
            
            const rect = panel.getBoundingClientRect();
            this.dragState.offsetX = e.clientX - rect.left;
            this.dragState.offsetY = e.clientY - rect.top;
            this.dragState.velocityTracking = [];
            
            panelData.velocity.x = 0;
            panelData.velocity.y = 0;
            panelData.angularVelocity = 0;
            e.preventDefault();
        });
        
        panel.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                const contentType = panel.dataset.contentType;
                if (contentType && !isExpanded && !isCollapsing) {
                    expandPanel(panel.id, contentType);
                }
            }
        });
    }
    
    isActive() {
        if (!this.initialized) return true;
        if (this.draggedPanel) return true;
        for (const panelData of this.panels.values()) {
            if (panelData.isDragging || (panelData.isMoving && !panelData.physicsDisabled)) return true;
        }
        return false;
    }

    detectAndResolveCollisions() {
        if (!this.collisionSettings.enabled) return;
        
        // Rebuild cached array only when panel count changes (rare)
        if (!this._panelArray || this._panelArray.length !== this.panels.size) {
            this._panelArray = Array.from(this.panels.values());
        }
        const panelArray = this._panelArray;

        // Skip if no panels are moving
        let anyMoving = false;
        for (let i = 0; i < panelArray.length; i++) {
            if (panelArray[i].isMoving && !panelArray[i].isDragging && !panelArray[i].physicsDisabled) {
                anyMoving = true;
                break;
            }
        }
        if (!anyMoving) return;

        for (let iteration = 0; iteration < this.collisionSettings.iterations; iteration++) {
            for (let i = 0; i < panelArray.length; i++) {
                for (let j = i + 1; j < panelArray.length; j++) {
                    const panelA = panelArray[i];
                    const panelB = panelArray[j];
                    
                    if (panelA.isDragging || panelB.isDragging || panelA.physicsDisabled || panelB.physicsDisabled) continue;
                    
                    const ax = panelA.position.x, ay = panelA.position.y;
                    const aw = panelA.width;
                    const ah = panelA.height;
                    const bx = panelB.position.x, by = panelB.position.y;
                    const bw = panelB.width;
                    const bh = panelB.height;
                    const buffer = this.collisionSettings.minDistance;
                    
                    const overlapX = Math.min(ax + aw + buffer, bx + bw + buffer) - Math.max(ax - buffer, bx - buffer);
                    const overlapY = Math.min(ay + ah + buffer, by + bh + buffer) - Math.max(ay - buffer, by - buffer);
                    
                    if (overlapX > 0 && overlapY > 0) {
                        const dx = (bx + bw / 2) - (ax + aw / 2);
                        const dy = (by + bh / 2) - (ay + ah / 2);
                        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                        const nx = dx / dist, ny = dy / dist;
                        const repulsion = Math.min(overlapX, overlapY) * this.collisionSettings.repulsionStrength;
                        
                        if (!panelA.isDragging && panelA.isMoving) {
                            panelA.velocity.x -= nx * repulsion / panelA.mass;
                            panelA.velocity.y -= ny * repulsion / panelA.mass;
                        }
                        if (!panelB.isDragging && panelB.isMoving) {
                            panelB.velocity.x += nx * repulsion / panelB.mass;
                            panelB.velocity.y += ny * repulsion / panelB.mass;
                        }
                    }
                }
            }
        }
    }
    
    update(deltaTime) {
        if (!this.initialized) return;
        this.frameCounter++;
        if (this.frameCounter % this.updateFrequency !== 0) return;
        
        deltaTime = Math.min(deltaTime * this.updateFrequency, 1 / 30);

        if (!this._panelArray || this._panelArray.length !== this.panels.size) {
            this._panelArray = Array.from(this.panels.values());
        }
        const panelArray = this._panelArray;
        let needsPhysics = false;
        for (let i = 0; i < panelArray.length; i++) {
            const panelData = panelArray[i];
            if (!panelData.physicsDisabled && (panelData.isDragging || panelData.isMoving)) {
                needsPhysics = true;
                break;
            }
        }

        if (needsPhysics) this.detectAndResolveCollisions();

        for (let i = 0; needsPhysics && i < panelArray.length; i++) {
            const panelData = panelArray[i];
            if (panelData.isDragging || panelData.physicsDisabled || !panelData.isMoving) continue;
            
            // Use stored anchor positions (these are updated when user drags panels)
            let anchorX = panelData.anchorX;
            let anchorY = panelData.anchorY;
            
            // Boundary checking for anchor positions
            const padding = 10;
            const panelWidth = panelData.width;
            const panelHeight = panelData.height;
            anchorX = Math.max(padding, Math.min(anchorX, window.innerWidth - panelWidth - padding));
            anchorY = Math.max(padding, Math.min(anchorY, window.innerHeight - panelHeight - padding));
            
            const dx = anchorX - panelData.position.x;
            const dy = anchorY - panelData.position.y;
            
            if (dx * dx + dy * dy > 25) {
                panelData.velocity.x += dx * this.springConstants.stiffness / panelData.mass;
                panelData.velocity.y += dy * this.springConstants.stiffness / panelData.mass;
            }
            
            panelData.velocity.x *= this.springConstants.damping;
            panelData.velocity.y *= this.springConstants.damping;
            
            if (Math.abs(panelData.velocity.x) < this.springConstants.minVelocity && 
                Math.abs(panelData.velocity.y) < this.springConstants.minVelocity) {
                panelData.velocity.x = 0;
                panelData.velocity.y = 0;
                panelData.isMoving = false;
                panelData.angularVelocity = 0;
                panelData.angle = 0;
                continue;
            }
            
            panelData.position.x += panelData.velocity.x;
            panelData.position.y += panelData.velocity.y;
            panelData.angularVelocity *= PHI_INV;
            panelData.angle += panelData.angularVelocity;
            panelData.angle *= (1 + PHI_INV) / 2;
            
            panelData.element.style.transform = 'translate3d(' + panelData.position.x + 'px, ' + panelData.position.y + 'px, 0) rotateZ(' + panelData.angle + 'deg)';
        }
        
        TetherSystem.update();
    }
    
    updateBounds() {
        wakeScene();
        const center = MedallionSystem.getCenter();
        const distances = this.calculateDistances();
        const padding = 10;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        
        // Phase 1: Read all layout properties (no DOM writes — avoids layout thrashing)
        this.panels.forEach((panelData) => {
            panelData.anchorDistanceX = distances.x;
            panelData.anchorDistanceY = distances.y;
            panelData.width = panelData.element.offsetWidth;
            panelData.height = panelData.element.offsetHeight;
        });
        
        // Phase 2: Calculate positions and write transforms (all writes batched)
        this.panels.forEach((panelData) => {
            if (panelData.hasBeenMoved) {
                panelData.anchorX = Math.max(padding, Math.min(panelData.anchorX, vw - panelData.width - padding));
                panelData.anchorY = Math.max(padding, Math.min(panelData.anchorY, vh - panelData.height - padding));
                
                if (!panelData.isDragging) {
                    panelData.position.x = panelData.anchorX;
                    panelData.position.y = panelData.anchorY;
                    panelData.element.style.transform = 'translate3d(' + panelData.position.x + 'px, ' + panelData.position.y + 'px, 0) rotateZ(' + panelData.angle + 'deg)';
                }
            } else {
                const angleRad = (panelData.anchorAngle * Math.PI) / 180;
                let anchorX = center.x + Math.cos(angleRad) * distances.x - panelData.width / 2;
                let anchorY = center.y + Math.sin(angleRad) * distances.y - panelData.height / 2;
                
                anchorX = Math.max(padding, Math.min(anchorX, vw - panelData.width - padding));
                anchorY = Math.max(padding, Math.min(anchorY, vh - panelData.height - padding));
                
                panelData.anchorX = anchorX;
                panelData.anchorY = anchorY;
                
                if (!panelData.isDragging) {
                    panelData.position.x = anchorX;
                    panelData.position.y = anchorY;
                    panelData.element.style.transform = 'translate3d(' + panelData.position.x + 'px, ' + panelData.position.y + 'px, 0) rotateZ(' + panelData.angle + 'deg)';
                }
            }
        });
        TetherSystem.update();
    }
}

let radialPanelPhysics;

// ============================================
// SCENE RUNTIME
// ============================================
// The drone, nebula, medallion glow and gear icons are drawn by the ambient
// engine (ambient.js), in a worker when the browser allows it. The main
// thread keeps only what reacts to the user: panel physics and the circuit
// network that follows the panels.


let _visualRuntimeStarted = false;
let _sceneLoopRunning = false;
let _sceneLastTime = 0;
let _sceneIdleFrames = 0;
let _sceneRaf = 0;

function startVisualRuntime() {
    AmbientHost.setMobilePortrait(RuntimeVisibility.mobilePortrait);

    if (!RuntimeVisibility.mobilePortrait) {
        if (!_visualRuntimeStarted) {
            _visualRuntimeStarted = true;
            document.addEventListener('mousemove', onMouseMove, { passive: true });
            window.addEventListener('resize', onWindowResize, { passive: true });
        }
        AmbientHost.startDrone();
    }

    startSceneLoop();
}

function startSceneLoop() {
    if (_sceneLoopRunning) return;
   
    _sceneLoopRunning = true;
    if (!_sceneRaf) {
        _sceneLastTime = performance.now();
        _sceneRaf = requestAnimationFrame(animateScene);
    }
}

function animateScene() {
    _sceneRaf = 0;
    if (!_sceneLoopRunning) return;
    _sceneRaf = requestAnimationFrame(animateScene);

    const now = performance.now();
    const deltaTime = (now - _sceneLastTime) / 1000;
    _sceneLastTime = now;

    if (!document.hidden && !RuntimeVisibility.mobilePortrait && !_bgSystemsPaused && radialPanelPhysics) {
        radialPanelPhysics.update(deltaTime);
    }

    AmbientHost.mainFrame(now);

    // With the renderer in a worker, this loop only has panel physics left;
    // let it sleep while nothing moves (RadialPanelPhysics wakes it).
    if (AmbientHost.mode === 'worker' && !radialPanelPhysics.isActive()) {
        _sceneIdleFrames++;
        if (_sceneIdleFrames > 8) _sceneLoopRunning = false;
    } else {
        _sceneIdleFrames = 0;
    }
}

function wakeScene() {
    _sceneIdleFrames = 0;
    if (_visualRuntimeStarted || RuntimeVisibility.mobilePortrait) startSceneLoop();
}

let cachedCursorEl = null;
let _cursorRafPending = false;
let _cursorX = 0, _cursorY = 0;

function onMouseMove(event) {
    _cursorX = event.clientX;
    _cursorY = event.clientY;

    // Batch cursor DOM write to next animation frame to avoid multiple writes per frame
    if (!_cursorRafPending) {
        _cursorRafPending = true;
        requestAnimationFrame(_updateCursorPosition);
    }
}

function _updateCursorPosition() {
    _cursorRafPending = false;
    if (!cachedCursorEl) cachedCursorEl = document.getElementById('chromeCursor');
    if (cachedCursorEl) {
        cachedCursorEl.style.transform = 'translate(' + _cursorX + 'px, ' + _cursorY + 'px)';
    }
}

let resizeTimeout;
function onWindowResize() {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
        MedallionSystem.updatePosition();
        if (radialPanelPhysics) radialPanelPhysics.updateBounds();
        if (CircuitGridMatrix.initialized) CircuitGridMatrix.onResize();
    }, 100);
}

function fadeDrone(targetOpacity) {
    AmbientHost.post({ type: 'droneFade', target: targetOpacity });
}

// ============================================
// PANEL EXPANSION SYSTEM
// ============================================

let currentExpandedPanel = null;
let isExpanded = false;
let isCollapsing = false;
let previousFocus = null;

// ============================================
// DIRECT URL + PAGE METADATA ROUTING
// ============================================

const EELRouteManager = {
    initialized: false,

    pages: {
        home: {
            title: 'EEL - Experimental Engineering Lab',
            description: 'The Experimental Engineering Lab at UNC-Chapel Hill connects undergraduate research, applied engineering, fabrication, immersive technology, and cross-campus collaboration.'
        },

        projects: {
            panelId: 'panel-projects',
            contentType: 'projects',
            route: 'research-teaching',
            title: 'Research & Teaching | EEL',
            description: 'Explore current EEL research projects, developing ideas, courses, and past work at UNC-Chapel Hill.'
        },

        people: {
            panelId: 'panel-people',
            contentType: 'people',
            route: 'members-collaborators',
            title: 'Members & Collaborators | EEL',
          description: 'Meet the EEL undergraduate research engineers, alumni, academic partners, and collaborators at UNC-Chapel Hill.'
        },

        about: {
            panelId: 'panel-about',
            contentType: 'about',
            route: 'eel-at-a-glance',
            title: 'EEL at a Glance | Experimental Engineering Lab',
            description: 'See the Experimental Engineering Lab’s impact, capabilities, history, and campus-wide research-engineering role at UNC-Chapel Hill.'
        },

               join: {
            panelId: 'panel-join',
            contentType: 'join',
            route: 'join-our-lab',
                        title: 'Get Involved | EEL',
           description: 'Join the EEL, collaborate on a research or engineering project, or support undergraduate research and lab development.'
        },

        currentProjects: {
            panelId: 'panel-projects',
            contentType: 'projects',
            title: 'Current Projects | EEL',
            description: 'Explore current undergraduate research and engineering projects in the Experimental Engineering Lab at UNC-Chapel Hill.'
        },

        developingProjects: {
            panelId: 'panel-projects',
            contentType: 'projects',
            title: 'Projects in Development | EEL',
            description: 'Explore research and engineering projects currently being developed in the Experimental Engineering Lab at UNC-Chapel Hill.'
        },

        courses: {
            panelId: 'panel-projects',
            contentType: 'projects',
            title: 'Courses & Academic Opportunities | EEL',
            description: 'Explore EEL courses and academic opportunities connecting hands-on engineering, undergraduate research, and research leadership at UNC-Chapel Hill.'
        },

        pastWork: {
            panelId: 'panel-projects',
            contentType: 'projects',
            title: 'Selected Past Work | EEL',
            description: 'Explore selected past research, engineering, and teaching projects from the Experimental Engineering Lab at UNC-Chapel Hill.'
        }
    },

    hashToPage: {
        'research-teaching': 'projects',
        'projects': 'projects',

        'current-projects': 'currentProjects',
        'projects-in-development': 'developingProjects',
        'courses': 'courses',
        'past-work': 'pastWork',

        'members-collaborators': 'people',
        'people': 'people',

        'eel-at-a-glance': 'about',
        'about': 'about',

        'join-our-lab': 'join',
        'join': 'join'
    },

    panelToHash: {
        'panel-projects': 'research-teaching',
        'panel-people': 'members-collaborators',
        'panel-about': 'eel-at-a-glance',
        'panel-join': 'join-our-lab'
    },

             init: function() {
        if (this.initialized) return;

        this.initialized = true;

        // Research & Teaching jump links navigate only inside the already-open
        // Projects panel. They should not go through the full panel router.
        document.addEventListener('click', (event) => {
            var link = event.target.closest('.research-jump-nav a[href^="#"]');

            if (!link) return;

            var hash = link.getAttribute('href').replace(/^#/, '').toLowerCase();
            var pageKey = this.getPageKeyForHash(hash);

            if (!pageKey) return;

            event.preventDefault();

            if (this.getHash() !== hash) {
                history.pushState(
                    { eelSection: hash },
                    '',
                    '#' + hash
                );
            }

            this.updateMetadata(pageKey);
            this.scrollToCurrentHash(hash);
        });

        // Handle browser Back/Forward navigation.
        window.addEventListener('popstate', () => this.handleLocation());

        this.handleLocation();
    },
       getHash: function() {
        var rawHash = window.location.hash.replace(/^#/, '');

        try {
            return decodeURIComponent(rawHash).toLowerCase();
        } catch (error) {
            return rawHash.toLowerCase();
        }
    },

    getPageKeyForHash: function(hash) {
        return this.hashToPage[hash] || null;
    },

    setMetaContent: function(selector, value) {
        var element = document.querySelector(selector);

        if (element) {
            element.setAttribute('content', value);
        }
    },

    updateMetadata: function(pageKey) {
        var page = this.pages[pageKey] || this.pages.home;

        document.title = page.title;

        this.setMetaContent(
            'meta[name="description"]',
            page.description
        );

        this.setMetaContent(
            'meta[property="og:title"]',
            page.title
        );

        this.setMetaContent(
            'meta[property="og:description"]',
            page.description
        );

        this.setMetaContent(
            'meta[property="og:url"]',
            window.location.href
        );

        this.setMetaContent(
            'meta[name="twitter:title"]',
            page.title
        );

        this.setMetaContent(
            'meta[name="twitter:description"]',
            page.description
        );
    },

    updateMetadataForCurrentHash: function() {
        var hash = this.getHash();
        var pageKey = this.getPageKeyForHash(hash);

        this.updateMetadata(pageKey || 'home');
    },

    setPanelRoute: function(panelId) {
        var hash = this.panelToHash[panelId];

        if (!hash) return;

        if (this.getHash() !== hash) {
            history.pushState(
                { eelPanel: panelId },
                '',
                '#' + hash
            );
        }

        this.updateMetadata(
            this.getPageKeyForHash(hash)
        );
    },

    clearRoute: function() {
        history.replaceState(
            { eelPanel: null },
            '',
            window.location.pathname + window.location.search
        );

        this.updateMetadata('home');
    },

           scrollToCurrentHash: function(hash) {
        hash = hash || this.getHash();

        requestAnimationFrame(function() {
            _getExpandedEls();

            if (!_cachedExpandedContent) return;

            // Main Research & Teaching route returns to the top.
            if (!hash || hash === 'research-teaching' || hash === 'projects') {
                _cachedExpandedContent.scrollTop = 0;
                return;
            }

            var target = document.getElementById(hash);

            if (!target || !_cachedExpandedContent.contains(target)) return;

            // Calculate the target position inside #expandedContent without
            // scrollIntoView(), which can also move outer ancestors/viewport.
            var targetTop = 0;
            var node = target;

            while (node && node !== _cachedExpandedContent) {
                targetTop += node.offsetTop || 0;
                node = node.offsetParent;
            }

            // Fallback if the offsetParent chain does not reach the scroll box.
            if (node !== _cachedExpandedContent) {
                var contentRect = _cachedExpandedContent.getBoundingClientRect();
                var targetRect = target.getBoundingClientRect();

                targetTop =
                    _cachedExpandedContent.scrollTop +
                    targetRect.top -
                    contentRect.top;
            }

            var jumpNav =
                _cachedExpandedContent.querySelector('.research-jump-nav');

            var stickyOffset =
                jumpNav ? jumpNav.offsetHeight + 16 : 16;

            _cachedExpandedContent.scrollTo({
                top: Math.max(0, targetTop - stickyOffset),
                behavior: 'auto'
            });
        });
    },


    handleLocation: function() {
        var hash = this.getHash();
        var pageKey = this.getPageKeyForHash(hash);

        if (!pageKey) {
            this.updateMetadata('home');

            if (isExpanded && !isCollapsing) {
                collapsePanel(true);
            }

            return;
        }

        var page = this.pages[pageKey];

        this.updateMetadata(pageKey);

        if (isCollapsing) {
            setTimeout(
                () => this.handleLocation(),
                950
            );

            return;
        }

        if (!isExpanded) {
            expandPanel(
                page.panelId,
                page.contentType,
                { fromRoute: true }
            );

            this.scrollToCurrentHash();

            return;
        }

        if (currentExpandedPanel === page.panelId) {
            this.scrollToCurrentHash();
            return;
        }

        collapsePanel(true);

        setTimeout(
            () => this.handleLocation(),
            950
        );
    }
};

// Content cache — generate HTML once, reuse on subsequent opens
const _contentCache = {};
const EELStats = {
    studentCount: 0,
        projectCount: 0,
    currentProjectCount: 0,
    developingProjectCount: 0,
    courseCount: 0,
    collaboratorCount: 0,
    collaboratingAreaNames: [],
    majorCounts: []
};

// Use the same records that populate the content panels.
function updateCardStats() {
    if (!_contentCache.projects) {
        _contentCache.projects = getProjectsContent();
    }

    if (!_contentCache.people) {
        _contentCache.people = getPeopleContent();
    }

    const counts = {
        projects: EELStats.projectCount,
        courses: EELStats.courseCount,
        students: EELStats.studentCount,
        majors: EELStats.majorCounts.length
    };

    document.querySelectorAll('[data-eel-count]').forEach(function(element) {
        const key = element.getAttribute('data-eel-count');

        if (Object.prototype.hasOwnProperty.call(counts, key)) {
            element.textContent = String(counts[key]);
        }
    });
}
// Cached nav panel NodeList (set once after DOM ready)
let _cachedNavPanels = null;
function getCachedNavPanels() {
    if (!_cachedNavPanels) _cachedNavPanels = document.querySelectorAll('.nav-panel');
    return _cachedNavPanels;
}

// Cache expanded panel DOM elements
let _cachedExpandedOverlay = null;
let _cachedExpandedContainer = null;
let _cachedExpandedContent = null;
let _cachedGlassContainer = null;
let _cachedCloseBtn = null;

function _getExpandedEls() {
    if (!_cachedExpandedOverlay) {
        _cachedExpandedOverlay = document.getElementById('expandedOverlay');
        _cachedExpandedContainer = document.getElementById('expandedContainer');
        _cachedExpandedContent = document.getElementById('expandedContent');
        _cachedGlassContainer = _cachedExpandedContainer.querySelector('.expanded-glass-container');
        _cachedCloseBtn = document.getElementById('closeBtn');
    }
}

// Pause/resume background animation systems during panel expansion
// to free up CPU/GPU for the morph transition
let _bgSystemsPaused = false;
let _cachedBgAnimEls = null;

function _getBgAnimEls() {
    if (!_cachedBgAnimEls) {
        _cachedBgAnimEls = document.querySelectorAll('.chrome-title, .subtitle, .tagline, .central-medallion, .blob-primary, .blob-secondary, .blob-tertiary, .blob-accent-1, .blob-accent-2, .chrome-grid');
    }
    return _cachedBgAnimEls;
}

function _pauseBackgroundSystems() {
    _bgSystemsPaused = true;
    AmbientHost.setBgPaused(true);
    var bgEls = _getBgAnimEls();
    for (var i = 0; i < bgEls.length; i++) bgEls[i].style.animationPlayState = 'paused';
}

function _resumeBackgroundSystems() {
    _bgSystemsPaused = false;
    AmbientHost.setBgPaused(false);
    wakeScene();
    var bgEls = _getBgAnimEls();
    for (var i = 0; i < bgEls.length; i++) bgEls[i].style.animationPlayState = '';
}

// Compute the final expanded rectangle inside the currently visible viewport.
function _getExpandedTargetRect() {
    var viewport = window.visualViewport;

    var vw = viewport ? viewport.width : window.innerWidth;
    var vh = viewport ? viewport.height : window.innerHeight;

    // A zoomed visual viewport can be offset inside the layout viewport.
    // Fixed-position coordinates must include these offsets.
    var viewportLeft = viewport ? viewport.offsetLeft : 0;
    var viewportTop = viewport ? viewport.offsetTop : 0;

    var isMobile =
        document.body.classList.contains('mobile-portrait') ||
        vw <= 768;

    if (isMobile) {
        return {
            left: viewportLeft + 8,
            top: viewportTop + 8,
            width: Math.max(0, vw - 16),
            height: Math.max(0, vh - 16)
        };
    }

    return {
        left: viewportLeft + (vw * 0.055),
        top: viewportTop + (vh * 0.055),
        width: vw * 0.89,
        height: vh * 0.89
    };
}

// Recenter and resize an already-open panel whenever browser zoom,
// viewport size, or the visible viewport position changes.
var _expandedViewportRaf = 0;

function _syncExpandedPanelToViewport() {
    if (
        !isExpanded ||
        isCollapsing ||
        !_cachedExpandedContainer ||
        !_cachedExpandedContainer.classList.contains('expanded')
    ) {
        return;
    }

    if (_expandedViewportRaf) {
        cancelAnimationFrame(_expandedViewportRaf);
    }

    _expandedViewportRaf = requestAnimationFrame(function() {
        _expandedViewportRaf = 0;

        if (
            !isExpanded ||
            isCollapsing ||
            !_cachedExpandedContainer
        ) {
            return;
        }

        var target = _getExpandedTargetRect();

        _cachedExpandedContainer.style.left = target.left + 'px';
        _cachedExpandedContainer.style.top = target.top + 'px';
        _cachedExpandedContainer.style.width = target.width + 'px';
        _cachedExpandedContainer.style.height = target.height + 'px';
        _cachedExpandedContainer.style.transform =
            'translate3d(0, 0, 0) scale(1, 1)';
    });
}

window.addEventListener(
    'resize',
    _syncExpandedPanelToViewport,
    { passive: true }
);

if (window.visualViewport) {
    window.visualViewport.addEventListener(
        'resize',
        _syncExpandedPanelToViewport,
        { passive: true }
    );

    window.visualViewport.addEventListener(
        'scroll',
        _syncExpandedPanelToViewport,
        { passive: true }
    );
}

function expandPanel(panelId, contentType, routeOptions) {
    if (isExpanded || isCollapsing) return;

    routeOptions = routeOptions || {};

    isExpanded = true;
    currentExpandedPanel = panelId;
    previousFocus = document.activeElement;

    if (!routeOptions.fromRoute) {
        EELRouteManager.setPanelRoute(panelId);
    } else {
        EELRouteManager.updateMetadataForCurrentHash();
    }

    _getExpandedEls();
    var panel = document.getElementById(panelId);
    var expandedOverlay = _cachedExpandedOverlay;
    var expandedContainer = _cachedExpandedContainer;
    var expandedContent = _cachedExpandedContent;
    var glassContainer = _cachedGlassContainer;

    var panelRect = panel.getBoundingClientRect();
    var panelData = radialPanelPhysics.panels.get(panelId);
    if (panelData) panelData.physicsDisabled = true;

    // FLIP technique: compute target rect, then use transform to animate
    var target = _getExpandedTargetRect();

        expandedContainer.inert = false;
    expandedContainer.removeAttribute('aria-hidden');

    // Set the container to the target final size/position (no transition yet)
    expandedContainer.style.left = target.left + 'px';
    expandedContainer.style.top = target.top + 'px';
    expandedContainer.style.width = target.width + 'px';
    expandedContainer.style.height = target.height + 'px';
    expandedContainer.style.opacity = '1';

        var isMobileExpand =
        document.body.classList.contains('mobile-portrait') ||
        window.innerWidth <= 768;

    if (isMobileExpand) {
        // On mobile, open directly at the final expanded size.
        // Avoid displaying page content inside the small navigation-card
        // dimensions during the desktop FLIP animation.
        expandedContainer.style.transform =
            'translate3d(0, 0, 0) scale(1, 1)';
    } else {
        // Desktop FLIP animation: transform from the final target
        // back to the originating navigation panel.
        var scaleX = panelRect.width / target.width;
        var scaleY = panelRect.height / target.height;
        var translateX = panelRect.left - target.left;
        var translateY = panelRect.top - target.top;

        expandedContainer.style.transform =
            'translate3d(' + translateX + 'px, ' +
            translateY + 'px, 0) scale(' +
            scaleX + ', ' + scaleY + ')';
    }

     // Load the selected panel content.
    loadContent(contentType, expandedContent);

    // Every newly opened main panel must begin at its first line.
    expandedContent.scrollTop = 0;

    // Reset it again after the newly inserted content has been laid out.
    // Section routes may deliberately reposition it afterward.
    requestAnimationFrame(function() {
        expandedContent.scrollTop = 0;
    });
    TetherSystem.fadeOut();
    fadeDrone(0);

    expandedOverlay.style.pointerEvents = '';
    expandedOverlay.classList.add('active');
    expandedContainer.style.pointerEvents = '';

    // Pause background CSS animations to free CPU/GPU during morph
    _pauseBackgroundSystems();

    // Commit the inverted position so the browser has a "from" state
    expandedContainer.offsetHeight;

    // Enable transform transition
    expandedContainer.classList.add('morphing');

    requestAnimationFrame(function() {
        // Animate to identity transform (the final expanded position)
        expandedContainer.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
        expandedContainer.classList.add('expanded');

        // Fade out background elements simultaneously with the morph
        fadeOutElements();
        panel.classList.add('hidden');
        panel.setAttribute('aria-expanded', 'true');
    });

    // Use transitionend for reliable timing instead of setTimeout
    var _expandCleanedUp = false;
    function _onExpandEnd(e) {
        if (_expandCleanedUp || e.target !== expandedContainer) return;
        _expandCleanedUp = true;
        expandedContainer.removeEventListener('transitionend', _onExpandEnd);
        if (_cachedCloseBtn && isExpanded && !isCollapsing &&
    currentExpandedPanel === panelId) {
    _cachedCloseBtn.focus({ preventScroll: true });
}
        glassContainer.classList.add('blur-active');
    }
    expandedContainer.addEventListener('transitionend', _onExpandEnd);
    // Fallback timeout in case transitionend doesn't fire (e.g. tab hidden)
    setTimeout(function() {
        if (!_expandCleanedUp) {
            _expandCleanedUp = true;
            expandedContainer.removeEventListener('transitionend', _onExpandEnd);
          if (_cachedCloseBtn && isExpanded && !isCollapsing &&
    currentExpandedPanel === panelId) {
    _cachedCloseBtn.focus({ preventScroll: true });
}
            glassContainer.classList.add('blur-active');
        }
    }, 900);

    getCachedNavPanels().forEach(function(p) { p.style.pointerEvents = 'none'; });
}

function collapsePanel(fromRoute) {
    if (!isExpanded || isCollapsing) return;
    isCollapsing = true;

    // A user-initiated close returns the URL to the homepage.
    // Router-initiated collapses keep the destination hash intact.
    if (!fromRoute) {
        EELRouteManager.clearRoute();
    }

    _getExpandedEls();
    var expandedOverlay = _cachedExpandedOverlay;
    var expandedContainer = _cachedExpandedContainer;
    var panel = document.getElementById(currentExpandedPanel);
    var glassContainer = _cachedGlassContainer;

    if (!panel || !expandedOverlay || !expandedContainer) {
        isExpanded = false;
        isCollapsing = false;
        currentExpandedPanel = null;
        getCachedNavPanels().forEach(function(p) {
            p.style.pointerEvents = '';
            p.classList.remove('hidden');
        });
        return;
    }

    var collapsedPanelId = currentExpandedPanel;

    if (radialPanelPhysics && radialPanelPhysics.panels) {
        radialPanelPhysics.panels.forEach(function(panelData, panelId) {
            if (radialPanelPhysics.draggedPanel !== panelId) panelData.isDragging = false;
        });
        radialPanelPhysics.draggedPanel = null;
    }

    // Remove blur immediately — don't run backdrop-filter during collapse morph
    glassContainer.classList.remove('blur-active');

    // FLIP reverse: compute the panel's current position, then transform to it
    var panelRect = panel.getBoundingClientRect();
    var containerRect = expandedContainer.getBoundingClientRect();

    // The container is at its expanded position. Compute transform to shrink to panel.
    var scaleX = panelRect.width / containerRect.width;
    var scaleY = panelRect.height / containerRect.height;
    var translateX = panelRect.left - containerRect.left;
    var translateY = panelRect.top - containerRect.top;

    expandedContainer.classList.remove('expanded');

    requestAnimationFrame(function() {
        // Animate transform from identity to the panel's position
        expandedContainer.style.transform = 'translate3d(' + translateX + 'px, ' + translateY + 'px, 0) scale(' + scaleX + ', ' + scaleY + ')';

        // Resume background systems so the background animates during fade-in
        _resumeBackgroundSystems();

        fadeInElements();
        panel.classList.remove('hidden');
        panel.setAttribute('aria-expanded', 'false');
        TetherSystem.fadeIn();
        fadeDrone(1);

        setTimeout(function() {
            getCachedNavPanels().forEach(function(p) { p.style.pointerEvents = ''; });
        }, 50);
    });

    // Cleanup after transition completes
    var _collapseCleanedUp = false;
    function _onCollapseEnd(e) {
        if (_collapseCleanedUp || e.target !== expandedContainer) return;
        _collapseCleanedUp = true;
        expandedContainer.removeEventListener('transitionend', _onCollapseEnd);
        _collapseCleanup();
    }
    expandedContainer.addEventListener('transitionend', _onCollapseEnd);

    function _collapseCleanup() {
        expandedOverlay.classList.remove('active');
        expandedContainer.classList.remove('morphing');
        expandedContainer.style.opacity = '0';
        expandedContainer.style.transform = '';
        expandedOverlay.style.pointerEvents = 'none';
        expandedContainer.style.pointerEvents = 'none';
        // Park the page (its layout stays cached for the next open).
        PagePrerender.parkAll();

        var panelData = radialPanelPhysics.panels.get(collapsedPanelId);
        if (panelData) {
            panelData.physicsDisabled = false;
            panelData.isDragging = false;
        }

               const focusTarget =
            previousFocus &&
            previousFocus !== document.body &&
            previousFocus.isConnected &&
            !expandedContainer.contains(previousFocus)
                ? previousFocus
                : panel;

        if (focusTarget && focusTarget.focus) {
            focusTarget.focus({ preventScroll: true });
        }
        previousFocus = null;

        isExpanded = false;
        isCollapsing = false;
        currentExpandedPanel = null;

        // Keep the (transparent, pointer-transparent) container in place for the next open.
        _sizeClosedExpandedContainer();
    }

    // Fallback timeout in case transitionend doesn't fire
    setTimeout(function() {
        if (!_collapseCleanedUp) {
            _collapseCleanedUp = true;
            expandedContainer.removeEventListener('transitionend', _onCollapseEnd);
            _collapseCleanup();
        }
    }, 900);
}

// Cache frequently accessed elements for fade operations
let _cachedSiteTitle = null;
let _cachedSiteSubtitle = null;
let _cachedSiteTagline = null;
let _cachedMedallion = null;
let _cachedDroneCanvas = null;
let _cachedNebula = null;
let _cachedChromeGrid = null;

function _getFadeEls() {
    if (!_cachedSiteTitle) {
        _cachedSiteTitle = document.getElementById('siteTitle');
        _cachedSiteSubtitle = document.getElementById('siteSubtitle');
        _cachedSiteTagline = document.getElementById('siteTagline');
        _cachedMedallion = document.getElementById('centralMedallion');
        _cachedDroneCanvas = document.getElementById('drone-canvas');
        _cachedNebula = document.querySelector('.organic-nebula');
        _cachedChromeGrid = document.querySelector('.chrome-grid');
    }
}

function fadeOutElements() {
    _getFadeEls();
    // Fade out the UI elements (title, subtitle, tagline, medallion, panels)
    _cachedSiteTitle.classList.add('hidden');
    _cachedSiteSubtitle.classList.add('hidden');
    if (_cachedSiteTagline) _cachedSiteTagline.classList.add('hidden');
    _cachedMedallion.classList.add('hidden');
    getCachedNavPanels().forEach(panel => {
        if (panel.id !== currentExpandedPanel) panel.classList.add('hidden');
    });
    // Fade out the full background scene (canvas, nebula blobs, chrome grid)
    if (_cachedDroneCanvas) _cachedDroneCanvas.classList.add('bg-hidden');
    if (_cachedNebula) _cachedNebula.classList.add('bg-hidden');
    if (_cachedChromeGrid) _cachedChromeGrid.classList.add('bg-hidden');
}

function fadeInElements() {
    _getFadeEls();
    _cachedSiteTitle.classList.remove('hidden');
    _cachedSiteSubtitle.classList.remove('hidden');
    if (_cachedSiteTagline) _cachedSiteTagline.classList.remove('hidden');
    _cachedMedallion.classList.remove('hidden');
    getCachedNavPanels().forEach(panel => {
        panel.style.opacity = '';
        panel.style.pointerEvents = '';
        panel.classList.remove('hidden');
    });
    // Restore background scene
    if (_cachedDroneCanvas) _cachedDroneCanvas.classList.remove('bg-hidden');
    if (_cachedNebula) _cachedNebula.classList.remove('bg-hidden');
    if (_cachedChromeGrid) _cachedChromeGrid.classList.remove('bg-hidden');
}

function _contentHtml(contentType) {
    if (!_contentCache[contentType]) {
        switch(contentType) {
            case 'projects': _contentCache[contentType] = getProjectsContent(); break;
            case 'people': _contentCache[contentType] = getPeopleContent(); break;
            case 'about': _contentCache[contentType] = getAboutContent(); break;
            case 'join': _contentCache[contentType] = getJoinContent(); break;
            default: _contentCache[contentType] = '<p>Content coming soon...</p>';
        }
    }
    return _contentCache[contentType];
}

// ============================================
// PRE-RENDERED PAGES
// ============================================
// Each expanded page is built and laid out ahead of time (while the site is
// idle), then parked with content-visibility: hidden, which keeps its layout
// cached. Opening a page only un-parks it, so the morph animation is not
// preceded by a long HTML build + layout on the main thread.

const PagePrerender = {
    pages: {},
    order: ['projects', 'people', 'about', 'join'],
    active: null,
    _scheduled: false,

    container: function() {
        _getExpandedEls();
        return _cachedExpandedContent;
    },

    build: function(contentType, warm) {
        if (this.pages[contentType]) return this.pages[contentType];
        const container = this.container();
        if (!container) return null;
        const page = document.createElement('div');
        page.className = 'expanded-page';
        page.dataset.page = contentType;
        page.innerHTML = _contentHtml(contentType);
               page.inert = true;
        if (!warm) page.classList.add('is-parked');
        container.appendChild(page);
        if (warm) {
            // Lay it out (invisibly: the closed container is transparent and
            // off-screen) and run one park/unpark cycle, after which Blink
            // keeps the parked subtree's layout and un-parking is ~free.
            void page.offsetHeight;
            page.classList.add('is-parked');
            void container.offsetHeight;
            page.classList.remove('is-parked');
            void page.offsetHeight;
            page.classList.add('is-parked');
        }
        this.pages[contentType] = page;
        return page;
    },

    // Un-park a page while the user is pointing at its panel, so the
    // browser paints it before the click.
    preview: function(contentType) {
        if (isExpanded || isCollapsing || this.active === contentType) return;
        _sizeClosedExpandedContainer();
        this.lockFocus(this.activate(contentType));
    },

    // While a page is previewed in the closed (invisible) container, its
    // links must not be reachable with Tab. Only tabindex changes here, which
    // no style depends on, so restoring it at open costs no restyle/repaint.
    FOCUSABLE: 'a[href], button, input, select, textarea, [tabindex]',

    lockFocus: function(page) {
        if (!page || page._focusLocked) return;
        page._focusLocked = true;
        page.querySelectorAll(this.FOCUSABLE).forEach(function(el) {
            if (el.hasAttribute('data-eel-tabindex')) return;
            el.setAttribute('data-eel-tabindex', el.getAttribute('tabindex') === null ? '' : el.getAttribute('tabindex'));
            el.setAttribute('tabindex', '-1');
        });
    },

    unlockFocus: function(page) {
        if (!page || !page._focusLocked) return;
        page._focusLocked = false;
        page.querySelectorAll('[data-eel-tabindex]').forEach(function(el) {
            const v = el.getAttribute('data-eel-tabindex');
            if (v === '') el.removeAttribute('tabindex'); else el.setAttribute('tabindex', v);
            el.removeAttribute('data-eel-tabindex');
        });
    },

     activate: function(contentType) {
        const page = this.build(contentType, false);

        for (const key in this.pages) {
            const inactive = key !== contentType;
            this.pages[key].classList.toggle('is-parked', inactive);
            this.pages[key].inert = inactive;
        }

        this.active = contentType;
        return page;
    },

    parkAll: function() {
        for (const key in this.pages) {
            this.pages[key].classList.add('is-parked');
            this.pages[key].inert = true;
        }

        this.active = null;
    },
    idle: function(cb) {
        if (window.requestIdleCallback) window.requestIdleCallback(cb, { timeout: 4000 });
        else setTimeout(cb, 300);
    },

    // Let each page paint once while the closed container is transparent,
    // so first-time paint work (glyph rasterisation etc.) happens now rather
    // than on the first click.
    paintWarm: function() {
        const queue = this.order.slice();
        const next = () => {
            if (!queue.length) { if (!isExpanded && !isCollapsing) this.parkAll(); return; }
            if (isExpanded || isCollapsing) return;
            this.preview(queue.shift());
            requestAnimationFrame(() => requestAnimationFrame(() => this.idle(next)));
        };
        this.idle(next);
    },

    // Font loads, theme switches and resizes invalidate the parked layouts;
    // redo that work in idle time (one page per idle period) rather than at
    // the moment a page is opened.
    rewarm: function() {
        clearTimeout(this._rewarmTimer);
        this._rewarmTimer = setTimeout(() => {
            const queue = Object.keys(this.pages);
            const next = () => {
                if (!queue.length) return;
                if (isExpanded || isCollapsing) { setTimeout(() => this.idle(next), 1000); return; }
                const key = queue.shift();
                const page = this.pages[key];
                const container = this.container();
                page.classList.remove('is-parked');
                void container.offsetHeight;
                page.classList.add('is-parked');
                this.idle(next);
            };
            this.idle(next);
        }, 200);
    },

    // Touch screens have no hover: pre-paint the page of the panel that is
    // scrolled into view instead (it is the one about to be tapped).
    watchVisiblePanels: function() {
        if (this._observer || typeof IntersectionObserver === 'undefined') return;
        let pending = null;
        this._observer = new IntersectionObserver((entries) => {
            if (!RuntimeVisibility.mobilePortrait) return;
            let best = null;
            entries.forEach((e) => { if (e.isIntersecting && e.intersectionRatio >= 0.6 && (!best || e.intersectionRatio > best.intersectionRatio)) best = e; });
            if (!best) return;
            pending = best.target.dataset.contentType;
            this.idle(() => { if (pending) this.preview(pending); pending = null; });
        }, { threshold: [0.6, 0.9] });
        document.querySelectorAll('.nav-panel').forEach((panel) => this._observer.observe(panel));
    },

    // Build the remaining pages one per idle period, only while closed,
    // once the web fonts are in (they change text metrics).
    scheduleIdleBuild: function() {
        if (this._scheduled) return;
        this._scheduled = true;
        const next = () => {
            const missing = this.order.find((t) => !this.pages[t]);
            if (!missing) { this.paintWarm(); this.watchVisiblePanels(); return; }
            if (isExpanded || isCollapsing) { setTimeout(() => this.idle(next), 1000); return; }
            _sizeClosedExpandedContainer();
            this.build(missing, true);
            this.idle(next);
        };
        const fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
        fontsReady.then(() => this.idle(next));
        if (document.fonts && document.fonts.addEventListener) {
            document.fonts.addEventListener('loadingdone', () => this.rewarm());
        }
        window.addEventListener('themechange', () => this.rewarm());
    }
};

// Keep the closed container where and how big it will open, so pre-built
// pages are laid out at their final width and a previewed page is already
// painted. It stays fully transparent, ignores the pointer, is hidden from
// assistive technology, and its previewed page is taken out of the tab order.
function _sizeClosedExpandedContainer() {
    _getExpandedEls();
    if (!_cachedExpandedContainer || isExpanded || isCollapsing) return;
    const c = _cachedExpandedContainer;
    const target = _getExpandedTargetRect();
    c.style.left = target.left + 'px';
    c.style.top = target.top + 'px';
    c.style.width = target.width + 'px';
    c.style.height = target.height + 'px';
       c.inert = true;
    c.setAttribute('aria-hidden', 'true');
}

window.addEventListener('resize', () => {
    clearTimeout(_sizeClosedExpandedContainer._t);
    _sizeClosedExpandedContainer._t = setTimeout(() => {
        _sizeClosedExpandedContainer();
        PagePrerender.rewarm();
    }, 150);
}, { passive: true });

function loadContent(contentType, container) {
    const page = PagePrerender.activate(contentType);
    PagePrerender.unlockFocus(page);

    page.querySelectorAll('img[src]').forEach(function(image) {
        if (image.dataset.retryAttached) return;
        image.dataset.retryAttached = 'true';
        let attempts = 0;

        function retryImage() {
            if (attempts >= 2) return;
            attempts += 1;
            setTimeout(function() {
                if (!image.isConnected || image.naturalWidth > 0) return;
                const src = image.getAttribute('src');
                image.removeAttribute('src');
                image.setAttribute('src', src);
            }, attempts * 1000);
        }

        image.addEventListener('error', retryImage);
        if (image.complete && image.naturalWidth === 0) retryImage();
    });
}

function getProjectsContent() {
    const currentProjects = [
        {
            title: 'Boundary-Aware Redirected Walking in Virtual Reality',
                                   image: 'images/RedirectedWalkingNepal.webp',
                      imageAlt: 'Student testing the EEL redirected-walking virtual reality system',
            body: [
                `Redirected walking lets people explore virtual places that are larger than the room they’re in. The EEL uses a detailed 3D reconstruction of the Swayambhu temple complex in Nepal to study how someone wearing a headset can walk around the stupa at its real-world scale while following a much smaller path in the lab.`,
                `The system makes small adjustments to the virtual scene in response to the walker’s position. The team is studying whether cues that fit naturally into the setting, such as a monkey running past, can draw the walker’s attention at the right moment and help steer them away from the edge of the physical walking area.`
            ],
            collaboration: 'Religious Studies'
        },
        {
            title: 'Scalable 3D Environment Optimization',
                        image: 'images/3DEnvironment.webp',
            imageAlt: 'Large-scale three-dimensional environment captured in Nepal',
            body: [
                `Fieldwork at Swayambhu in Nepal produced more than 500 gigabytes of photographs, laser-scanned point clouds, and aerial imagery. The resulting photogrammetry model contains approximately 3.6 billion triangles, making it far too large for conventional computers or VR headsets to display directly.`,
                `Students are comparing photogrammetry, Neural Radiance Fields, and 3D Gaussian Splatting to determine how very large environments can be represented efficiently without losing their essential visual detail. Preliminary results suggest that a hybrid workflow may provide the best combination of image quality, real-time performance, and portability across VR and conventional computing platforms.`
            ],
                       collaboration: 'Religious Studies',
                        link: 'https://college.unc.edu/2026/12/from-the-field-to-the-classroom/',
            linkText: 'College of Arts and Sciences: From the field to the classroom',
            secondLink: 'https://research.unc.edu/story/blueprints-for-preservation/',
            secondLinkText: 'UNC Research: Blueprints for Preservation',
            thirdLink: 'https://www.unc.edu/discover/tar-heel-team-begins-preservation-of-ancient-nepal-temple/',
            thirdLinkText: 'UNC-Chapel Hill: Tar Heel team begins preservation of ancient Nepal temple'
        },
             {
            title: 'Interactive 3D Heritage Explorer',
            image: 'images/HeritageExplorer.webp',
            imageAlt: 'Interactive 3D Heritage Explorer environment based on the Swayambhu heritage site in Nepal',
            body: [
                              `The Interactive 3D Heritage Explorer lets visitors explore a digital reconstruction of Swayambhu in Nepal on a desktop computer. Built in Unreal Engine, the application uses the EEL’s field scans and photographs to recreate key parts of the site. Visitors can move through the scene and see how shrines, monuments, and pathways relate to one another.`,
                `The explorer combines the 3D environment with interpretive material about the site. It gives students, researchers, and the public a way to study details and spatial relationships that are difficult to convey through photographs or maps alone.`
            ],
            collaboration: 'Religious Studies'
        },
        {
            title: 'PAWS: SPOT Assistive Navigation Robot',
                        image: 'images/SPOT.webp',
            imageAlt: 'Boston Dynamics SPOT robot used for the PAWS assistive navigation project',
            body: [
                           `PAWS, or Personal Autonomous Walking Support, explores how a Boston Dynamics Spot robot could guide a person with a visual impairment through an indoor space. The team has demonstrated voice-controlled navigation to named locations on a map of Sitterson Hall. Spot uses its map to determine where it is without GPS, and LiDAR helps it detect obstacles along the route.`,
                `The team is pairing that navigation system with a support handle designed to stop the robot when the user lets go. The goal is to bring spoken destination requests, obstacle detection, and physical guidance together so a user can ask Spot to guide them through the building.`
            ]
        },
        {
            title: 'Recreating Fred Brooks’s Office in Virtual Reality',
                        image: 'images/BrooksVR.webp',
            imageAlt: 'Photogrammetry reconstruction of Frederick P. Brooks Jr.’s office',
            body: [
                             `This project preserves the office of Frederick P. Brooks Jr. as a space visitors can explore in virtual reality. Students photographed the office and its furnishings from multiple angles, then used photogrammetry to reconstruct the room and individual objects. They simplified the meshes and cleaned up the textures so the room could run interactively while retaining the details that make it recognizable.`,
                `The team brought the room and furnishings together in a Unity VR demo. The project uses a room with many different objects and materials to explore how an existing space can be documented, reconstructed, and made accessible as an immersive experience.`
            ]
        },
        {
            title: 'Finger-Position Optimization for Swimming',
                        image: 'images/SwimmerHand.webp',
            imageAlt: 'Experimental hand models used to study swimming performance',
            body: [
                             `Small changes in finger spacing and wrist angle can affect how much force a swimmer’s hand produces during a stroke. The team uses 3D-printed hand models, pressure measurements, and flow visualization to study how water moves around the hand and between the fingers.`,
                `The team has fabricated a new four-finger test rig to compare finger positions under controlled conditions. The goal is to determine which positions produce more useful propulsive force and whether those findings can inform technique for competitive swimmers.`
            ],
            collaboration: 'Applied Mathematics, Exercise and Sport Science, and the U.S. Olympic Swim Team',
            link: 'https://www.unc.edu/posts/2024/08/06/tar-heel-experts-unlock-science-behind-swimming/',
            linkText: 'Read the Carolina story about the science behind swimming'
        },
        {
            title: 'Hand-Position Tracking Glove',
                        image: 'images/SwimmerGlove.webp',
            imageAlt: 'Hand-position tracking glove with flex sensors and embedded electronics',
            body: [
                               `Originally developed to study a swimmer’s hand position, this low-cost glove now also supports research into hand rehabilitation. Ten flex sensors measure how the fingers bend and spread. An Arduino Nano 33 BLE collects the sensor readings, and a hand model in Unity mirrors the wearer’s movements in real time.`,
                `The team is refining the glove so it can track a patient’s hand movements during exercises between physical therapy visits. That could give therapists a clearer picture of how a patient’s range of motion changes over time. Students are improving calibration and thumb tracking and designing a custom circuit board to make the glove easier to wear.`
            ],
            collaboration: 'Applied Mathematics, Exercise and Sport Science, and the U.S. Olympic Swim Team'
        },
        {
            title: 'Biologically Driven Autonomous Vehicle Research',
                       image: 'images/AutonomousVehicle.webp',
            imageAlt: 'Biologically controlled autonomous vehicle developed in the EEL',
            body: [
                               `This project investigates how movement and other biological signals can control a robotic vehicle. In the prototype, a camera tracks a goldfish in a tank mounted on an RC car. The software divides the tank into nine zones and translates the fish’s position into steering and throttle commands. An onboard touchscreen lets the operator start and stop the system without a separate laptop or remote control.`,
                `LiDAR monitors the area in front of the vehicle, and infrared sensors monitor the rear. These sensors can override movement commands when obstacles are detected. The goldfish provides a way to test the control system with a variable biological input. The same approach could be adapted to inputs such as eye movements, muscle signals, or gestures.`
            ]
        },
        {
            title: 'Acoustic Communication for an Underwater Manta Ray Robot Swarm',
                        image: 'images/MantaRay.webp',
            imageAlt: 'CAD rendering of an underwater manta ray robot design',
            body: [
                `Students are developing low-cost underwater robots inspired by manta rays that could eventually work together to map the seafloor or collect environmental measurements. The current research focuses on underwater acoustic communication using piezoelectric transducers and communication protocols designed for a swarm of robots.`,
                `The project also includes the design and fabrication of PETG bodies, flexible TPU fins, servo-driven propulsion, adjustable buoyancy systems, and waterproof electronics. Future versions could carry cameras, water-quality sensors, or other scientific instruments.`
            ]
        },
        {
            title: 'Mixed-Reality Motorcycle Assembly Training',
                        image: 'images/MotorcycleAR.webp',
            imageAlt: 'Mixed-reality instructions guiding a motorcycle assembly task',
            body: [
                              `This project explores how mixed reality can guide someone through a mechanical assembly task. The prototype, built in Unity for the Meta Quest 3, guides users through installing a motorcycle’s front wheel. Reference markers align the instructions with the physical motorcycle, and depth sensing lets real components occlude the overlays so they appear in the correct place.`,
                `The headset shows which tools and parts are needed, where each part goes, and what to do next. Users confirm each step with a hand gesture, keeping their hands free to work. The motorcycle serves as a test case for using mixed reality to teach other hands-on assembly and maintenance tasks.`
            ]
        },
        {
            title: 'Augmented Aurality',
                        image: 'images/AugmentedAurality.webp',
            imageAlt: 'Wearable augmented-hearing prototype developed in the EEL',
            body: [
                              `Augmented Aurality explores how wearable technology can help someone focus on a speaker in a noisy room. An array of eight microphones captures sound from different directions, and a Teensy processor uses beamforming and a signal-processing method called imaginary boosting to emphasize sound from the direction the wearer wants to hear.`,
                `The team has built custom circuit boards and a glasses-mounted test assembly to study how well the system separates a target voice from nearby conversations. The project brings the audio processing and electronics together in a wearable prototype for future assistive-listening research.`
                            ],        
                collaboration: 'Computer Science',
            link: 'https://www.visualcomputing.ai/',
            linkText: 'Visual Computing and Augmented Intelligence Lab (VCAIL)'
        },
                            {
            title: '30-Channel Wavemaker Control Interface',
            image: 'images/Wavemaker.webp',
            imageAlt: 'Thirty-channel wavemaker used for fluid-dynamics research in the EEL',
            body: [
                               `The EEL built a 30-channel wavemaker for fluid dynamics experiments in a 120-foot wave tank. Students are developing a new control interface that lets researchers operate the channels individually or coordinate them to produce a specified wave pattern.`,
                `The goal is to let researchers define and repeat wave sequences so they can compare trials under the same conditions. The interface will also make it easier to set up experiments that require more complex wave patterns.`
            ],
            collaboration: 'Applied Mathematics'
        },
        {
                       title: 'RAMPA: Robotic Augmented Reality for Machine Programming by Demonstration',
            image: 'images/RAMPA.webp',
            imageAlt: 'RAMPA augmented-reality interface used to demonstrate and visualize a robotic arm trajectory',
            body: [
                               `RAMPA lets users teach an industrial robot arm a task by demonstrating it in augmented reality. Wearing a Meta Quest 3, users can record movements, inspect the robot’s simulated path in the physical workspace, and edit waypoints before sending the task to a Universal Robots UR10 arm. The system also shows the robot’s working area, provides accuracy feedback, and detects objects in the workspace.`,
                `A 20-person study compared RAMPA with physically guiding the robot arm through three manipulation tasks. The study reported improvements in task efficiency, motion smoothness, operational safety, and user experience. The team is extending the system so detected objects can interact with the robot’s digital twin during simulation.`
            ],
            collaboration: 'CoLoRs Lab, Boğaziçi University',
                       link: 'https://github.com/dogadogan/rampa',
            linkText: 'View the RAMPA research release on GitHub',
            secondLink: 'https://github.com/nilzerendogan/rampaextended',
            secondLinkText: 'View the RAMPA development repository on GitHub'
                },
        {
            title: 'Heatmapping Car Buffing',
            body: [
                `This project builds a system that tracks a car buffer’s movement and gives users feedback on their technique. An Intel RealSense depth camera mounted on a tripod tracks a fiducial marker attached to the back of the buffer. Unity uses the tracking data to generate a heatmap showing overall coverage, missed areas, and spots where the operator spent the most time.`,
                `The system is being tested in a detailing shop during paint preparation for ceramic coating. Recordings of an experienced detailer will provide a reference for how the tool moves across a panel and how evenly it covers the surface. The team will use that reference to test whether heatmap feedback helps beginners buff more evenly.`
            ]
                },
        {
            title: 'Multi-Camera Court Line Calling System',
            body: [
                `This project is developing a portable line-calling system for pickleball and tennis. The team has built an initial ball-detection model and is testing how well it works under different court conditions. The system will use court markings to calibrate cameras positioned around the court and combine their views to estimate the ball’s three-dimensional position.`,
                `The system will compare the estimated bounce location with the court boundaries to determine whether a shot landed in or out. The goal is an affordable setup that players can deploy themselves, with audible line calls and phone replay for close shots.`
            ]
                },
        {
            title: 'Under-Display Gaze Tracking',
            body: [
                `This project explores whether a camera mounted behind an OLED display can track where a user is looking, freeing up space inside a virtual reality headset. On current displays, the pixel grid blurs the image and reduces contrast, making it harder to see small pupil movements and the reflections used to estimate gaze.`,
                `The team is designing a prototype around a thinner AMOLED display with more widely spaced pixels and a near-infrared camera with an interchangeable lens. The prototype will test how much infrared light passes through the display and whether image processing can bring the blur from roughly 60 pixels toward a target of 10 pixels while preserving enough detail to track the eye.`
                       ],
            collaboration: 'Computer Science',
            link: 'https://www.visualcomputing.ai/',
            linkText: 'Visual Computing and Augmented Intelligence Lab (VCAIL)'
               },
        {
            title: 'RC Vehicle Dynamics',
            body: [
                `This project uses a hobby-grade RC car as a low-cost platform for studying vehicle dynamics. The team is instrumenting the car with an inertial measurement unit, a wheel-speed sensor, and a steering-angle sensor to record how the vehicle responds to steering inputs.`,
                `The instrumented car will be used for straight-line driving, steady cornering, and rapid steering changes. Students will compare the measured behavior with vehicle dynamics models and use controlled changes in weight distribution to study how the car’s setup affects handling.`
            ]
               },
        {
            title: 'Remote PIV System for Measuring Iceberg Melt',
            image: 'images/IcebergMeltWaveTank.webp',
            imageAlt: 'A block of ice in the EEL wave tank during an iceberg melt experiment',
            body: [
                `The EEL and researchers in Earth, Marine and Environmental Sciences are placing 300-pound blocks of ice in the lab’s wave tank to study how water moves around melting ice. The tank lets the team vary wave conditions and observe the flow near the ice under controlled conditions. The project uses particle image velocimetry (PIV), a technique that measures the speed and direction of water flow by tracking illuminated particles across successive images.`,
                `The wave-tank experiments inform the design of a remotely operated instrument for making similar measurements at an iceberg. The proposed system would use remotely controlled ice drills to anchor the instrument and hold its cameras and lighting steady as it measures the flow where cold meltwater meets the surrounding seawater.`
            ],
            collaboration: 'Earth, Marine and Environmental Sciences',
            link: 'https://oceans.unc.edu/',
            linkText: 'Carolina Dynamical Oceanography Group (CDOG)'
                },
        {
            title: 'Floating Holographic Display',
            image: 'images/FloatingHolographicDisplay.webp',
            imageAlt: 'Ray-tracing simulation showing light paths through a mirascope',
            body: [
                `This project explores how a mirascope and a spatial light modulator can create an interactive image that appears to float in midair. The mirascope uses curved mirrors to form a floating image, while the spatial light modulator controls the light entering the system. Students are using Python simulations and Blender models to explore the optical layout and have begun building a bench setup to test the lens, modulator, and mirrors together.`,
                `The team will use the prototype to measure how the optics distort the floating image. The project also explores whether a machine-learning model can adjust what the modulator displays to compensate for blur and warping.`
            ],
            collaboration: 'Computer Science',
            link: 'https://www.visualcomputing.ai/',
            linkText: 'Visual Computing and Augmented Intelligence Lab (VCAIL)'
                },
        {
            title: 'Virtual Chemistry Lab',
            image: 'images/VirtualChemistryLab.webp',
            imageAlt: 'Virtual beakers pouring into a third beaker in the browser-based chemistry lab prototype',
            body: [
                `The Virtual Chemistry Lab explores how mixed reality can make chemistry experiments available when equipment or materials are difficult to access. A Meta Quest headset shows the real room through its cameras and places a virtual lab inside it. Students can look around, reach for virtual beakers using hand tracking, and see animated reactions that change based on the inputs selected for an experiment.`,
                `The team is developing more reliable ways to pick up, move, and pour between beakers. The longer-term goal is to let students handle real glassware while the headset supplies the visual effects of a reaction, so they can practice familiar lab procedures and repeat experiments without using up materials.`
            ],
            collaboration: 'Computer Science',
            link: 'https://www.visualcomputing.ai/',
            linkText: 'Visual Computing and Augmented Intelligence Lab (VCAIL)'
               },
        {
            title: 'Dorsiflexion and Corticomuscular Coherence Measurement System',
            image: 'images/Dorsiflexion-1.webp',
            imageAlt: 'A foot secured to the instrumented dorsiflexion pedal with a strap and adjustable heel stop',
            body: [
                `Difficulty lifting the front of the foot can make it harder to clear the ground while walking after a stroke. This project is developing an instrumented foot pedal to help researchers study how the brain and lower-leg muscles coordinate during that movement, called dorsiflexion, and how that coordination relates to walking recovery.`,
                `An adjustable heel stop and strap hold the foot in a consistent position while a load cell measures the force a participant applies during a sustained effort. The pedal is designed to let researchers measure that force alongside brain activity recorded with electroencephalography (EEG) and muscle activity recorded with electromyography (EMG).`
            ],
            collaboration: 'Physical Therapy',
            link: 'https://www.med.unc.edu/healthsciences/cplunc/',
            linkText: 'Cassidy Plasticity Laboratory'
              },
        {
            title: 'AI Research Discovery Platform',
            body: [
                `This project is building a searchable map of research at UNC, starting with Computer Science. The team has assembled and cleaned a dataset of about 6,000 publications and built a search tool that matches research topics to faculty members and shows the papers behind each match. The team is also developing natural-language search so users can describe a research question in their own words.`,
                `The platform is designed to help faculty find collaborators, assemble proposal teams, and identify relevant funding opportunities and calls for papers. A separate view for campus leaders will show research strengths, emerging areas, and overlaps across departments to support planning and investment.`
            ]
              },
        {
            title: 'Nepal Interview Transcription and Translation',
            body: [
                `This project is developing Swayambhu Stories, a searchable archive of interviews and other recordings documenting Nepal’s historic Swayambhu heritage site. The archive makes these materials easier for community members and researchers to explore while preserving the original recordings.`,
                `The archive generates timestamped transcripts and English translations for Nepali interviews. Visitors can search by keyword or ask a question in plain language, then jump directly to the matching moment in a recording.`
            ]
        }
    ];
    const developmentProjects = [
                     {
            title: 'Uncovering Hidden Mines in Liberia',
            image: 'images/DiplomacyLab.webp',
            body: [
                `This Diplomacy Lab project leverages open-source geospatial intelligence (GEOINT) and remote sensing to bring transparency to Liberia's mining sector. Student researchers will analyze satellite imagery (e.g., Google Earth, Sentinel-2, Planet Labs) with GIS and AI tools to identify, quantify, and map mining footprints nationwide.`
            ],
            collaboration: 'Computer Science',
            link: 'https://www.visualcomputing.ai/',
            linkText: 'Visual Computing and Augmented Intelligence Lab (VCAIL)'
        },
                {
            title: 'Opportunities to Combat Marine Debris Using U.S. Technology',
            image: 'images/DiplomacyLab.webp',
            body: [
                `The final product will provide a clear, evidence-based roadmap connecting American business opportunity with smart foreign assistance investment.`
            ],
            collaboration: 'Computer Science',
            link: 'https://www.visualcomputing.ai/',
            linkText: 'Visual Computing and Augmented Intelligence Lab (VCAIL)'
        },        
       
       
        {
            title: 'Generative AI for Immersive 360° Environments',
            body: [
                `This project will investigate generative AI systems capable of creating immersive environments from text prompts. Rather than producing a single flat image or conventional video, the long-term goal is to generate a three-dimensional experience through which a user can move, view the scene from different directions, and interact with objects.`,
                `The first phase will focus on creating a large training dataset using synchronized 360-degree video, high-resolution narrow-field imagery, LiDAR, and other available sensors.`
            ],
                       collaboration: 'Computer Science',
            link: 'https://www.visualcomputing.ai/',
            linkText: 'Visual Computing and Augmented Intelligence Lab (VCAIL)'
        },
       
               {
            title: 'Low-Cost CTD Sensors for Oceanography',
                               image: 'images/OpenCTD.webp',
            imageAlt: 'OpenCTD housing, end cap, and exposed electronics',
            body: [
                `Conductivity, temperature, and depth sensors are essential tools in oceanographic research, but commercial CTD systems can be expensive. This project will use OpenCTD, a low-cost, open-source platform whose software, circuit boards, and 3D-printable components are publicly available under an MIT license.`,
                `Students will fabricate, assemble, calibrate, and test OpenCTD instruments while exploring modifications for specific research applications.`
            ],
                       collaboration: 'Earth, Marine and Environmental Sciences',
            link: 'https://oceans.unc.edu/',
            linkText: 'Carolina Dynamical Oceanography Group (CDOG)'
        },
       
             
              {
            title: 'Ocular Response Impairment Screening',
            body: [
                              `This project is developing a camera-based system that measures eye movements during tasks used in concussion screening. The prototype uses computer vision to track the pupil while a participant follows a moving target, shifts their gaze between targets, or focuses on a target as it moves closer.`,
                `The project aims to help researchers compare camera-based measurements with clinician-administered assessments and evaluate whether those measurements could support future screening tools.`
                       ]
        },
               
    
       
    
    ];
       EELStats.currentProjectCount = currentProjects.length;
    EELStats.developingProjectCount = developmentProjects.length;
    EELStats.projectCount = EELStats.currentProjectCount + EELStats.developingProjectCount;
    const courses = [
              {
            title: 'COMP 290: Introduction to Applied Engineering',
            body: [
                `Introduction to Applied Engineering is a hands-on course taught by Jim Mahaney in the Computer Science machine shop. Students personally operate metal lathes, milling machines, welding equipment, and related tools while learning traditional fabrication methods, shop safety, materials, tolerances, and mechanical design.`,
                `One of the course’s central themes is the use of applied engineering to support research. Student projects are connected to research in Computer Science and in collaborating departments across campus. Based on a review of UNC’s published course offerings, this appears to be the University’s first undergraduate credit-bearing course centered on students operating this range of traditional machine-shop equipment.`
            ],
            link: 'https://www.unc.edu/posts/2026/10/20/these-students-solve-research-problems-with-their-hands/',
            linkText: 'Read The Well feature on COMP 290'
        },
        {
            title: 'COMP 293: Internship in Computer Science',
            body: [
             `In the EEL, COMP 293 is taught by Jim Mahaney and gives experienced undergraduate research engineers the opportunity to lead a research team. Student leaders help define project goals, organize the team’s work, mentor newer undergraduate research engineers, guide technical decisions, and address problems as they arise.`,
                `The course allows students to develop leadership, project-management, communication, and mentoring skills while continuing to contribute directly to active research.`
            ]
        },
        {
            title: 'COMP 495: Mentored Research in Computer Science',
            body: [
                `In the EEL, COMP 495 is taught by Jim Mahaney and allows students to pursue focused research projects using the lab’s facilities, equipment, and technical resources. Each section is tailored to the individual student and project, so the research topic, methods, and deliverables vary.`,
                `Students take greater responsibility for defining the problem, selecting appropriate methods, designing and conducting experiments, documenting their work, and presenting their results.`
            ]
        },
        {
            title: 'RELI 283: The Buddhist Tradition: India, Nepal, and Tibet',
            body: [
               `RELI 283 is taught by Lauren Leve in Religious Studies. Working with Leve, Jim Mahaney and EEL undergraduate research engineers have developed the 3D models, optimized datasets, VR environments, and redirected-walking system used in the course.`,
                `During VR labs, students explore accurately scaled models of Swayambhu and other locations discussed in class. Redirected walking allows them to move naturally through a life-size virtual environment much larger than the physical laboratory, giving them a stronger understanding of scale, spatial relationships, and the embodied experience of a religious site.`,
                    `More than a dozen undergraduate research engineers have contributed to the models and VR system. The course demonstrates a direct connection between field research and teaching while bringing together Computer Science and the humanities in a way that would not be possible through conventional two-dimensional classroom materials alone.`
                                ],
                       collaboration: 'Religious Studies',
            link: 'https://dailytarheel.com/480769/lifestyle/religious-studies-class-transports-students-to-nepal-through-virtual-reality/',
            linkText: 'Read The Daily Tar Heel story about RELI 283 and virtual reality'
        }
    ];
        EELStats.courseCount = courses.length;

    const pastProjects = [
        {
            title: 'Magnetohydrodynamic Drive',
            image: 'images/MagnetohydrodynamicDrive.png',
            imageAlt: 'Magnetohydrodynamic drive developed and tested in the EEL',
            body: [
                `This project investigated propulsion systems that use magnetic and electric fields to move electrically conductive seawater without conventional propellers. Students designed and fabricated both circular and Halbach-array magnetohydrodynamic drives and evaluated them using high-speed 4K video and particle-image velocimetry.`,
                `Testing showed that the Halbach-array design produced a higher exhaust velocity and approximately 50 percent greater normalized efficiency than the circular configuration.`
            ],
            collaboration: 'Applied Mathematics'
        },
        {
            title: 'Smart Irrigation System',
            image: 'images/SmartIrrigationSystem.png',
            imageAlt: 'Sensor-based smart irrigation system developed in the EEL',
            body: [
                `Students developed a sensor-based irrigation system designed to monitor environmental conditions and provide water only when needed. The project integrated sensors, control electronics, software, and a physical watering system into a working prototype.`,
                `The project demonstrated how relatively inexpensive hardware and intelligent control could reduce unnecessary water use while giving students experience with a complete system spanning measurement, computation, and mechanical design.`
            ]
        },
        {
            title: 'Modular WebAR Experiences',
                        image: 'images/ModularAR.webp',
            imageAlt: 'Browser-based augmented-reality experience displayed in the EEL',
            body: [
                `This project developed a reusable toolkit for creating browser-based augmented-reality experiences without requiring users to install a specialized application. The system uses natural images as tracking targets rather than QR codes or AprilTags and was built with A-Frame and MindAR.`,
                `An administrative dashboard and configuration files allow new experiences to be created and updated without rewriting the underlying software. The system was deployed through GitHub Pages for projects in the EEL and the SN020 makerspace, demonstrating a scalable approach to delivering accessible augmented-reality content.`
            ]
                },
        {
            title: 'FloodLens 3D',
            image: 'images/FloodLens3D.webp',
            imageAlt: 'FloodLens 3D viewer showing simulated floodwater around a reconstructed sample house',
            body: [
                `FloodLens 3D helps homeowners visualize what different flood levels could look like at their own house. A short phone video is used to reconstruct a textured 3D model of the home. The user marks ground level and uses the front door as a scale reference, then raises or lowers the water in the interactive model to see where it would reach.`,
                `Where data is available, the viewer shows scenarios based on USGS records of past floods and FEMA’s mapped flood elevations. Users can also explore a water depth of their choosing. The project grew out of FloodLens 2D, which used an uploaded photo or Google Street View image to estimate the elevation of a home’s first floor.`
            ]
        }
    ];

    function renderBody(item) {
        return item.body.map(paragraph => `<p>${paragraph}</p>`).join('');
    }

       function renderDetails(item) {
        const parts = [];

        const labNames = {
            'https://www.visualcomputing.ai': 'VCAIL',
            'https://oceans.unc.edu': 'CDOG',
            'https://www.med.unc.edu/healthsciences/cplunc':
                'Cassidy Plasticity Laboratory'
        };

        const links = [
            [item.link, item.linkText],
            [item.secondLink, item.secondLinkText],
            [item.thirdLink, item.thirdLinkText]
        ].filter(([url]) => url);

        const labLinks = links.filter(([url]) =>
            labNames[url.replace(/\/$/, '')]
        );

        const pressLinks = links.filter(([url]) =>
            !labNames[url.replace(/\/$/, '')] &&
            new URL(url).hostname !== 'github.com'
        );

        const relatedLinks = links.filter(([url]) =>
            new URL(url).hostname === 'github.com'
        );

        function renderLink(url, label) {
            return `<a class="research-link"
                href="${url}" target="_blank"
                rel="noopener noreferrer">${label}</a>`;
        }

        function renderSection(type, heading, content) {
            return `<section class="research-detail-section"
                data-detail-type="${type}">
                <div class="research-detail-heading">
                    ${heading}
                </div>
                ${content}
            </section>`;
        }

        if (item.collaboration || labLinks.length) {
            const content = labLinks.length
                ? labLinks.map(([url]) =>
                    `<p class="research-collaboration">
                        ${renderLink(url,
                            labNames[url.replace(/\/$/, '')])}
                        ${item.collaboration
                            ? ', ' + item.collaboration
                            : ''}
                    </p>`
                ).join('')
                : `<p class="research-collaboration">
                    ${item.collaboration}
                   </p>`;

            parts.push(renderSection(
                'collaboration', 'Collaboration', content
            ));
        }

        if (pressLinks.length) {
            parts.push(renderSection(
                'press', 'Press Coverage',
                pressLinks.map(([url, label]) =>
                    renderLink(url, label)
                ).join('')
            ));
        }

        if (relatedLinks.length) {
            parts.push(renderSection(
                'related', 'Related Links',
                relatedLinks.map(([url, label]) =>
                    renderLink(url, label)
                ).join('')
            ));
        }

        return parts.join('');
    }

    function renderFeatureEntry(item) {
        const entryClass = item.image
            ? 'research-entry research-entry--with-image'
            : 'research-entry research-entry--text-only';

        const parts = [`<article class="${entryClass}">`];

        if (item.image) {
            parts.push(
                '<div class="research-entry-media">',
                `<img src="${item.image}" alt="${item.imageAlt || item.title}" loading="lazy" decoding="async">`,
                '</div>'
            );
        }

        parts.push(
            '<div class="research-entry-content">',
            `<h3>${item.title}</h3>`,
            '<div class="research-entry-copy">',
            renderBody(item),
            '</div>',
            renderDetails(item),
            '</div>',
            '</article>'
        );

        return parts.join('');
    }

    function renderTextEntry(item) {
        return [
            '<article class="research-text-entry">',
            `<h3>${item.title}</h3>`,
            '<div class="research-text-entry-content">',
            '<div class="research-entry-copy">',
            renderBody(item),
            '</div>',
            renderDetails(item),
            '</div>',
            '</article>'
        ].join('');
    }

    function renderSection(id, title, items, layout) {
        const renderer = layout === 'feature'
            ? renderFeatureEntry
                       : item => item.image ? renderFeatureEntry(item) : renderTextEntry(item);
        const listClass = layout === 'feature'
            ? 'research-feature-list'
            : 'research-text-list';

        return [
            `<section class="research-section" id="${id}">`,
            `<h2 class="research-section-title">${title}</h2>`,
            `<div class="${listClass}">`,
            items.map(renderer).join(''),
            '</div>',
            '</section>'
        ].join('');
    }

    return [
        '<div class="research-page">',
        '<h1 class="expanded-title">Research &amp; Teaching</h1>',
        '<p class="research-intro">The EEL gives undergraduate students opportunities to participate in research that crosses traditional departmental boundaries and connects computing, engineering, fabrication, immersive technology, and scientific inquiry. Projects range from student-generated ideas to collaborations with faculty across campus. The lab also brings this work into credit-bearing courses in which students learn specialized technical skills, conduct mentored research, and lead research teams.</p>',
        '<nav class="research-jump-nav" aria-label="Research and teaching sections">',
        '<a href="#current-projects">Current Projects</a>',
        '<span aria-hidden="true">·</span>',
        '<a href="#projects-in-development">In Development</a>',
        '<span aria-hidden="true">·</span>',
        '<a href="#courses">Courses</a>',
        '<span aria-hidden="true">·</span>',
        '<a href="#past-work">Past Work</a>',
        '</nav>',
               renderSection('current-projects', 'Current Projects', [...currentProjects].sort((a, b) => Number(Boolean(b.image)) - Number(Boolean(a.image))), 'feature'),
        renderSection('projects-in-development', 'Projects in Development', developmentProjects, 'text'),
        renderSection('courses', 'Courses and Academic Opportunities', courses, 'text'),
               renderSection('past-work', 'Selected Past Projects', pastProjects, 'feature'),
        '</div>'
    ].join('');
}

function getPeopleContent() {
    function linkedinLink(url) {
        if (!url) return '';

        return '<a href="' + url + '" class="linkedin-link" target="_blank" ' +
            'rel="noopener noreferrer" aria-label="LinkedIn Profile">' +
            '<svg class="linkedin-icon" viewBox="0 0 24 24" ' +
            'xmlns="http://www.w3.org/2000/svg">' +
            '<path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-' +
            '3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667' +
            'H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 ' +
            '3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 ' +
            '2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 ' +
            '13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 ' +
            '0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 ' +
            '24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>' +
            '</svg></a>';
    }
    function getStudentStatus(graduation, fallbackStatus) {
        if (!graduation) return fallbackStatus || 'Undergraduate';

        const yearMatch = graduation.match(/\b(20\d{2})\b/);
        if (!yearMatch) return fallbackStatus || 'Undergraduate';

        let graduationYear = parseInt(yearMatch[1], 10);

        // December/Fall graduates belong to the same academic cohort
        // as students graduating the following spring.
        if (/December|Fall/i.test(graduation)) {
            graduationYear += 1;
        }

        const now = new Date();

        // Academic year rolls over in July.
        const currentGraduationYear =
            now.getMonth() >= 6
                ? now.getFullYear() + 1
                : now.getFullYear();

        const yearsRemaining = graduationYear - currentGraduationYear;

        if (yearsRemaining <= 0) return 'Senior';
        if (yearsRemaining === 1) return 'Junior';
        if (yearsRemaining === 2) return 'Sophomore';
        if (yearsRemaining === 3) return 'Freshman';

        return fallbackStatus || 'Undergraduate';
    }
    const labDirector = {
        name: 'Jim Mahaney',
        role: 'Director of Engineering and Research'
    };

    const foundingEngineers = new Set([
        'Ethan DeRosa',
        'Siera Gashi',
        'Darwin Lemus',
        'Matias Magallanes',
        'Sofia Morais',
        'Sanskriti Negi',
        'Tate Semone',
        'Elyssa Snively',
        'Alexander Yevchenko',
        'Andy Choe',
        'Meghan Parker'
    ]);
    // First semester of EEL participation.
    // Summer sessions are excluded.

    const eelCohorts = {
        'Fall 2024': [
            'Andy Choe',
            'Ethan DeRosa',
            'Darwin Lemus',
            'Matias Magallanes',
            'Sofia Morais',
            'Meghan Parker',
            'Elyssa Snively',
            'Alexander Yevchenko'
        ],

        'Spring 2025': [
            'Siera Gashi',
            'Sanskriti Negi',
            'Tate Semone'
        ],

        'Fall 2025': [
            'Noah Butler',
            'Matthew Czar',
            'Lily Foo',
            'Ethan Hernandez',
            'William Keffer',
            'David Majernik',
            'Matthew Rastovski',
            'Allen Solomon',
            'Coleman Stephens',
            'Fletcher Stuart',
            'Mihika Tyagi',
            'Markandeya Yalamanchi',
            'Alexa Tinajero'
        ],

        'Spring 2026': [
            'Ansh Aryan',
            'Riley Goodwin',
            'Luke Hyatt',
            'Toluwani Ilesanmi',
            'Joseph Sabo',
            'Alex Salinas',
            'Ishi Varshney'
        ],

        'Fall 2026': [
            'Alexander Caza',
            'Annie Chang',
            'Samantha Chang',
            'Karthik Dundigalla',
            'Brandon Ge',
            'Jason Robert Gergler Jr.',
            'Lillian Gann',
            'Adrian Hito',
            'Jesvitha Maria Jayakaran',
            'Ken Jenkins',
            'Ethan Kim',
            'Vedh Krishnan',
            'Agastya Maheshwari',
            'Muhammad Zain Zeeshan Malik',
            'Diya Mouleeswaran',
            'Nil Zeren Dogan',
            'Adam Qaimari',
            'Avneesh Nikhil Tamhankar',
            'Yuxin Tian',
            'Cooper Uhl',
            'Xilun "Yolanda" Wang',
            'Nichola Wells',
            'Elina Wunnava',
            'Kevin Xie',
            'Avery Yurui Yang'
        ],

        'Spring 2027': [
            'Trey Laurore',
            'Macey Malik'
        ]
    };

    function semesterIndex(year, isFall) {
        return year * 2 + (isFall ? 1 : 0);
    }

    function renderEELSemesters(member, now = new Date()) {
        const cohort = Object.keys(eelCohorts).find(function(term) {
            return eelCohorts[term].includes(member.name);
        });

        if (!cohort) return '';

        const [season, year] = cohort.split(' ');

        const start = semesterIndex(
            Number(year),
            season === 'Fall'
        );

        // Semester completion dates.
        // Spring: May 15
        // Fall: December 15

        const y = now.getFullYear();

        let lastCompleted = semesterIndex(y - 1, true);

        if (now >= new Date(y, 11, 15)) {
            lastCompleted = semesterIndex(y, true);
        } else if (now >= new Date(y, 4, 15)) {
            lastCompleted = semesterIndex(y, false);
        }

        // Stop counting at graduation.

        const graduation = member.graduation || '';
        const gradYear = graduation.match(/\b(20\d{2})\b/);

        if (gradYear) {
            const gradTerm = semesterIndex(
                Number(gradYear[1]),
                /December|Fall/i.test(graduation)
            );

            lastCompleted = Math.min(
                lastCompleted,
                gradTerm
            );
        }

        const completed = Math.max(
            0,
            lastCompleted - start + 1
        );

        const value = completed === 0
            ? 'Incoming'
            : String(completed);

        return '<p class="person-graduation">' +
            'Semesters Completed in the EEL: ' +
            value +
            '</p>';
    }
    var boltSVG =
        '<svg class="founding-bolt" viewBox="0 0 72 90" ' +
        'xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M 36.34375 45.226562 L 45.222656 41.386719 ' +
        'L 38.742188 80.746094 L 38.261719 80.390625 ' +
        'L 35.863281 51.945312 C 32.554688 52.140625 ' +
        '29.253906 55.304688 26.019531 55.664062 ' +
        'L 33.941406 21.824219 C 33.671875 21.53125 ' +
        '28.269531 24.589844 27.945312 24.707031 ' +
        'L 36.582031 8.746094 L 39.941406 27.464844 ' +
        'L 36.699219 24.347656 L 36.34375 25.1875 Z" ' +
        'fill="currentColor"/></svg>';

    function foundingBadge(name) {
        if (!foundingEngineers.has(name)) return '';

        return '<div class="founding-badge">' +
            boltSVG +
            '<span>Founding Engineer</span></div>' +
            '<p class="founding-subtitle">' +
            'Member of the first EEL Undergraduate Cohort</p>';
    }

        const specialAccolades = {
                    'Matthew Huang': {
            badge: 'Pursuing an MS in Artificial Intelligence',
            subtitle: 'University of Colorado Boulder'
        },
        'Lily Foo': {
            badge: 'Best Aluminum TIG Welder',
                        subtitle: 'Fall 2025 & Spring 2026'
        },
             'Siera Gashi': {
            badge: 'Social Media Coordinator',
            subtitle: 'Experimental Engineering Lab'
        },
        'Yuxin Tian': {
            badge: 'Social Media Coordinator',
            subtitle: 'Experimental Engineering Lab'
        }
    };

    function accoladeBadge(name) {
        var accolade = specialAccolades[name];

        if (!accolade) return '';

        return '<div class="accolade-badge">' +
            boltSVG +
            '<span>' + accolade.badge + '</span></div>' +
            '<p class="accolade-subtitle">' +
            accolade.subtitle + '</p>';
    }

    const featuredMembers = [
                {
            name: 'Yuxin Tian',
            major: 'Economics',
            status: 'Senior',
            graduation: 'May 2027',
            headshot: 'headshots/yuxin-tian.png',
            linkedin: 'https://www.linkedin.com/in/yuxin-tian-aa0799306'
        },
        {
            name: 'Markandeya Yalamanchi',
            major: 'Computer Science',
            status: 'Sophomore',
            graduation: 'May 2028',
            project: 'Developing redirected walking (RDW) techniques for Meta Quest 3 VR, enabling users to navigate large virtual environments within smaller physical spaces. Currently building predictive models to anticipate reset frequency based on virtual environment topology, moving beyond implementing existing algorithms to discovering novel relationships between environment design and RDW effectiveness.',
            headshot: 'headshots/markandeya-yalamanchi.jpg',
            linkedin: 'https://www.linkedin.com/in/markyala'
        },
        {
            name: 'Tate Semone',
            major: 'Physics',
            status: 'Junior',
            graduation: 'May 2028',
            project: 'My project tests magnetic-field orientations to maximize flow efficiency in a magnetohydrodynamic drive. Model 1 uses a circularly oriented B-field with a radially outward electric field; Model 2 utilizes a Halbach array to concentrate flux in the channel. Efficiency is evaluated using Particle Image Velocimetry (PIV) flow measurements.',
            headshot: 'headshots/tate-semone.jpeg',
            linkedin: 'https://www.linkedin.com/in/tate-semone-105905268'
        },
        {
            name: 'Sofia Morais',
            major: 'Biomedical Engineering',
            status: 'Senior',
            graduation: 'May 2027',
            project: 'Designing a glove to track finger position for sports and physical therapy applications by integrating flex sensors with Arduino microcontrollers to measure finger bending and separation, while showing real-time hand movement on a hand model in Unity. She also enjoys learning fabrication skills such as welding and milling.',
            headshot: 'headshots/sofia-morais.jpeg',
            linkedin: 'https://www.linkedin.com/in/sofia-morais-486ba3277'
        },
        {
            name: 'Elyssa Snively',
            major: 'Biomedical Engineering',
            status: 'Senior',
            graduation: 'May 2027',
            project: 'My project reprograms the Boston Dynamics Spot robot to operate as an autonomous guide dog, using AI-driven navigation, mapping, localization, obstacle detection, and voice-based destination commands. The system integrates perception, decision-making, and a custom physical handle interface to provide safe, timely guidance for visually impaired users on campus.',
            headshot: 'headshots/elyssa-snively.jpg',
            linkedin: 'https://www.linkedin.com/in/elyssa-snively'
        },
        {
            name: 'Ishi Varshney',
            major: 'Computer Science',
            status: 'Junior',
            graduation: 'May 2028',
            project: 'My current project reprograms the Boston Dynamics Spot robot to act as an autonomous guide dog, enabling safe, intuitive navigation for visually impaired users. Initially focused on the UNC campus, the system uses AI-driven perception and voice commands to support scalable, location-independent mobility beyond environments where traditional guide dogs can be trained.',
            headshot: 'headshots/ishi-varshney.jpeg',
            linkedin: 'https://www.linkedin.com/in/ishi-varshney'
        },
        {
            name: 'Alexa Tinajero',
            major: 'Computer Science',
            status: 'Junior',
            graduation: 'May 2028',
            project: 'This project involves developing the software that allows the Boston Dynamics Spot robot to navigate a campus environment independently as a guide for visually impaired users. I focus on how the robot interprets its surroundings through mapping, localization, and obstacle detection, makes navigation decisions using AI-based planning, and responds to voice-based destination commands. These components work together with a physical guidance handle to support safe, timely movement through real-world campus spaces.',
            headshot: 'headshots/alexa-tinajero.jpeg',
            linkedin: 'https://www.linkedin.com/in/alexatinajero'
        },
        {
            name: 'Lily Foo',
            major: 'Physics',
            status: 'Junior',
            graduation: 'May 2028',
            project: 'Studying the dynamics of drag on hand position in fluids for swimmers.',
            headshot: 'headshots/lily-foo.png',
            linkedin: null
        },
        {
            name: 'Riley Goodwin',
            major: 'Biomedical Engineering',
            status: 'Sophomore',
            graduation: 'May 2029',
            project: 'I\'m currently helping code a fish-operated vehicle that uses a camera to track the movement of a fish, allowing it to accelerate and change directions. I\'m also working on a waterproof movement-tracking glove used to find the optimal hand positioning for swimmers.',
            headshot: 'headshots/riley-goodwin.jpg',
            linkedin: 'https://www.linkedin.com/in/riley-goodwinq'
        },
        {
            name: 'Ethan DeRosa',
            major: 'Biomedical Engineering',
            status: 'Senior',
            graduation: 'May 2027',
            project: 'Assisting with the hardware components of the fish-operated vehicle.',
            headshot: 'headshots/ethan-derosa.jpg',
            linkedin: 'https://www.linkedin.com/in/ethandre'
        },
        {
            name: 'Coleman Stephens',
            major: 'Biomedical Engineering',
            status: 'Senior',
            graduation: 'May 2027',
            project: 'My project involves utilizing a Boston Dynamics Spot robot to act as a seeing-eye dog. AI-driven navigation, mapping, localization, collision avoidance, and voice commands are implemented to use Spot as a guide. The system combines perception, decision-making, and a custom physical handle interface to deliver safe, timely guidance for visually impaired users navigating campus.',
            headshot: 'headshots/coleman-stephens.jfif',
            linkedin: 'https://www.linkedin.com/in/coleman-stephens'
        },
        {
            name: 'Mihika Tyagi',
            major: 'Data Science & Computer Science',
            status: 'Senior',
            graduation: 'May 2027',
            project: 'My current focus is the Nepal VR project, in which we are implementing redirected walking to create a better experience navigating the temple model.',
            headshot: 'headshots/mihika-tyagi.jpg',
            linkedin: 'https://www.linkedin.com/in/mihika-tyagi'
        },
               {
            name: 'Siera Gashi',
            major: 'Biomedical Engineering',
            status: 'Junior',
            graduation: 'May 2028',
            
                        headshot: 'headshots/siera-gashi.png',
            linkedin: 'https://www.linkedin.com/in/siera-gashi-2a991422b'
        },
        {
            name: 'William Keffer',
            major: 'Computer Science & Math',
            status: 'Junior',
            graduation: 'May 2028',
            project: 'Developed and deployed the EEL website frontend and backend.',
            headshot: 'headshots/william-keffer.jpg',
            linkedin: 'https://www.linkedin.com/in/williamkeffer'
        },
        {
            name: 'Alexander Yevchenko',
            major: 'Computer Science, Business & Physics',
            status: 'Junior',
            graduation: 'May 2028',
            project: 'Alexander co-developed a real-time flex-sensor glove with Sofia Morais to study swimmer hand positioning, with applications in sports, rehabilitation, and virtual reality.',
            headshot: 'headshots/alexander-yevchenko.png',
            linkedin: 'https://www.linkedin.com/in/alexanderyevchenko'
        },
        {
            name: 'Darwin Lemus',
            major: 'Computer Science & Physics',
            status: 'Junior',
            graduation: 'December 2027',
            project: 'Darwin is an Honors Carolina computer science and physics student at UNC and a Gates and Williamson Scholar.',
            headshot: 'headshots/darwin-lemus.jpeg',
            linkedin: 'https://www.linkedin.com/in/dlemus89'
        },
        {
            name: 'Toluwani Ilesanmi',
            major: 'Computer Science',
            status: 'Sophomore',
            graduation: 'May 2029',
            project: 'Toluwani contributes to swarm robotics research through robot construction, testing, prototyping, schematic design, wiring, and hardware integration.',
            headshot: 'headshots/toluwani-ilesanmi.jpeg',
            linkedin: 'https://www.linkedin.com/in/toluwaniile'
        },
        {
            name: 'David Majernik',
            major: 'Computer Science',
            status: 'Senior',
            graduation: 'May 2027',
            project: 'David is a computer science student at UNC and a software engineering intern at Wells Fargo.',
            headshot: 'headshots/david-majernik.png',
            linkedin: 'https://www.linkedin.com/in/davidmajernik'
        },
        {
            name: 'Matthew Czar',
            major: 'Biochemistry & Statistics',
            status: 'Sophomore',
            graduation: 'May 2029',
                      project: 'Matthew researches swimming hydrodynamics in the Experimental Engineering Lab and Joint Mathematics and Marine Science Fluid Laboratories to optimize body position for elite athletes.',
            headshot: 'headshots/matthew-czar.png',
            linkedin: 'https://www.linkedin.com/in/meczar'
        },
        {
            name: 'Noah Butler',
            major: 'Computer Science',
            status: 'Undergraduate',
                       graduation: 'May 2028',
            project: 'Noah is a computer science student at UNC working on XR, computer graphics, redirected walking, and mixed-reality simulation systems.',
            headshot: 'headshots/noah-butler.png',
            linkedin: 'https://www.linkedin.com/in/n-rock'
        },
        {
            name: 'Matias Magallanes',
                        major: 'Biomedical Engineering',
            status: 'Junior',
            graduation: 'December 2027',
            project: 'Matias is a UNC undergraduate and a member of the EEL research team.',
            headshot: 'headshots/matias-magallanes.jpeg',
            linkedin: 'https://www.linkedin.com/in/matias-magallanes-8194872a9'
        },
        {
            name: 'Sanskriti Negi',
            major: 'Biomedical Engineering & Computer Science',
            status: 'Junior',
            graduation: 'December 2027',
            project: 'Sanskriti is a biomedical engineering and computer science student at UNC pursuing a career in robotics.',
            headshot: 'headshots/sanskriti-negi.jpeg',
            linkedin: 'https://www.linkedin.com/in/sanskriti-negi-unc'
        },
       
    ];

    const otherMembers = [
                {
            name: 'Cooper Uhl',
            major: 'Biomedical Engineering',
            graduation: '2029',
            headshot: 'headshots/cooper-uhl.png',
            linkedin: 'https://www.linkedin.com/in/cooper-uhl/'
        },
        {
            name: 'Diya Mouleeswaran',
            major: 'Biomedical Engineering',
            graduation: 'May 2029',
            headshot: 'headshots/diya-mouleeswaran.png',
            linkedin: 'https://www.linkedin.com/in/diya-mouleeswaran/'
        },
                {
            name: 'Elina Wunnava',
            major: 'Biomedical Engineering',
            graduation: 'May 2028',
            headshot: 'headshots/elina-wunnava.png',
            linkedin: 'https://www.linkedin.com/in/elina-wunnava/'
        },
        {
            name: 'Ethan Kim',
            major: 'Computer Science and Statistics',
            graduation: '2029',
            headshot: 'headshots/ethan-kim.png',
            linkedin: 'https://www.linkedin.com/in/ethan-kim-590275394/'
        },
        {
            name: 'Ken Jenkins',
            major: 'Applied Sciences',
            graduation: '2030',
            headshot: 'headshots/ken-jenkins.png',
            linkedin: 'https://www.linkedin.com/in/ken-jenkins-66950138b/'
        },
                            {
            name: 'Matthew Rastovski',
            major: 'Chemistry with a Focus in Analytical Chemistry',
            graduation: 'May 2027',
            headshot: 'headshots/matthew-alexander.png',
            linkedin: 'https://www.linkedin.com/in/matthew-rastovski-9a48552b7/'
        },
                {
            name: 'Adrian Hito',
            major: 'Computer Science & Biomedical Engineering',
            graduation: 'May 2029',
            headshot: 'headshots/adrian-hito.png',
            linkedin: 'https://www.linkedin.com/in/adrian-hito'
        },
                       {
            name: 'Adam Qaimari',
            major: 'Biomedical Engineering',
            graduation: 'May 2029',
            headshot: 'headshots/adam-qaimari.png',
            linkedin: 'https://www.linkedin.com/in/adamqaimari'
        },
                     {
            name: 'Alex Salinas',
            major: 'Computer Science',
            graduation: 'December 2026',
            headshot: 'headshots/alex-salinas.png',
            linkedin: 'https://www.linkedin.com/in/alex-a-salinas'
        },
                       {
            name: 'Alexander Caza',
            major: 'Computer Science',
            graduation: 'May 2030',
            headshot: 'headshots/alexander-caza.png',
            linkedin: 'https://www.linkedin.com/in/alex-caza-3464b821b/'
        },
                            {
            name: 'Allen Solomon',
            major: 'Computer Science',
            graduation: 'December 2026',
            headshot: 'headshots/allen-solomon.png',
            linkedin: 'https://www.linkedin.com/in/allen-solomon-68b8a3267/'
        },
       
                     {
            name: 'Joseph Sabo',
            major: 'Computer Science and Mathematics',
            graduation: 'May 2029',
            headshot: 'headshots/joseph-sabo.png',
            linkedin: 'https://www.linkedin.com/in/josephsabo29'
        },
               {
            name: 'Karthik Dundigalla',
            major: 'Computer Science',
            graduation: 'May 2027',
            headshot: 'headshots/karthik-dundigalla.png',
            linkedin: 'https://www.linkedin.com/in/karthik-dundigalla-a92332251'
        },
                     {
            name: 'Lillian Gann',
            major: 'Applied Sciences with Track in Materials Engineering',
            graduation: 'May 2028',
            headshot: 'headshots/lillian-gann.png',
            linkedin: 'https://www.linkedin.com/in/lillian-gann-unc'
        },
               {
            name: 'Luke Hyatt',
            major: 'Computer Science',
            graduation: 'May 2028',
            headshot: 'headshots/luke-hyatt.png',
            linkedin: 'https://www.linkedin.com/in/luke-hyatt-49a168288/'
        },
                             {
            name: 'Nichola Wells',
            major: 'Applied Mathematics and Engineering Physics',
            graduation: 'May 2028',
            headshot: 'headshots/nichola-wells.png',
            linkedin: 'https://www.linkedin.com/in/nichola-wells-872178262/'
        },
               {
            name: 'Agastya Maheshwari',
            major: 'Computer Science',
            graduation: 'May 2029',
            headshot: 'headshots/agastya-maheshwari.png',
            linkedin: 'https://www.linkedin.com/in/agastyamaheshwari22'
        },
                               {
            name: 'Vedh Krishnan',
            major: 'Data Science & Computer Science',
            graduation: 'May 2030',
            headshot: 'headshots/vedh-krishnan.png',
            linkedin: 'https://www.linkedin.com/in/vedh-krishnan-595252436'
        },
        {
            name: 'Kevin Xie',
            major: 'Computer Science',
            graduation: 'May 2030',
            headshot: 'headshots/kevin-xie.png'
        },
        {
                          
                       name: 'Nil Zeren Dogan',
            major: 'Computer Engineering',
            affiliation: 'Boğaziçi University · Non-degree Exchange Student at UNC',
            graduation: '2029',
            headshot: 'headshots/nil-dogan.png',
            linkedin: 'https://www.linkedin.com/in/nilzerendogan/'
        },
        {
            name: 'Jesvitha Maria Jayakaran',
            major: 'Biomedical Engineering',
            graduation: 'May 2030',
            headshot: 'headshots/jesvitha-jayakaran.png',
            linkedin: 'https://www.linkedin.com/in/jesvitha-jayakaran-0b554a27b'
        },
                       {
            name: 'Avery Yurui Yang',
            major: 'Mathematics',
            graduation: 'May 2030',
            headshot: 'headshots/avery-yang.png',
            linkedin: 'https://www.linkedin.com/in/avery-yang-561625397/'
        },
        {
            name: 'Samantha Chang',
            major: 'Computer Science',
            graduation: 'May 2027',
            headshot: 'headshots/samantha-chang.png',
            linkedin: 'https://www.linkedin.com/in/samantha-chang-2bb947348/'
        },
                {
            name: 'Annie Chang',
            major: 'Media Arts, Design and Technology (MadTech)',
            graduation: 'May 2028',
            headshot: 'headshots/annie-chang.png',
            linkedin: 'https://www.linkedin.com/in/annie-chang-b85809298/'
        },
                {
            name: 'Xilun "Yolanda" Wang',
            major: 'Mathematics',
            graduation: 'May 2030',
            headshot: 'headshots/xilun-wang.png'
        },
       
               {
            name: 'Muhammad Zain Zeeshan Malik',
            major: 'Computer Science and Economics',
            graduation: 'May 2028',
            headshot: 'headshots/muhammad-malik.png',
            linkedin: 'https://www.linkedin.com/in/mzzmalik/'
        },
              {
            name: 'Avneesh Nikhil Tamhankar',
            major: 'Computer Science & Data Science',
            graduation: 'May 2029',
            headshot: 'headshots/nikhil-tamhankar.png',
            linkedin: 'https://www.linkedin.com/in/avneesh-tamhankar/'
        },
               {
            name: 'Jason Robert Gergler Jr.',
            major: 'Biomedical Engineering',
            graduation: 'May 2027',
            linkedin: 'https://www.linkedin.com/in/jason-gergler-359203183'
        },
        {
            name: 'Brandon Ge',
            major: 'Computer Science and Data Science',
            graduation: 'May 2028',
            headshot: 'headshots/brandon-ge.png',
            linkedin: 'https://www.linkedin.com/in/brandonyge/'
        },
               {
            name: 'Trey Laurore',
            major: 'Biomedical Engineering',
            graduation: 'May 2030',
            headshot: 'headshots/trey-laurore.png',
            linkedin: 'https://www.linkedin.com/in/carlo-d-laurore/'
        },
        {
            name: 'Macey Malik',
            major: 'Neuroscience',
            graduation: 'May 2030',
            headshot: 'headshots/macey-malik.png',
            linkedin: 'https://www.linkedin.com/in/macey-malik/'
        }
       ];

    const highSchoolInterns = [
                {
            name: 'Matthew Huang',
            role: 'High School Research Intern',
            graduation: 'June 2029',
            headshot: 'headshots/matthew-huang.png',
            linkedin: 'https://www.linkedin.com/in/the-matthew-huang/'
        },
               {
            name: 'Griffin Schultz',
            role: 'High School Research Intern',
            graduation: 'June 2027',
            headshot: 'headshots/griffin-schultz.png'
        },
        {
            name: 'Prisha Maheshwary',
            role: 'High School Research Intern',
            graduation: '2029',
            headshot: 'headshots/prisha-maheshwary.png',
            linkedin: 'https://www.linkedin.com/in/prisha-maheshwary/'
        }
    ];

       const projectCatalog = {
        redirectedWalking: 'Boundary-Aware Redirected Walking in Virtual Reality',
        magnetohydrodynamic: 'Magnetohydrodynamic Drive',
        handTracking: 'Hand-Position Tracking Glove',
        spot: 'PAWS: SPOT Assistive Navigation Robot',
        swimmerHand: 'Finger-Position Optimization for Swimming',
        fishCar: 'Biologically Driven Autonomous Vehicle Research',
        mantaRay: 'Acoustic Communication for an Underwater Manta Ray Robot Swarm',
        modularWebAR: 'Modular WebAR Experiences',
        motorcycleAR: 'Mixed-Reality Motorcycle Assembly Training',
        brooksVR: 'Recreating Fred Brooks’s Office in Virtual Reality',
        wavemaker: '30-Channel Wavemaker Control Interface',
        icePIV: 'Remote PIV System for Measuring Iceberg Melt',
        openCTD: 'Low-Cost CTD Sensors for Oceanography',
        hologram: 'Floating Holographic Display',
        immersive360AI: 'Generative AI for Immersive 360° Environments',
                   aiResearchDiscovery: 'AI Research Discovery Platform',
        dorsiflexion: 'Dorsiflexion and Corticomuscular Coherence Measurement System',
        nepalModel: 'Scalable 3D Environment Optimization',
        eelWebsite: 'EEL Website Development',
        augmentedAurality: 'Augmented Aurality',
                heritageExplorer: 'Interactive 3D Heritage Explorer',
                   nepalInterviewTranslation: 'Nepal Interview Transcription and Translation',
        reliable3D: 'Reliable 3D Reconstruction with Radiance Fields',
                floodLens: 'FloodLens 3D',
                             rcVehicleDynamics: 'RC Vehicle Dynamics',
        ocularScreening: 'Ocular Response Impairment Screening',
                   underDisplayGazeTracking: 'Under-Display Gaze Tracking',
              courtLineCalling: 'Multi-Camera Court Line Calling System',
        rampa: 'RAMPA: Robotic Augmented Reality for Machine Programming by Demonstration',
              virtualChemistry: 'Virtual Chemistry Lab',
        carBuffingHeatmap: 'Heatmapping Car Buffing'
    };

    const projectPosters = {
        redirectedWalking: 'images/NepalVR.pdf',
        magnetohydrodynamic: 'images/Magnetohydrodynamic.pdf',
        handTracking: 'images/HandTracking.pdf',
        spot: 'images/SPOT.pdf',
        swimmerHand: 'images/SwimmerHand.pdf',
        fishCar: 'images/AutonomousVehicle.pdf',
        mantaRay: 'images/MantaRay.pdf',
        modularWebAR: 'images/ModularWebAR.pdf',
        motorcycleAR: 'images/MotorcycleAR.pdf',
        brooksVR: 'images/BrooksVR.pdf',
        augmentedAurality: 'images/AugmentedAurality.pdf',
        reliable3D: 'images/NepalModels.pdf'
    };

    const memberProjects = {
                       'Trey Laurore': [{ key: 'spot' }],
        'Macey Malik': [{ key: 'swimmerHand' }, { key: 'dorsiflexion' }],
                'Cooper Uhl': [{ key: 'fishCar' }],
        
                'Elina Wunnava': [{ key: 'fishCar' }],
        'Ethan Kim': [{ key: 'underDisplayGazeTracking' }],
        'Ken Jenkins': [{ key: 'underDisplayGazeTracking' }],
        'Markandeya Yalamanchi': [
            { key: 'redirectedWalking', poster: true }
        ],
        'Tate Semone': [
            { key: 'magnetohydrodynamic', poster: true }
        ],
        'Sofia Morais': [
            { key: 'handTracking', poster: true },
            { key: 'dorsiflexion' }
        ],
        'Elyssa Snively': [
            { key: 'spot', poster: true }
        ],
        'Ishi Varshney': [
            { key: 'spot', poster: true },
            { key: 'immersive360AI' }
        ],
        'Alexa Tinajero': [
            { key: 'spot', poster: true }
        ],
               'Lily Foo': [
            { key: 'swimmerHand', poster: true },
            { key: 'rcVehicleDynamics' }
        ],
                'Riley Goodwin': [
            { key: 'fishCar', poster: true },
            { key: 'handTracking', poster: true },
            { key: 'dorsiflexion' },
            { key: 'ocularScreening' }
        ],
        'Ethan DeRosa': [
            { key: 'fishCar', poster: true }
        ],
        'Coleman Stephens': [
            { key: 'spot', poster: true }
        ],
        'Mihika Tyagi': [
            { key: 'redirectedWalking', poster: true },
            { key: 'immersive360AI' }
        ],
        'Siera Gashi': [
            { key: 'handTracking', poster: true },
            { key: 'dorsiflexion' }
        ],
        'William Keffer': [
            { key: 'eelWebsite' }
        ],
        'Alexander Yevchenko': [
            { key: 'handTracking', poster: true },
            { key: 'dorsiflexion' }
        ],
        'Darwin Lemus': [
            { key: 'modularWebAR', poster: true }
        ],
        'Toluwani Ilesanmi': [
            { key: 'mantaRay', poster: true }
        ],
        'David Majernik': [
            { key: 'redirectedWalking', poster: true }
        ],
        'Matthew Czar': [
            { key: 'swimmerHand', poster: true }
        ],
        'Noah Butler': [
            { key: 'motorcycleAR', poster: true },
            { key: 'redirectedWalking', poster: true }
        ],
        'Matias Magallanes': [
            { key: 'fishCar', poster: true }
        ],
        'Sanskriti Negi': [
            { key: 'mantaRay', poster: true },
            { key: 'icePIV' }
        ],
       
                'Matthew Rastovski': [
            { key: 'fishCar', poster: true },
            { key: 'openCTD' }
        ],
        'Adrian Hito': [
            { key: 'wavemaker' }
        ],
        'Adam Qaimari': [
            { key: 'fishCar' },
            { key: 'dorsiflexion' }
        ],
        'Alex Salinas': [
            { key: 'hologram' },
            { key: 'brooksVR', poster: true }
        ],
        'Alexander Caza': [
            { key: 'wavemaker' }
        ],
               'Allen Solomon': [
            { key: 'hologram' },
            { key: 'brooksVR', poster: true }
        ],
               'Brandon Ge': [
            { key: 'immersive360AI' }
        ],
        'Jason Robert Gergler Jr.': [
            { key: 'fishCar' }
        ],
                'Joseph Sabo': [
            { key: 'fishCar', poster: true },
            { key: 'ocularScreening' }
        ],
                'Karthik Dundigalla': [
            { key: 'floodLens' }
        ],
        'Lillian Gann': [
            { key: 'icePIV' }
        ],
               'Luke Hyatt': [
            { key: 'spot', poster: true },
            { key: 'nepalModel' }
        ],
                              'Nichola Wells': [
            { key: 'rcVehicleDynamics' }
        ],
        'Agastya Maheshwari': [
            { key: 'courtLineCalling' }
        ],
               'Vedh Krishnan': [
            { key: 'courtLineCalling' }
        ],
        'Kevin Xie': [
            { key: 'courtLineCalling' }
        ],
                'Nil Zeren Dogan': [
            { key: 'rampa' }
        ],
               'Jesvitha Maria Jayakaran': [
            { key: 'virtualChemistry' }
        ],
        'Avery Yurui Yang': [
            { key: 'augmentedAurality' }
        ],
        'Samantha Chang': [
            { key: 'heritageExplorer' }
        ],
                'Annie Chang': [{ key: 'heritageExplorer' }],
                'Xilun "Yolanda" Wang': [{ key: 'heritageExplorer' }],
        'Matthew Huang': [{ key: 'nepalInterviewTranslation' }],
                'Muhammad Zain Zeeshan Malik': [
            { key: 'aiResearchDiscovery' }
        ],
                'Avneesh Nikhil Tamhankar': [
            { key: 'aiResearchDiscovery' }
        ],
               'Griffin Schultz': [
            { key: 'carBuffingHeatmap' }
        ],
        'Prisha Maheshwary': [
            { key: 'virtualChemistry' }
        ],
        'Andy Choe': [
            { key: 'augmentedAurality', poster: true }
        ],
        'Meghan Parker': [
            { key: 'augmentedAurality', poster: true }
        ],
        'Fletcher Stuart': [
                       {
                key: 'heritageExplorer',
                resourceUrl: 'https://swayambhu-stories.vercel.app/',
                resourceText: 'View Online Presentation'
            }
        ],
        'Ethan Hernandez': [
            { key: 'brooksVR', poster: true }
        ],
        'Ansh Aryan': [
            { key: 'reliable3D', poster: true }
        ]
    };

    function renderMemberProjects(name) {
        const assignments = memberProjects[name];

        if (!assignments || assignments.length === 0) return '';

        const output = [
            '<div class="member-projects">',
            '<p class="person-role">Projects</p>'
        ];

        assignments.forEach(function(assignment) {
            const title = projectCatalog[assignment.key];

            if (!title) return;

            output.push(
                '<div class="member-project-entry">',
                '<p class="person-bio">', title, '</p>'
            );

            if (assignment.poster && projectPosters[assignment.key]) {
                output.push(
                    '<a class="research-link" href="',
                    projectPosters[assignment.key],
                    '" target="_blank" rel="noopener noreferrer">',
                    '2026 Celebration of Undergraduate Research Poster',
                    '</a>'
                );
            }
            if (assignment.resourceUrl) {
                output.push(
                    '<a class="research-link" href="',
                    assignment.resourceUrl,
                    '" target="_blank" rel="noopener noreferrer">',
                    assignment.resourceText || 'View Project Resource',
                    '</a>'
                );
            }
            output.push('</div>');
        });

        output.push('</div>');
        return output.join('');
    }

    const alumni = [
        {
            name: 'Andy Choe',
            major: 'Biomedical Engineering',
            graduation: 'May 2026',
            project: 'Augmented Aurality',
            headshot: 'headshots/andy-choe.jpg',
            linkedin: 'https://www.linkedin.com/in/seungchoe'
        },
        {
            name: 'Meghan Parker',
            major: 'Biomedical Engineering',
            graduation: 'May 2026',
            project: 'Augmented Aurality',
            headshot: 'headshots/meghan-parker.jpg',
            linkedin: 'https://www.linkedin.com/in/meghan-parker-2746ba303'
        },
        {
            name: 'Fletcher Stuart',
            major: 'Computer Science',
            graduation: 'May 2026',
            project: '',
            headshot: 'headshots/fletcher-stuart.jpg',
            linkedin: 'https://www.linkedin.com/in/fletcher-stuart-931695126'
        },
        {
            name: 'Ethan Hernandez',
            major: 'Computer Science',
            graduation: 'May 2026',
            project: 'Recreating Fred Brooks’s Office in Virtual Reality',
            headshot: 'headshots/ethan-hernandez.jpg',
            linkedin: 'https://www.linkedin.com/in/ethan-hernandez-3aa509236'
        },
        {
            name: 'Ansh Aryan',
            major: 'Computer Science',
            graduation: 'May 2026',
            project: 'Reliable 3D Reconstruction with Radiance Fields',
            headshot: 'headshots/ansh-aryan.jpeg',
            linkedin: 'https://www.linkedin.com/in/ansh-aryan03'
        }
    ];

       const collaboratingAreas = [
        {
            name: 'Computer Science',
            url: 'https://cs.unc.edu/'
        },
        {
            name: 'Applied Mathematics',
            url: 'https://amath.unc.edu/'
        },
        {
            name: 'Biomedical Engineering',
            url: 'https://bme.unc.edu/'
        },
        {
            name: 'Exercise and Sport Science',
            url: 'https://exss.unc.edu/'
        },
        {
            name: 'Earth, Marine and Environmental Sciences',
            url: 'https://emes.unc.edu/'
        },
        {
            name: 'Physical Therapy',
            url: 'https://www.med.unc.edu/healthsciences/physical/'
        },
        {
            name: 'Religious Studies',
            url: 'https://religion.unc.edu/'
        }
    ];

   
 

    alumni.sort(function(a, b) {
        return a.name
            .split(' ')
            .pop()
            .toLowerCase()
            .localeCompare(
                b.name.split(' ').pop().toLowerCase()
            );
    });

    const parts = [];

    parts.push(
        '<h1 class="expanded-title">Members &amp; Collaborators</h1>',
        '<div class="people-section">',
        '<h2 class="people-section-title">Lab Director</h2>',
        '<div class="people-grid director-grid">',
        '<div class="person-card director-card">',
        '<img class="person-image person-headshot" ',
        'src="headshots/Jim_Mahaney_Headshot.jpg" ',
        'alt="Jim Mahaney" loading="lazy" decoding="async">',
        '<h3 class="person-name">', labDirector.name, '</h3>',
        '<p class="person-role">', labDirector.role, '</p>',
               '<p class="person-bio director-bio">',
        '<strong>Jim Mahaney is the Director of Engineering and Research ',
        'for the Department of Computer Science at the University of ',
        'North Carolina at Chapel Hill.</strong> Since first joining ',
        'Carolina as a student assistant in 1997, he has designed and ',
        'fabricated experimental systems across areas including robotics ',
        'and medical devices, augmented and virtual reality, sensing ',
        'technologies, fluid dynamics, and large-scale 3D capture and ',
        'reconstruction. He later returned to lead the facility, bringing ',
        'his career at Carolina full circle. ',
               'In fall 2024, he established the Experimental Engineering Lab under ',
        'its current name. In fall 2025, he began piloting an approach to ',
        'research engineering that combines faculty collaborations, student-led research, specialized technical ',
        'training, and credit-bearing courses. His experience across these ',
        'fields allows him to support the wide range of projects and ',
        'student interests found in the EEL. His current work focuses ',
        'on hands-on engineering education and helping undergraduate ',
        'research engineers develop practical skills in electronics, machining, ',
        'welding, fabrication, and rapid prototyping while building ',
        'systems for active research projects.',
        '</p>',
        '<a class="research-link" href="https://research.unc.edu/2025/09/03/rooted-jim-mahaney/" target="_blank" rel="noopener noreferrer">Read the UNC Research profile, “Rooted: Jim Mahaney”</a>',
        '</div>',
        '</div>',
        '</div>'
    );

    parts.push(
        '<div class="people-section">',
        '<h2 class="people-section-title">',
       'Current Undergraduate Research Engineers',
        '</h2>',
        '<div class="people-grid featured-grid current-researchers-grid">'
    );

          const currentMembers = featuredMembers
        .concat(otherMembers)
        .sort(function(a, b) {
            const aHasHeadshot = Boolean(a.headshot);
            const bHasHeadshot = Boolean(b.headshot);

            // Students with headshots always come first.
            if (aHasHeadshot !== bHasHeadshot) {
                return aHasHeadshot ? -1 : 1;
            }

            // Within each group, alphabetize by last name.
            const aParts = a.name.trim().split(/\s+/);
            const bParts = b.name.trim().split(/\s+/);
            const aLast = aParts[aParts.length - 1];
            const bLast = bParts[bParts.length - 1];

            const lastNameComparison = aLast.localeCompare(bLast);

            if (lastNameComparison !== 0) {
                return lastNameComparison;
            }

            // Tie-breaker if two people have the same last name.
            return a.name.localeCompare(b.name);
        });
             const majorAliases = {
                         'MadTech': 'Media Arts, Design and Technology (MadTech)',
        'Math': 'Mathematics',
        'Business': 'Business Administration',
        'Statistics': 'Statistics and Analytics',
        'Biochemistry': 'Chemistry – Biochemistry Track',
        'Applied Mathematics': 'Mathematics – Applied Option',
        'Engineering Physics': 'Physics – Engineering Physics Option',
        'Chemistry with a Focus in Analytical Chemistry': 'Chemistry',
        'Applied Sciences with Track in Materials Engineering': 'APS – Materials Engineering Track'
    };
    const majorCounts = {};

    currentMembers.forEach(function(member) {
        if (!member.major) return;

               member.major
            .replace(/Media Arts, Design and Technology \(MadTech\)/g, 'MadTech')
            .split(/\s*(?:,|&|\band\b)\s*/i)
            .map(function(major) {
                return major.trim();
            })
            .filter(Boolean)
            .forEach(function(major) {
                const normalizedMajor = majorAliases[major] || major;

                majorCounts[normalizedMajor] =
                    (majorCounts[normalizedMajor] || 0) + 1;
            });
    });

    EELStats.studentCount = currentMembers.length;
       EELStats.collaboratingAreaNames = collaboratingAreas.map(area => area.name);
    EELStats.collaboratorCount = EELStats.collaboratingAreaNames.length;
       EELStats.majorCounts = Object.entries(majorCounts).sort(function(a, b) {
        return a[0].localeCompare(b[0]);
    });
    for (let i = 0; i < currentMembers.length; i++) {
        const member = currentMembers[i];

        parts.push('<div class="person-card featured-card">');

        if (member.headshot) {
            parts.push(
                '<img class="person-image person-headshot" src="',
                member.headshot,
                '" alt="',
                member.name,
                '" loading="lazy" decoding="async">'
            );
        } else {
            const initials = member.name
                .split(' ')
                .map(function(namePart) {
                    return namePart[0];
                })
                .join('');

            parts.push(
                '<div class="person-image placeholder-image" aria-hidden="true">',
                '<span>', initials, '</span>',
                '</div>'
            );
        }

        parts.push(
            '<div class="person-name-row">',
            '<h3 class="person-name">', member.name, '</h3>',
            linkedinLink(member.linkedin),
            '</div>'
        );

        if (member.major) {
            parts.push(
                '<p class="person-details">',
                member.major
            );

            if (member.graduation) {
                parts.push(
                    ' · ',
                    getStudentStatus(member.graduation, member.status)
                );
            }

            parts.push('</p>');
        } else {
            parts.push('<p class="person-role">Research Team</p>');
        }

                    if (member.affiliation) {
            parts.push(
                '<p class="person-graduation">',
                member.affiliation,
                '</p>'
            );
        }

        if (member.graduation) {
            parts.push(
                '<p class="person-graduation">',
                'Expected Graduation: ',
                member.graduation,
                '</p>'
            );
        }
        parts.push(renderEELSemesters(member));
       
        parts.push(
            accoladeBadge(member.name),
            foundingBadge(member.name),
            renderMemberProjects(member.name),
            '</div>'
        );
    }
                                      parts.push('</div>', '</div>');

    parts.push(
        '<div class="people-section">',
        '<h2 class="people-section-title">High School Research Interns</h2>',
        '<p class="people-section-intro">',
        'High school students contributing to active EEL research and engineering projects.',
        '</p>',
        '<div class="people-grid featured-grid">'
    );

    for (let i = 0; i < highSchoolInterns.length; i++) {
        const intern = highSchoolInterns[i];

        parts.push('<div class="person-card featured-card">');

        if (intern.headshot) {
            parts.push(
                '<img class="person-image person-headshot" src="',
                intern.headshot,
                '" alt="',
                intern.name,
                '" loading="lazy" decoding="async">'
            );
        } else {
            const initials = intern.name
                .split(' ')
                .map(function(namePart) {
                    return namePart[0];
                })
                .join('');

            parts.push(
                '<div class="person-image placeholder-image" aria-hidden="true">',
                '<span>', initials, '</span>',
                '</div>'
            );
        }

        parts.push(
            '<div class="person-name-row">',
            '<h3 class="person-name">', intern.name, '</h3>',
            linkedinLink(intern.linkedin),
            '</div>',
            '<p class="person-role">', intern.role, '</p>'
        );

        if (intern.graduation) {
            parts.push(
                '<p class="person-graduation">',
                'High School Graduation: ',
                intern.graduation,
                '</p>'
            );
        }

        parts.push(
                        accoladeBadge(intern.name),
            renderMemberProjects(intern.name),
            '</div>'
        );
    }

    parts.push('</div>', '</div>');

    parts.push(
        '<div class="people-section collaborators-section">',
        '<h2 class="people-section-title">',
        'Collaborating Academic Areas',
        '</h2>',
        '<div class="collaborator-grid">'
    );

    for (let i = 0; i < collaboratingAreas.length; i++) {
        const area = collaboratingAreas[i];

        parts.push(
            '<a class="person-card collaborator-card" href="',
            area.url,
            '" target="_blank" rel="noopener noreferrer">',
            '<h3 class="person-name">', area.name, '</h3>',
            '<span class="collaborator-link-label">',
            'Visit department website ',
            '<span aria-hidden="true">↗</span>',
            '</span>',
            '</a>'
        );
    }

    parts.push('</div>', '</div>');

    parts.push(
        '<div class="people-section">',
        '<h2 class="people-section-title">EEL Alumni</h2>',
        '<p class="people-section-intro">',
       'Recognizing former undergraduate research engineers who contributed to the ',
        'EEL and graduated from UNC-Chapel Hill.',
        '</p>',
        '<div class="people-grid featured-grid alumni-grid">'
    );

    for (let i = 0; i < alumni.length; i++) {
        const member = alumni[i];

        parts.push(
            '<div class="person-card featured-card alumni-card">',
            '<img class="person-image person-headshot" src="',
            member.headshot,
            '" alt="',
            member.name,
            '" loading="lazy" decoding="async">',
            '<div class="person-name-row">',
            '<h3 class="person-name">', member.name, '</h3>',
            linkedinLink(member.linkedin),
            '</div>',
            '<p class="person-details">',
            member.major,
            '</p>',
            '<p class="person-graduation">',
            'Graduated: ',
            member.graduation,
            '</p>',
            renderEELSemesters(member),
            foundingBadge(member.name),
            renderMemberProjects(member.name),
            '</div>'
        );
    }

    parts.push('</div>', '</div>');

    return parts.join('');
}
           

function getAboutContent() {
    if (!_contentCache.projects) {
        _contentCache.projects = getProjectsContent();
    }

    if (!_contentCache.people) {
        _contentCache.people = getPeopleContent();
    }

    const majorList = EELStats.majorCounts.map(function(item) {
        return '<li><strong>' + item[0] + ':</strong> ' + item[1] + '</li>';
    }).join('');

    return `
               <h1 class="expanded-title">EEL at a Glance</h1>
        <div class="content-section">
            <p class="about-text">The Experimental Engineering Lab sits at the intersection of engineering and undergraduate research. Students build equipment for faculty research, develop their own prototypes, and learn to work through the unknowns that make research different from a classroom assignment. Based in UNC’s Department of Computer Science, the lab brings together students and researchers from across campus.</p>
            <p class="about-text" style="text-align: center; margin: 40px 0;">
                <em>“I want to use research to impact students, not use students to impact research.”</em>
                <span style="display: block; margin-top: 12px;">— Jim Mahaney</span>
            </p>
                       <div class="about-stats">
                <div class="about-stat">
                    <strong class="about-stat-number">${EELStats.studentCount}</strong>
                    <span class="about-stat-label">Undergraduate Research Engineers</span>
                </div>
                <div class="about-stat">
                    <strong class="about-stat-number">${EELStats.projectCount}</strong>
                    <span class="about-stat-label">Research Projects</span>
                    <span class="about-stat-label">${EELStats.currentProjectCount} current, ${EELStats.developingProjectCount} in development</span>
                </div>
                <div class="about-stat">
                    <strong class="about-stat-number">${EELStats.collaboratorCount}</strong>
                    <span class="about-stat-label">Collaborating Academic Areas</span>
                </div>
            </div>

            <h2 class="section-title" style="text-align: center;">Student Majors and Tracks</h2>
                      <p class="about-text" style="text-align: center;">EEL undergraduate research engineers represent a broad range of academic programs across Carolina.</p>
                                                           <ul class="requirements-list" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); column-gap: 80px; max-width: 760px; margin: 0 auto; padding-left: 0; text-align: left;">
                ${majorList}
            </ul>

            <div class="research-entry-media" style="max-width:1200px; margin:28px auto 42px;">
                             <img src="images/CarDemo.webp" alt="Students demonstrating an autonomous vehicle project to visitors during an EEL open house" width="1600" height="1000" loading="lazy" decoding="async">
            </div>
            <h2 class="section-title">Research Engineering for Carolina</h2>
            <p class="about-text">Many research questions require equipment, instruments, or technologies that do not already exist. The EEL provides the engineering expertise, facilities, and technical capabilities to develop these systems, working with researchers to move from initial concepts through design, fabrication, integration, and testing. This allows researchers to pursue questions that might otherwise be limited by the availability of specialized equipment or technical expertise.</p>
<p class="about-text">The EEL brings together traditional engineering and emerging technologies within a single research environment. Its facilities support precision machining, welding, additive manufacturing, electronics development, robotics, experimental testing, scientific computing, artificial intelligence, and immersive visualization. By combining these capabilities, the lab can develop complete research systems that require expertise across multiple engineering disciplines. The following examples illustrate how these disciplines are applied to research and education across campus.</p>
<p class="about-text"><strong>Mechanical Engineering:</strong> Working with <strong>Ken Zhao</strong> in Earth, Marine and Environmental Sciences, EEL students designed and fabricated a system that lifts 300-pound blocks of ice and positions them at specified angles in a 120-foot wave tank. This work involves mechanical design, 3D modeling, material selection, precision machining, welding, fabrication, and mechanical assembly. Students enrolled in COMP 290 contribute directly to the manufacturing of components for the research system, gaining practical engineering experience while supporting active faculty research. The team is also developing a particle image velocimetry (PIV) system, including custom camera and laser mounts and supporting electronics, to measure how water flows around the ice as it melts.</p>
<p class="about-text"><strong>Electrical Engineering:</strong> Working with <strong>Praneeth Chakravarthula</strong> in Computer Science, EEL students are developing wearable technology designed to help users isolate a speaker's voice in noisy environments through the Augmented Aurality project. The project encompasses electronic system design, circuit board development, microphone array integration, embedded computing, audio signal acquisition, and digital signal processing. Students must address the challenges of integrating electronic components, processing multiple audio signals, and packaging the electronics into a functional wearable system.</p>
<p class="about-text"><strong>Software Engineering:</strong> In collaboration with <strong>Lauren Leve</strong> in Religious Studies, the EEL is developing an integrated suite of software tools to support research and classroom instruction. This work spans database architecture, backend development, web development, and desktop and virtual reality applications built using both Unity and Unreal Engine. These applications include SwayamView, a multi-user virtual reality application that allows students to explore a full-scale 3D reconstruction of the Swayambhu temple complex in Nepal together. The project encompasses real-time 3D rendering, spatial interaction, redirected walking, and synchronized multi-user experiences.</p>
<p class="about-text"><strong>Multidisciplinary Engineering:</strong> Working with <strong>Jessica Cassidy</strong> in Physical Therapy, EEL students are combining mechanical, electrical, and software engineering to develop an instrumented ankle dorsiflexion and plantarflexion system for studying walking recovery after stroke. Students designed and manufactured the mechanical hardware, designed and wired the electronic instrumentation, and integrated a load cell, an HX711 amplifier with analog-to-digital conversion, and an ESP8266 microcontroller. Students also developed custom software in MATLAB for sensor calibration, force measurement, and patient data acquisition. The system allows researchers to measure ankle force alongside brain and muscle activity, demonstrating how multiple engineering disciplines can be integrated to develop a complete, specialized biomedical research instrument.</p>
            <h2 class="section-title">Undergraduate Research and Engineering Education</h2>
                     <p class="about-text">The EEL’s first undergraduate cohort began in Fall 2024 with 10 students working on seven projects. In Fall 2025, the lab launched a formal pilot to train undergraduates to design and build equipment for faculty research. By Spring 2026, 35 undergraduates were working across 14 active projects.</p>
            <div class="research-entry-media" style="max-width: 1200px; margin: 28px auto 42px;">
                <img src="images/EEL_Growth.png"
                     alt="EEL growth by semester, shown as undergraduate researchers and projects: Fall 2024, 10 and 7; Spring 2025, 19 and 8; Fall 2025, 30 and 11; Spring 2026, 35 and 14; Fall 2026, 53 and 28."
                     width="1664" height="884" loading="lazy" decoding="async"
                     style="height: auto; aspect-ratio: auto; object-fit: contain;">
            </div>
           <p class="about-text">Undergraduates in the EEL take an active role in research rather than simply assisting with established procedures. Students contribute to engineering decisions, take responsibility for project development, and work directly with researchers and students from other disciplines. Some projects originate with faculty research needs, while others are initiated by students who bring their own ideas to the lab.</p>
                                  <p class="about-text">Through this experience, students learn to work with uncertainty, evaluate competing solutions, learn from failure, and develop the judgment needed to solve problems without predetermined answers. They also develop practical skills in machining, welding, electronics, rapid prototyping, robotics, sensing, programming, 3D modeling, and immersive technologies.</p>
           <p class="about-text">Students can build parts for active research projects in COMP 290, pursue a mentored research project through COMP 495, or apply to join an EEL project team. Visit <a class="research-link" href="#join-our-lab">Get Involved</a> for application details.</p>
            <div class="research-entry-media" style="max-width:1200px; margin:28px auto 42px;">
                              <img src="images/GloveDemo.webp" alt="EEL students demonstrating a hand-position tracking glove during an open house" width="1600" height="1000" loading="lazy" decoding="async">
            </div>
            <h2 class="section-title">Collaboration Across Carolina</h2>
                                 <p class="about-text">The EEL currently supports work involving ${new Intl.ListFormat('en-US').format(EELStats.collaboratingAreaNames)}.</p>
           <p class="about-text">Engineering provides a common foundation for collaboration across otherwise very different academic disciplines. Within the EEL, students bring knowledge from their own academic programs while developing skills outside their primary fields of study. Faculty gain access to engineering capabilities beyond those available within their own departments, creating opportunities for research and educational collaborations that might not otherwise occur.</p>
           <p class="about-text">Through the U.S. Department of State’s Diplomacy Lab, the EEL is working with Praneeth Chakravarthula’s Visual Computing and Augmented Intelligence Lab on two projects in development. One will use satellite imagery to identify and map mining sites in Liberia. The other will examine how U.S. technologies can help address marine debris.</p>
            <div class="research-entry-media" style="max-width:1200px; margin:28px auto 42px;">
                               <img src="images/VR.webp" alt="An EEL student guiding a visitor through a virtual reality demonstration" width="1600" height="1000" loading="lazy" decoding="async">
                        </div>

         <h2 class="section-title">Follow the EEL</h2>
<p class="about-text">Follow the Experimental Engineering Lab on LinkedIn and Instagram for research highlights, project updates, student accomplishments, and a look at the engineering work taking place in the lab.</p>
<a class="research-link" href="https://www.linkedin.com/company/experimental-engineering-lab/" target="_blank" rel="noopener noreferrer">Follow the EEL on LinkedIn</a>
<br>
<a class="research-link" href="https://www.instagram.com/experimentalengineeringlab/" target="_blank" rel="noopener noreferrer">Follow @experimentalengineeringlab on Instagram</a>

<h2 class="section-title">In the News</h2>
<p class="about-text"><strong>College of Arts and Sciences</strong> | December 4, 2026</p>
<p class="about-text"><em>From the field to the classroom</em></p>
<p class="about-text">The College of Arts and Sciences features the collaboration between the EEL and Religious Studies, highlighting how fieldwork in Nepal and the engineering work of UNC undergraduates are bringing immersive virtual environments into the classroom.</p>
<a class="research-link" href="https://college.unc.edu/2026/12/from-the-field-to-the-classroom/" target="_blank" rel="noopener noreferrer">Read the College of Arts and Sciences article</a>

<p class="about-text" style="margin-top: 40px;"><strong>The Well</strong> | October 20, 2026</p>
<p class="about-text"><em>These students solve research problems with their hands</em></p>
<p class="about-text">UNC-Chapel Hill features COMP 290 and the EEL, where students learn machining, welding, and fabrication while building equipment for research across campus.</p>
<a class="research-link" href="https://www.unc.edu/posts/2026/10/20/these-students-solve-research-problems-with-their-hands/" target="_blank" rel="noopener noreferrer">Read the UNC-Chapel Hill article</a>

<p class="about-text" style="margin-top: 40px;"><strong>The Daily Tar Heel</strong> | September 9, 2026</p>
<p class="about-text"><em>Religious studies class transports students to Nepal through virtual reality</em></p>
<p class="about-text">The Daily Tar Heel looks at how 3D models and virtual reality developed through the EEL are being used in RELI 283 to bring field research from Nepal into the classroom.</p>
<a class="research-link" href="https://dailytarheel.com/480769/lifestyle/religious-studies-class-transports-students-to-nepal-through-virtual-reality/" target="_blank" rel="noopener noreferrer">Read the Daily Tar Heel article</a>
            <h2 class="section-title">Facilities and Technical Capabilities</h2>
            <p class="about-text">The EEL continues a long tradition of maintaining the ability to design and build specialized research systems within Computer Science. Its facilities include an electronics laboratory, machine shop, rapid-fabrication space, wet lab, and shielded room.</p>
            <p class="about-text">Current capabilities include:</p>
            <ul class="requirements-list">
                <li>Precision machining and metal fabrication</li>
                <li>Welding</li>
                <li>Electronics design and assembly</li>
                <li>Rapid prototyping and 3D printing</li>
                <li>Robotics and autonomous systems</li>
                <li>Sensors and experimental instrumentation</li>
                <li>Virtual and augmented reality</li>
                <li>Redirected walking and immersive simulation</li>
                <li>Large-scale 3D capture and reconstruction</li>
                <li>Custom research-system design and integration</li>
            </ul>
            <p class="about-text">Bringing these capabilities together allows researchers and students to develop complete experimental systems on site rather than distributing the work among unrelated facilities or relying entirely on commercial equipment.</p>
            <div class="research-entry-media" style="max-width:1200px; margin:28px auto 42px;">
                              <img src="images/Soldering.webp" alt="An EEL student assembling electronics at a laboratory workbench" width="1600" height="1000" loading="lazy" decoding="async">
            </div>
            <h2 class="section-title">Four Decades of Research Engineering</h2>
            <p class="about-text">The EEL continues a four-decade tradition of building innovative research systems within UNC Computer Science. The facility traces its origins to the Microelectronics Systems Laboratory, established in the 1980s to support research requiring specialized computing hardware.</p>
            <p class="about-text">Among the best-known systems developed through this tradition were the Pixel-Planes and PixelFlow graphics engines. These were among the fastest real-time rendering systems of their era and were widely recognized for their innovative, massively parallel architectures. Their designs explored concepts such as per-pixel processing and scalable rendering pipelines that later became central to modern graphics processors.</p>
                      <p class="about-text">More recently, the facility was known as the Applied Engineering Lab. In Fall 2024, Jim Mahaney, Director of Engineering and Research, renamed it the Experimental Engineering Lab to reflect its continuing role in designing and building experimental systems for research at Carolina.</p>
            <p class="about-text">The technology has changed, but the underlying purpose of the lab remains the same: important research often requires the ability to engineer and build new systems in-house. Today, the EEL combines that research-engineering tradition with a growing undergraduate program, giving a new generation of students the opportunity to participate directly in creating the tools and technologies that make discovery possible.</p>

            <h2 class="section-title">Building a Sustainable Campus Resource</h2>
            <p class="about-text">The EEL’s growth demonstrates what can be accomplished by combining existing University facilities with experienced research-engineering leadership, undergraduate talent, faculty collaboration, and outside support.</p>
            <p class="about-text">Fundraising has already provided additional resources for student research and lab development. As the program grows, the EEL will continue expanding collaborations across Carolina while maintaining the close technical mentoring, practical training, and project support that make its work effective.</p>
            <p class="about-text">The goal is not simply to complete more projects. It is to create a sustainable research-engineering resource that helps faculty pursue ambitious ideas, gives students meaningful roles in discovery, and strengthens the connections among research, teaching, engineering, and the liberal arts at Carolina.</p>
        </div>
    `;
}

function getJoinContent() {
    return `
        <h1 class="expanded-title">Get Involved</h1>
        <div class="content-section">
            <div class="join-poster">
                <img src="images/jointhelab.png" alt="Experimental Engineering Lab" class="join-poster-img" loading="lazy" decoding="async">
            </div>

            <div class="get-involved-options">
                <div class="get-involved-column">
                    <h2 class="get-involved-title">Join</h2>
                    <p class="get-involved-description">
                        UNC students can contribute directly to active EEL research and engineering projects while developing practical technical and research skills.
                    </p>
                    <a href="application.html" class="apply-now-btn">
                        <span class="btn-text">JOIN</span>
                        <span class="btn-icon">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M5 12h14M12 5l7 7-7 7"/>
                            </svg>
                        </span>
                    </a>
                </div>

                <div class="get-involved-column">
                    <h2 class="get-involved-title">Collaborate</h2>
                    <p class="get-involved-description">
                        Faculty, research groups, departments, and external partners can work with the EEL on research, prototyping, experimental systems, and undergraduate research projects.
                    </p>
                    <a href="collaboration.html" class="apply-now-btn">
                        <span class="btn-text">COLLABORATE</span>
                        <span class="btn-icon">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M5 12h14M12 5l7 7-7 7"/>
                            </svg>
                        </span>
                    </a>
                </div>

                <div class="get-involved-column">
                    <h2 class="get-involved-title">Support</h2>
                    <p class="get-involved-description">
                        Individuals and organizations can support undergraduate research, equipment, materials, student projects, and continued development of the lab.
                    </p>
                    <a href="support.html" class="apply-now-btn">
                        <span class="btn-text">SUPPORT</span>
                        <span class="btn-icon">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M5 12h14M12 5l7 7-7 7"/>
                            </svg>
                        </span>
                    </a>
                </div>
            </div>
        </div>
    `;
}

// ============================================
// INTERLOCKING GEARS - Panel Icons
// ============================================
// The gear icons are drawn by the ambient engine from the same geometry
// (EELAmbient.GEAR_CONFIG / buildGearPaths): large gear, small gear, then
// the large gear's teeth clipped to the small gear so the teeth interlock.

function initPanelGearIcons() {
    AmbientHost.createGearIcons(document.querySelectorAll('.panel-icon'));
}

// ============================================
// INITIALIZATION
// ============================================

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        ThemeManager.init();
        AmbientHost.init();
                updateCardStats();
        initPanelGearIcons();
        radialPanelPhysics = new RadialPanelPhysics();
        startVisualRuntime();

        setTimeout(() => {
            document.querySelectorAll('.js-positioned:not(.ready)').forEach(el => el.classList.add('ready'));
        }, 2000);

    });
} else {
    ThemeManager.init();
    AmbientHost.init();
        updateCardStats();
    initPanelGearIcons();
    radialPanelPhysics = new RadialPanelPhysics();
    startVisualRuntime();
}

// Build the expanded pages ahead of time once the page has loaded.
(function() {
    const start = () => { if (!window.__EEL_TEST__) PagePrerender.scheduleIdleBuild(); };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start);
})();

// Release the ambient renderer on page unload
window.addEventListener('beforeunload', function() {
    AmbientHost.dispose();
});

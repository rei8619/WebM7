// Touches that go wrong on a phone. core/touchfix.js and pc98/js/touchfix.js are the same file twice.
//
// 1. Opened from the home screen of an iPhone, WebKit can leave the page scrolled by the height of the
//    status bar after the phone was turned, after another app, or after the keyboard. The page looks
//    right, and scrollY says 0, but each touch lands lower than the finger by that height. A scroll to
//    where the page already is does nothing, so the page goes one dot away and comes back.
// 2. A finger whose end the browser never told (a notification, the app switcher) leaves its button held,
//    and a held button takes no other finger. Such fingers are ended here for all buttons at once.

/** Tell the buttons when a finger is gone without a pointerup or pointercancel. */
export function endLostFingers() {
    const down = new Map();     // pointerId -> where it began
    const lost = () => {
        const all = [...down];
        down.clear();
        for (const [pointerId, target] of all) target.dispatchEvent(new PointerEvent('pointercancel', { pointerId, pointerType: 'touch', bubbles: true }));
    };
    addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        if (e.isPrimary) lost();        // the first finger: no other one can be there
        down.set(e.pointerId, e.target);
    }, true);
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => { down.delete(e.pointerId); }, true);
    let left = 0;
    const count = (e) => {
        clearTimeout(left);
        if (!e.touches.length) left = setTimeout(lost, 50);
    };
    for (const type of ['touchstart', 'touchend', 'touchcancel']) addEventListener(type, count, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) lost(); });
    return { lost, get fingers() { return down.size; } };
}

/** Put the page back under the finger. Only for a page opened from the home screen of an iPhone or iPad. */
export function keepInPlace(fingers) {
    if (navigator.standalone !== true) return;
    const root = document.documentElement;
    let busy = false, scrolled = 0, last = 0, timers = [], calm = 0;
    const frame = () => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
    const writing = () => !!document.activeElement?.matches('input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=file]), textarea, select, [contenteditable]');
    const fixed = () => getComputedStyle(document.body).position === 'fixed';
    const locked = () => fixed() || getComputedStyle(document.body).overflowY === 'hidden';
    async function settle() {
        if (busy || document.hidden || fingers.fingers || writing() || performance.now() - scrolled < 300) return;
        busy = true;
        last = performance.now();
        const home = fixed() ? 0 : scrollY, room = root.scrollHeight - innerHeight;
        const away = home + 1 <= room ? home + 1 : home ? home - 1 : 1;
        const was = root.style.minHeight;
        if (away > room) root.style.minHeight = 'calc(100% + 2px)';
        scrollTo({ left: 0, top: away, behavior: 'instant' });
        await frame();
        scrollTo({ left: 0, top: home, behavior: 'instant' });
        await frame();
        root.style.minHeight = was;
        busy = false;
    }
    // WebKit moves the page some time after the event, so more than once.
    const soon = () => { timers.forEach(clearTimeout); timers = [300, 1000, 2500].map((ms) => setTimeout(settle, ms)); };
    for (const type of ['resize', 'orientationchange', 'pageshow', 'focus', 'focusout']) addEventListener(type, soon);
    document.addEventListener('visibilitychange', soon);
    addEventListener('scroll', () => { if (!busy) scrolled = performance.now(); }, { passive: true });
    // Whatever else moved it: between touches, where the page itself is not scrolled by hand.
    addEventListener('touchstart', () => clearTimeout(calm), { capture: true, passive: true });
    addEventListener('touchend', (e) => {
        clearTimeout(calm);
        if (!e.touches.length && performance.now() - last > 5000) calm = setTimeout(() => { if (locked()) settle(); }, 500);
    }, { capture: true, passive: true });
    soon();
}

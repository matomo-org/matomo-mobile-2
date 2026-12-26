// GPL-3.0-or-later
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {EventEmitter} = require('node:events');
const source = fs.readFileSync(require.resolve('../app/controllers/live_visitors'), 'utf8');

function events() {
    const emitter = new EventEmitter();
    emitter.addEventListener = emitter.on;
    emitter.removeEventListener = emitter.off;
    return emitter;
}

function report(seconds = 45) {
    const app = events(), index = events(), requests = [], timers = new Map();
    let next = 0, countdown = false;
    const session = Object.assign(events(), {
        getAccount: () => ({}), getWebsite: () => ({id: 1}), getSegment: () => null
    });
    const noop = () => {};
    const modules = {
        mobilePreferences: {getSeconds: () => seconds},
        session, layout: {open: noop}, L: key => key,
        'ui/helper': {getAndroidActivity: () => ({})},
        'ui/emptydata': function () { this.cleanupIfNeeded = this.show = noop; }
    };
    const api = {};
    const context = vm.createContext({
        Ti: {App: app}, exports: api, require: name => modules[name],
        _: {forEach: (rows, fn) => rows.forEach(fn)},
        Alloy: {
            createCollection: () => ({fetchVisitors(a, s, id, render) { requests.push(render); }}),
            createController: () => ({getView: () => ({})})
        },
        $: {
            index, headerBar: {off: noop}, destroy: noop, off: noop,
            liveTable: {setData(rows) { this.data = rows; }, removeEventListener: noop},
            content: {show: noop, hide: noop}, loadingindicator: {show: noop, hide: noop},
            countdown: {init: noop, start() { assert.equal(countdown, false); countdown = true; },
                stop() { countdown = false; }}
        },
        setTimeout(fn, delay) { timers.set(++next, {fn, delay}); return next; },
        clearTimeout(id) { timers.delete(id); }
    });
    vm.runInContext('String.format = s => s;', context);
    vm.runInContext(source, context);
    // Alloy wires these handlers in live_visitors.xml.
    index.on('focus', context.restartTimerIfSomeVisitorsAreAlreadyDisplayed);
    index.on('close', context.onClose);
    api.open();
    return {
        app, index, requests,
        reply(rows = [{}]) { requests.at(-1)({}, {}, {}, rows); },
        expect(delay) {
            assert.deepEqual([...timers.values()].map(t => t.delay), delay ? [delay] : []);
            assert.equal(countdown, !!delay);
        },
        tick() {
            const [id, timer] = timers.entries().next().value;
            timers.delete(id);
            timer.fn();
        }
    };
}

test('Android resumes once without reopening the real-time report', () => {
    const r = report();
    r.reply();
    r.expect(45000);
    for (let cycle = 1; cycle <= 3; cycle++) {
        r.app.emit('pause');
        r.app.emit('pause');
        r.expect();
        r.app.emit('resume');
        r.app.emit('resume');
        r.index.emit('focus');
        r.expect(3000);
        r.tick();
        assert.equal(r.requests.length, cycle + 1);
        r.expect();
        r.reply();
        r.expect(45000);
    }
});

test('a covered report waits for focus even after a background response', () => {
    const r = report();
    r.index.emit('blur');
    r.app.emit('pause');
    r.reply();
    r.expect();
    r.app.emit('resume');
    r.expect();
    r.index.emit('focus');
    r.expect(20000);
});

test('resume while loading does not overlap requests, empty reports can retry', () => {
    const r = report();
    r.app.emit('pause');
    r.app.emit('resume');
    r.expect();
    r.reply([]);
    r.app.emit('pause');
    r.app.emit('resume');
    r.expect(3000);
});

test('closing removes lifecycle listeners and ignores late results', () => {
    const r = report();
    r.index.emit('close');
    r.reply();
    r.expect();
    for (const event of ['pause', 'resume']) assert.equal(r.app.listenerCount(event), 0);
    assert.equal(r.index.listenerCount('blur'), 0);
});

test('classic live report uses the configured interval after each response', () => {
    for (const seconds of [5, 30, 120]) {
        const r = report(seconds);
        r.reply();
        r.expect(seconds * 1000);
        r.tick();
        r.expect();
        r.reply();
        r.expect(seconds * 1000);
    }
});

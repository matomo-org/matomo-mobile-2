// Matomo Mobile • GPL-3.0-or-later
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../app/lib/nativeReportSegment'), 'utf8');

function model(id, name) {
    return {getIdSegment: () => id, getName: () => name, getDefinition: () => 'private'};
}

function setup(platform = 'android') {
    const requests = [], windows = [], calls = [];
    function view(props) {
        return Object.assign(new EventEmitter(), props, {
            children: [], add(child) { this.children.push(child); },
            applyProperties(values) { Object.assign(this, values); },
            addEventListener: EventEmitter.prototype.on,
            open() { windows.push(this); this.emit('open'); },
            close() { this.closed = true; this.emit('close'); },
            setData(rows) { this.data = rows; }
        });
    }
    const UI = {FILL: 'fill', SIZE: 'size', iOS: {MODAL_PRESENTATION_FULLSCREEN: 0}};
    for (const type of ['Window','View','Label','Button','TableView','TableViewRow','SearchBar']) {
        UI['create' + type] = view;
    }
    const account = Object.assign(new EventEmitter(), {active: true, get(key) { return this[key]; }});
    const session = Object.assign(new EventEmitter(), {
        account, site: {getSiteId: () => 7}, selected: model('2', 'Team'),
        getWebsite() { return this.site; }, getAccount() { return this.account; },
        getSegment() { return this.selected; }
    });
    const alloy = {createCollection(type) {
        assert.equal(type, 'piwikSegments');
        const req = Object.assign(new EventEmitter(), {
            fetchSegments(options) {
                this.options = options;
                if (session.throwOnFetch) throw Error('offline');
            },
            abortRunningRequests() { this.aborted = true; this.emit('reset'); },
            forEach(fn) { this.items.forEach(fn); },
            done(...items) { this.items = items; this.emit('reset'); }
        });
        requests.push(req);
        return req;
    }};
    const api = {};
    vm.runInNewContext(source, {exports: api, require: key => key === 'L' ? k => '@' + k : alloy,
        Ti: {UI, Platform: {osname: platform}}});
    const open = () => api.open(session, event => calls.push(event.segment));
    function controls() {
        const win = windows.at(-1);
        const [heading, cancel, search, all, status, retry, list] = win.children[0].children;
        return {win, heading, cancel, search, all, status, retry, list};
    }
    return {open, controls, session, account, requests, calls};
}

for (const platform of ['android', 'iphone']) {
    test(platform + ' opens once, searches locally and returns the exact model', () => {
        const f = setup(platform);
        assert.equal(f.open(), true);
        assert.equal(f.open(), false);
        const {win, search, list, status} = f.controls();
        if (platform === 'iphone') assert.equal(win.modalStyle, 0);
        win.safeAreaPadding = {top: 30, bottom: 10, left: 0, right: 0};
        win.emit('postlayout');
        assert.equal(win.children[0].top, 30);
        const req = f.requests[0];
        assert.equal(req.options.account, f.account);
        assert.deepEqual({...req.options.params}, {idSite: 7, showColumns: 'idsegment,name,definition', filter_limit: -1});
        assert.equal(status.text, '@General_LoadingData');
        const choice = model(2, 'Team');
        req.done(model(1, 'Team'), choice, model(3, 'Other'));
        const stale = list.data[0];
        search.emit('change', {value: '  tEAM '});
        assert.equal(list.data.length, 2);
        assert.equal(list.data[1].title, '✓ Team');
        assert.equal(JSON.stringify(list.data).includes('private'), false);
        assert.equal(f.requests.length, 1);
        list.emit('click', {row: stale});
        assert.equal(f.calls.length, 0);
        const row = list.data[1];
        list.emit('click', {row});
        list.emit('click', {row});
        assert.equal(f.calls.length, 1);
        assert.equal(f.calls[0], choice);
        assert.ok(win.closed);
        assert.equal(f.session.listenerCount('websiteChanged'), 0);
        assert.equal(f.account.listenerCount('change:active'), 0);
    });
}

test('error, retry, stale response, empty search and clearing', () => {
    const f = setup();
    f.open();
    const {status, retry, search, list, all} = f.controls();
    f.requests[0].emit('error', null, Error('private'));
    assert.equal(status.text, '@Mobile_NetworkError');
    assert.equal(retry.visible, true);
    search.emit('change', {value: 'missing'});
    retry.emit('click');
    retry.emit('click');
    assert.equal(f.requests.length, 2);
    f.requests[0].done(model(1, 'missing'));
    assert.equal(status.text, '@General_LoadingData');
    f.requests[1].done(model(2, 'Team'));
    assert.equal(status.text, '@Mobile_NoDataShort');
    search.emit('change', {value: ''});
    assert.equal(list.data.length, 1);
    all.emit('click');
    assert.deepEqual(f.calls, [null]);
});

test('synchronous failure and empty collection allow clearing', () => {
    const f = setup();
    f.session.throwOnFetch = true;
    f.open();
    const {status, all, retry} = f.controls();
    assert.equal(retry.visible, true);
    f.session.throwOnFetch = false;
    retry.emit('click');
    f.requests[1].done();
    assert.equal(status.text, '@Mobile_NoDataShort');
    all.emit('click');
    assert.deepEqual(f.calls, [null]);
});

test('cancel, back, dismissal and context changes abort without selection', () => {
    for (const event of ['cancel','androidback','close','accountChanged','websiteChanged','segmentChanged','inactive']) {
        const f = setup();
        f.open();
        const {win, cancel, all, list} = f.controls();
        if (event === 'cancel') cancel.emit('click');
        else if (event === 'inactive') { f.account.active = false; f.account.emit('change:active'); }
        else if (event === 'androidback' || event === 'close') win.emit(event);
        else f.session.emit(event);
        assert.ok(f.requests[0].aborted);
        assert.equal(f.requests[0].listenerCount('reset'), 0);
        assert.equal(f.requests[0].listenerCount('error'), 0);
        f.requests[0].done(model(1, 'Old'));
        all.emit('click');
        assert.equal(list.data.length, 0);
        assert.equal(f.calls.length, 0);
        assert.equal(f.open(), event !== 'inactive');
    }
});

test('silent context replacement invalidates an already rendered row', () => {
    const f = setup();
    f.open();
    f.requests[0].done(model(1, 'Old'));
    const {list, win} = f.controls();
    f.session.site = {getSiteId: () => 7};
    list.emit('click', {row: list.data[0]});
    assert.ok(win.closed);
    assert.equal(f.calls.length, 0);
    f.session.account = null;
    assert.equal(f.open(), false);
});

test('classic all-visits sentinel can be cleared while offline', () => {
    const f = setup();
    f.session.selected = model('-1', 'All');
    f.open();
    const {all} = f.controls();
    assert.equal(all.title, '✓ @SegmentEditor_DefaultAllVisits');
    f.requests[0].emit('error', null, Error('offline'));
    all.emit('click');
    assert.deepEqual(f.calls, [null]);
});

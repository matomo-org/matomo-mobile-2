// GPL-3.0-or-later
const assert = require('node:assert/strict');
const test = require('node:test');
const {EventEmitter} = require('node:events');
const fs = require('node:fs');
const vm = require('node:vm');
const source = name => fs.readFileSync('app/lib/' + name + '.js', 'utf8');

function fixture(osname, period = 'day', date = 'today') {
    const ui = {SIZE: 'size', FILL: 'fill', PICKER_TYPE_DATE: 3, DATE_PICKER_STYLE_INLINE: 7};
    const controls = [], changes = [], dialogs = [];
    let root;
    for (const kind of ['Window', 'View', 'ScrollView', 'Button', 'Label', 'Picker']) {
        ui['create' + kind] = props => {
            const view = Object.assign(new EventEmitter(), props, {
                kind, children: [], add(child) { this.children.push(child); },
                addEventListener: EventEmitter.prototype.on,
                showDatePickerDialog(opts) { dialogs.push(opts); }
            });
            controls.push(view);
            return view;
        };
    }
    const layout = {
        open(win) { root = win; },
        close(win) { assert.equal(win, root); win.emit('close'); }
    };
    const account = Object.assign(new EventEmitter(), {get: () => true});
    const site = {id: 3, getSiteId() { return this.id; }};
    const session = Object.assign(new EventEmitter(), {getAccount: () => account, getWebsite: () => site});
    const modules = {layout, L: key => 'tr-' + key, 'moment/moment': require('../app/lib/moment/moment')};
    function load(name) {
        const context = vm.createContext({module: {}, exports: {}, require: key => modules[key],
            Ti: {UI: ui, Platform: {osname}}});
        vm.runInContext("String.format = (label, n) => label + '-' + n;", context);
        vm.runInContext(source(name), context);
        return context.module.exports || context.exports;
    }
    const Model = modules['report/date'] = load('report/date');
    const picker = load('nativeReportDate');
    const open = () => picker.open({period, date}, (p,d) => changes.push([p,d]), session);
    assert.ok(open());
    assert.equal(open(), false);
    const buttons = controls.filter(v => v.kind === 'Button');
    const click = text => {
        const control = buttons.find(v => v.title.replace(/^✓ /,'') === text);
        assert.ok(control, text);
        control.emit('click');
    };
    const field = i => buttons.filter(b => b.accessibilityLabel.startsWith('tr-General_Date'))[i];
    return {root, changes, session, account, site, dialogs, click, field, model: new Model(),
        pickers: controls.filter(v => v.kind === 'Picker'),
        done: () => click('tr-General_Done'), cancel: () => click('tr-General_Cancel')};
}

for (const os of ['android', 'iphone']) {
    test(os + ' preserves all localized relative shortcuts until explicit confirmation', () => {
        const ranges = fixture(os).model.getAvailableDateRanges();
        assert.equal(ranges.length, 9);
        for (const r of ranges) {
            const f = fixture(os);
            f.click(r.label);
            assert.deepEqual(f.changes, []);
            f.done();
            f.done();
            assert.deepEqual(f.changes, [[r.period, r.date]]);
            assert.deepEqual(f.session.eventNames(), []);
            assert.deepEqual(f.account.eventNames(), []);
        }
    });
    test(os + ' retains each period, historical Sunday and local day boundaries', () => {
        for (const period of ['day', 'week', 'month', 'year', 'range']) {
            const f = fixture(os, 'range', '2024-03-10,2024-04-04');
            f.click(f.model.getAvailablePeriods()[period]);
            f.done();
            assert.deepEqual(f.changes, [[period, period === 'range' ? '2024-03-10,2024-04-04' : '2024-03-10']]);
        }
        const week = fixture(os, 'week', '2024-03-10');
        week.done();
        assert.deepEqual(week.changes, [['week','2024-03-10']]);
    });
    test(os + ' ignores cancel, external close, identity and filter changes', () => {
        for (const invalidate of [f => f.cancel(), f => f.root.emit('close'),
            f => f.session.emit('reportDateChanged'), f => f.session.emit('websiteChanged'),
            f => f.session.emit('accountChanged'), f => f.account.emit('change:active'),
            f => { f.site.id++; }]) {
            const f = fixture(os);
            invalidate(f);
            f.done();
            assert.deepEqual(f.changes, []);
            assert.deepEqual(f.session.eventNames(), []);
        }
    });
}

test('Android dialog cancellation, bounds, late callbacks and reversed endpoints', () => {
    const f = fixture('android', 'range', '2024-01-04,2024-02-10');
    const dialog = index => {
        f.field(index).emit('click');
        return f.dialogs.at(-1);
    };
    const first = dialog(0);
    assert.equal(first.minDate.getFullYear(), 2008);
    first.callback({cancel: true, value: new Date(2023,0,1)});
    const second = dialog(0);
    assert.equal(second.value.getDate(), 4);
    second.callback({value: new Date(2007,11,31)});
    assert.equal(dialog(0).value.getFullYear(), 2024);
    f.dialogs.at(-1).callback({value: new Date(2024,2,1)});
    const last = dialog(1);
    first.callback({value: new Date(2021,0,1)});
    last.callback({value: new Date(2024,1,29)});
    f.done();
    assert.deepEqual(f.changes, [['range','2024-02-29,2024-03-01']]);
    const stale = fixture('android');
    stale.field(0).emit('click');
    stale.session.emit('websiteChanged');
    stale.dialogs[0].callback({value: new Date(2023,0,1)});
    stale.done();
    assert.deepEqual(stale.changes, []);
});

test('iOS embeds inline calendars in a window and editing a preset creates a fixed range', () => {
    const f = fixture('iphone', 'range', 'last7');
    assert.equal(f.root.kind, 'Window');
    assert.equal(f.pickers.length, 2);
    f.pickers.forEach(p => assert.equal(p.datePickerStyle, 7));
    f.pickers[0].emit('change', {value: new Date(2024, 2, 10, 23, 59)});
    f.pickers[1].emit('change', {value: new Date(2024, 2, 9)});
    f.done();
    assert.deepEqual(f.changes, [['range','2024-03-09,2024-03-10']]);
    assert.equal(f.dialogs.length, 0);
});

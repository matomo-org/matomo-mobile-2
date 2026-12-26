// GPL-3.0-or-later
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(__dirname + '/../app/' + file, 'utf8');
const xml = read('views/settings.xml');
const ios = xml.includes('toggleValidateSsl');

function setup() {
    const ui = {};
    const UI = {iOS: {}, SIZE: 'size', FILL: 'fill'};
    for (const kind of ['Window','Button','View','Label','TableView','TableViewRow','AlertDialog']) {
        UI['create' + kind] = props => ui[kind] = {
            ...props, add() {}, scrollToIndex(i) { this.selected = i; },
            addEventListener(name, fn) { this[name + 'Handler'] = fn; },
            open() { this.openHandler(); }, close() {}, show() {}, hide() {}
        };
    }
    const state = {
        saves: 0, save() { this.saves++; }, on() {}, off() {},
        languageCode: () => 'pt', setLanguageCode(code) { this.language = code; },
        httpTimeout: () => 30000, setHttpTimeout(ms) { this.ms = ms; },
        getReportPeriod: () => 'week', getReportDate: () => 'today',
        setReportDateAndPeriod(period, date) { this.range = [period, date]; },
        shouldValidateSsl: () => true, isTrackingEnabled: () => false, areGraphsEnabled: () => true
    };
    const Alloy = {createCollection: () => ({settings: () => state})};
    const modules = {
        alloy: Alloy, L: key => key, layout: {open() {}},
        'Piwik/Tracker': {trackEvent() {}, setCustomVariable() {}},
        'Piwik/Locale': {getAvailableLanguages: () => ({pt:'Português', en:'English'})},
        'report/date': class {
            getAvailableDateRanges() {
                return [{label:'Today', period:'day', date:'today'}, {label:'Week', period:'week', date:'today'}];
            }
        }
    };
    function section(count) {
        const rows = Array.from({length:count}, () => ({properties:{}}));
        return {getItemAt: i => rows[i], updateItemAt(i, row) { rows[i] = row; }};
    }
    const $ = {index:{}, headerBar:{setTitle() {}}, basic:section(4), advanced:section(1), settingsTable:{}};
    function load(file) {
        const exports = {};
        vm.runInNewContext(read(file + '.js'), {exports, Alloy, $, Ti:{UI}, require: id => modules[id]});
        return exports;
    }
    for (const name of ['choice','changeLanguage','changeReportDate','changeHttpTimeout']) {
        modules['settings/' + name] = load('lib/settings/' + name);
    }
    return {ui, state, modules, $, load};
}

for (const [name, key, expected] of [
    ['Language','language','en'], ['ReportDate','range',['day','today']], ['HttpTimeout','ms',15000]
]) {
    test(name + ' preselects, cancels, ignores unchanged values and saves once', () => {
        const {ui, state, modules} = setup();
        const picker = modules['settings/change' + name];
        picker.open();
        assert.equal(ui.TableView.selected, 1);
        assert.equal(ui.TableView.data[1].accessibilityValue, 'General_Yes');
        if (ios) ui.Button.clickHandler({});
        else ui.AlertDialog.clickHandler({index:0});
        ui.TableView.clickHandler({index:0});
        picker.open();
        ui.TableView.clickHandler({index:1});
        assert.equal(state.saves, 0);
        picker.open();
        ui.TableView.clickHandler({index:0});
        ui.TableView.clickHandler({index:0});
        assert.equal(state.saves, 1);
        assert.deepEqual(state[key], expected);
    });
}

test('all five rows expose their localized labels and current values', () => {
    const {load, $} = setup();
    load('controllers/settings').open();
    const expected = ['Português','Week',ios ? 'General_Yes' : 'General_No','General_Yes','30s'];
    expected.forEach((value, i) => {
        const row = i === 4 ? $.advanced.getItemAt(0) : $.basic.getItemAt(i);
        assert.ok(row.title.text);
        assert.equal(row.properties.accessibilityLabel, row.title.text);
        assert.equal(row.subtitle.text, value);
        assert.equal(row.properties.accessibilityValue, value);
    });
});

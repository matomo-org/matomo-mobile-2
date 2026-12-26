const test = require('node:test');
const assert = require('node:assert/strict');
const values = new Map();
const read = (key, fallback) => values.has(key) ? values.get(key) : fallback;
const write = (key, value) => values.set(key, value);
global.Ti = {App: {Properties: {getInt: read, getString: read, setInt: write, setString: write}}};
const path = require.resolve('../app/lib/mobilePreferences');
function reload() {
    delete require.cache[path];
    return require(path);
}
test('opening a dashboard does not change defaults for classic reports', () => {
    values.clear();
    const prefs = reload();
    assert.equal(prefs.getStart(), 'home');
    assert.equal(prefs.getSeconds(), 60);
    assert.equal(prefs.getSeconds(45), 45);
    assert.equal(values.size, 0);
});
test('refresh and launch choices survive a restart without affecting each other', () => {
    values.clear();
    for (const page of ['visits', 'reports', 'live', 'home']) {
        assert.ok(reload().setStart(page));
        for (const delay of [5, 10, 15, 30, 45, 60, 90, 120]) {
            assert.ok(reload().setSeconds(delay));
            const prefs = reload();
            assert.equal(prefs.getSeconds(), delay);
            assert.equal(prefs.getSeconds(45), delay);
            assert.equal(prefs.getStart(), page);
        }
    }
    assert.equal(values.size, 2);
});
test('invalid bridge inputs cannot force tight loops or unexpected routes', () => {
    values.clear();
    const prefs = reload();
    prefs.setStart('live');
    prefs.setSeconds(30);
    for (const bad of [null, undefined, false, 0, -1, 4, 121, Infinity, NaN, '5', 'settings', {}, []]) {
        assert.equal(prefs.setSeconds(bad), false);
        assert.equal(prefs.setStart(bad), false);
    }
    assert.equal(prefs.getSeconds(), 30);
    assert.equal(prefs.getStart(), 'live');
    for (const key of values.keys()) values.set(key, 'unknown');
    assert.equal(prefs.getSeconds(), 60);
    assert.equal(prefs.getStart(), 'home');
});

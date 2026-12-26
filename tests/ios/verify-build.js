// Run from the repository root after a clean simulator build.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const project = 'build/iphone';
const host = path.join(project, 'build/Products/Debug-iphonesimulator/Matomo Mobile 2.app');
const extension = path.join(host, 'PlugIns/MatomoWidgets.appex');
const read = name => fs.readFileSync(name, 'utf8');
const plist = (dir, key) => execFileSync('plutil',
    ['-extract', key, 'raw', path.join(dir, 'Info.plist')], {encoding: 'utf8'}).trim();

const swift = read(path.join(project, 'Classes/TiUtils+Addons.swift'));
const bridge = read(path.join(project, 'Classes/AppModule.m'));
assert.ok(swift.includes(read('native/ios/Dashboard.swift').trim()), 'Missing native dashboard source');
assert.ok(bridge.includes(read('native/ios/DashboardBridge.inc').trim()), 'Missing Titanium event bridge');
assert.equal(swift.split('@objc(MatomoDashboard)').length, 2, 'Expected exactly one dashboard');
assert.equal(bridge.split('[self matomoDashboard:args[1]]').length, 2, 'Expected exactly one event hook');
assert.ok(read(path.join(host, 'alloy/controllers/index.js')).includes('iosDashboard'));
assert.ok(read(path.join(host, 'iosDashboard.js')).includes('mobileReports'));
assert.ok(read(path.join(host, 'iosDashboard.js')).includes('fetchLive'));
assert.ok(read(path.join(host, 'iosDashboard.js')).includes('mobilePreferences'));
for (const file of ['mobilePreferences.js', 'alloy/controllers/visitor_log.js', 'mobileReports.js', 'iosWidgets.js', 'Matomo Mobile 2']) {
    assert.ok(fs.statSync(path.join(host, file)).size > 0);
}
assert.ok(fs.statSync(path.join(extension, 'MatomoWidgets')).size > 0);
assert.ok(fs.statSync(path.join(extension, 'Metadata.appintents')).isDirectory());
assert.equal(plist(extension, 'NSExtension.NSExtensionPointIdentifier'), 'com.apple.widgetkit-extension');
assert.equal(plist(extension, 'CFBundleIdentifier'), plist(host, 'CFBundleIdentifier') + '.MatomoWidgets');
for (const key of ['CFBundleVersion', 'CFBundleShortVersionString']) {
    assert.equal(plist(extension, key), plist(host, key), key);
}
console.log('Dashboard, event bridge, JS modules, embedded widgets and bundle metadata OK');
const controller = name => read(path.join(host, 'alloy/controllers', name + '.js'));
for (const name of ['report_chooser', 'report_configurator']) {
    assert.ok(controller(name).includes('General_Close'), name + ' missing translated close button');
}
for (const key of ['Mobile_ChooseReport', 'General_Settings']) {
    assert.match(controller('visitor_log'), new RegExp('accessibilityLabel[^,}]*' + key));
}
console.log('Packaged visitor log labels and translated sidebar dismissal buttons OK');

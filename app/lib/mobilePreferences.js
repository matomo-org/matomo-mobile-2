// GPL-3.0-or-later. These display preferences belong to the device, never a site or a token.
var secondsKey = 'mobile.liveIntervalSeconds';
var screenKey = 'mobile.startScreen';
var intervals = [5, 10, 15, 30, 45, 60, 90, 120];
var screens = ['home', 'live', 'reports', 'visits'];

exports.getSeconds = function (fallback) {
    var value = Ti.App.Properties.getInt(secondsKey, 0);
    if (intervals.indexOf(value) !== -1) return value;
    // The classic report historically refreshed every 45 seconds.
    return fallback === 45 ? 45 : 60;
};

exports.setSeconds = function (value) {
    if (intervals.indexOf(value) === -1) return false;
    Ti.App.Properties.setInt(secondsKey, value);
    return true;
};

exports.getStart = function () {
    var value = Ti.App.Properties.getString(screenKey, 'home');
    return screens.indexOf(value) === -1 ? 'home' : value;
};

exports.setStart = function (value) {
    if (screens.indexOf(value) === -1) return false;
    Ti.App.Properties.setString(screenKey, value);
    return true;
};

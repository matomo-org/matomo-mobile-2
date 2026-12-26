/**
 * Matomo - Open source web analytics
 *
 * @link https://matomo.org
 * @license http://www.gnu.org/licenses/gpl-3.0.html Gpl v3 or later
 */

function L(key)
{
    return require('L')(key);
}

var callbacks = {changeLanguage: changeLanguage,
                 toggleValidateSsl: toggleValidateSsl,
                 toggleGraphsEnabled: toggleGraphsEnabled,
                 changeHttpTimeout: changeHttpTimeout,
                 changeReportDate: changeReportDate};

var margin     = Alloy.isTablet ? 30 : 15;
var footerView = Ti.UI.createView({left: margin, right: margin, height: Ti.UI.SIZE});
var hint = Ti.UI.createLabel({color: '#52637A', font: {fontSize: 14}, top: 12, bottom: 16, height: Ti.UI.SIZE});
footerView.add(hint);
$.settingsTable.footerView = footerView;
footerView = null;

function onOpen()
{
    require('Piwik/Tracker').trackWindow('Settings', 'settings');
}

function onClose()
{
    var settings = Alloy.createCollection('AppSettings').settings();
    settings.off('change', updateAllDisplayedSettingsValues);
    settings.off('change:language', updateWindowTitle);

    $.destroy();
    $.off();
}

function onItemClick(event)
{
    if (!event || !$.settingsTable || !$.settingsTable.sections || !$.settingsTable.sections[event.sectionIndex]) {
        return;
    }

    var section = $.settingsTable.sections[event.sectionIndex];
    var item    = section.getItemAt(event.itemIndex);

    if (!item || !item.properties) {
        console.log('cannot handle item click, no item properties');
        return;
    }

    var callback = item.properties.callback;
    if (callbacks && callback && callbacks[callback]) {
        callbacks[callback]();
    }
}

function supportsListView()
{
    return true;
}

function changeLanguage()
{
    require('settings/changeLanguage').open();

    require('Piwik/Tracker').trackEvent({name: 'Change Language', category: 'Settings'});
}

function changeReportDate()
{
    require('settings/changeReportDate').open();

    require('Piwik/Tracker').trackEvent({name: 'Change ReportDate', category: 'Settings'});
}

function toggleValidateSsl()
{
    require('settings/validateSsl').toggle();
}

function toggleGraphsEnabled()
{
    require('settings/graphsEnabled').toggle();
}

function changeHttpTimeout()
{
    require('settings/changeHttpTimeout').open();

    require('Piwik/Tracker').trackEvent({name: 'Change HTTP Timeout', category: 'Settings'});
}

function toggleReportChooserVisibility(event)
{
    require('report/chooser').toggleVisibility();

    require('Piwik/Tracker').trackEvent({name: 'Toggle Report Chooser', category: 'Settings'});
}

function close()
{
    callbacks = null;

    require('layout').close($.index);
}

function updateDisplayedLanguageValue()
{
    var languageName = require('settings/changeLanguage').getCurrentLanguageName();
    setSubtitle($.basic, 0, languageName);
}

function updateDisplayedHttpTimeoutValue()
{
    var httpTimeout = require('settings/changeHttpTimeout').getCurrentHttpTimeoutName();

    if (supportsListView()) {
        setSubtitle($.advanced, 0, httpTimeout);
    } else {
        $.timeout.title = String.format('%s (%s)', L('Mobile_HttpTimeout'), '' + httpTimeout);
    }
}

function updateDisplayedReportDateValue()
{
    var reportDate = require('settings/changeReportDate').getCurrentReportDate();

    if (supportsListView()) {
        setSubtitle($.basic, 1, reportDate ? reportDate : '');
    } else if (reportDate) {
        $.reportDate.title = String.format('%s (%s)', L('Mobile_DefaultReportDate'), '' + reportDate);
    } else {
        $.reportDate.title = L('Mobile_DefaultReportDate')
    }
}

function updateDisplayedValidateSslValue()
{
    var settings = Alloy.createCollection('AppSettings').settings();

    setHasCheck($.validateSsl, 2, settings.shouldValidateSsl());
}

function updateDisplayedGraphsValue()
{
    var settings = Alloy.createCollection('AppSettings').settings();

    setHasCheck($.graphs, 3, settings.areGraphsEnabled());
}

function setTitle(section, itemIndex, title)
{
    if (!supportsListView() || !section) {
        return;
    }

    var item = section.getItemAt(itemIndex);

    if (!item) {
        console.log('set title not possible, no item');
        return;
    }

    item.title = {text: title};

    section.updateItemAt(itemIndex, item);
}

function setSubtitle(section, itemIndex, subtitle)
{
    if (!supportsListView() || !section) {
        return;
    }

    var item = section.getItemAt(itemIndex);

    if (!item) {
        console.log('set subtitle not possible, no item');
        return;
    }

    item.subtitle = {text: subtitle};
    item.indicator = {text: '›'};
    item.properties.accessibilityLabel = item.title.text;
    item.properties.accessibilityValue = subtitle;
    section.updateItemAt(itemIndex, item);
}

function setHasCheck(uiRowIfTableView, indexOfItemIfListView, enabled)
{
    var item = $.basic.getItemAt(indexOfItemIfListView);
    if (!item) {
        return;
    }
    var value = L(enabled ? 'General_Yes' : 'General_No');
    item.subtitle = {text: value, color: enabled ? '#007D82' : '#52637A'};
    item.indicator = {text: enabled ? '✓' : '○', color: enabled ? '#007D82' : '#52637A'};
    item.properties.accessibilityLabel = item.title.text;
    item.properties.accessibilityValue = value;
    $.basic.updateItemAt(indexOfItemIfListView, item);
}

function updateWindowTitle()
{
    var title = L('General_Settings');

    $.index.title = title || '';
}

function updateAllDisplayedSettingsValues()
{
    updateWindowTitle();

    $.advanced.headerTitle = L('Mobile_Advanced');
    hint.text = L('Mobile_LoginToPiwikToChangeSettings');
    if (supportsListView()) {
        setTitle($.basic, 0, L('General_Language'));
        setTitle($.basic, 1, L('Mobile_DefaultReportDate'));
        setTitle($.basic, 2, L('Mobile_ValidateSslCertificate'));
        setTitle($.basic, 3, L('Mobile_EnableGraphsLabel'));
        setTitle($.advanced, 0, L('Mobile_HttpTimeout'));

        updateDisplayedLanguageValue();
    }

    updateDisplayedHttpTimeoutValue();
    updateDisplayedValidateSslValue();
    updateDisplayedGraphsValue();
    updateDisplayedReportDateValue();
}

exports.close = close;

exports.open = function()
{
    var settings = Alloy.createCollection('AppSettings').settings();
    settings.on('change', updateAllDisplayedSettingsValues);
    settings.on('change:language', updateWindowTitle);

    updateAllDisplayedSettingsValues();
    updateWindowTitle();

    require('layout').open($.index);
};

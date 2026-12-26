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

var refreshIntervalInMs = require('mobilePreferences').getSeconds(45) * 1000;
var refreshTimer = null;
var paused = false;
var covered = false;
var closed = false;
var loading = false;
$.emptyData = new (require('ui/emptydata'));

$.countdown.init(parseInt(refreshIntervalInMs / 1000, 10));

var piwikLiveVisitors = Alloy.createCollection('piwikLiveVisitors');

if ($.pullToRefresh) {
    $.pullToRefresh.init($.liveTable);
}

function registerEvents()
{
    var session = require('session');
    session.on('websiteChanged', onWebsiteChanged);
    session.on('segmentChanged', onSegmentChanged);

    // Android report views share one activity. Track navigation separately.
    $.index.addEventListener('blur', onBlur);
    Ti.App.addEventListener('pause', onPause);
    Ti.App.addEventListener('resume', onResume);
}

function unregisterEvents()
{
    var session = require('session');
    session.off('websiteChanged', onWebsiteChanged);
    session.off('segmentChanged', onSegmentChanged);

    Ti.App.removeEventListener('pause', onPause);
    Ti.App.removeEventListener('resume', onResume);
    $.index.removeEventListener('blur', onBlur);
    $.index.removeEventListener('focus', restartTimerIfSomeVisitorsAreAlreadyDisplayed);
    $.index.removeEventListener('open', onOpen);
    $.liveTable.removeEventListener('click', openVisitor);

    $.headerBar.off();
}

function trackWindowRequest()
{
    require('Piwik/Tracker').trackWindow('Visitors in Real-time', 'visitors-in-real-time');
}

function onOpen()
{
    trackWindowRequest();
}

function onClose()
{
    closed = true;
    $.emptyData && $.emptyData.cleanupIfNeeded();

    unregisterEvents();
    stopRefreshTimer();

    // this frees a lot of memory
    $.liveTable.setData([]);

    $.destroy();
    $.off();
}

function onWebsiteChanged()
{
    require('Piwik/Tracker').trackEvent({name: 'Website Changed', action: 'result', category: 'Visitors in real time'});

    doRefresh();
}

function onSegmentChanged()
{
    require('Piwik/Tracker').trackEvent({name: 'Segment Changed', action: 'result', category: 'Visitors in real time'});

    doRefresh();
}

function stopRefreshTimer() {

    if (refreshTimer !== null) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
    }
    
    $.countdown.stop();
}

function startRefreshTimer (timeoutInMs) {
    if (closed || paused || covered || loading) {
        return;
    }
    stopRefreshTimer();

    $.countdown.init(parseInt(timeoutInMs / 1000, 10));
    $.countdown.start();

    refreshTimer = setTimeout(function () {
        refreshTimer = null;
        if (!closed && !paused && !covered && !loading) {
            doRefresh();
        }
    }, timeoutInMs);
}

function openVisitor(event)
{
    if (!event || !event.row || !event.row.visitor) {
        return;
    }

    stopRefreshTimer();
    var params  = {visitor: event.row.visitor};
    var visitor = Alloy.createController('visitor', params);
    visitor.open();
}

function render(account, counter30Min, counter24Hours, visitorDetails)
{
    loading = false;
    if (closed) {
        return;
    }
    if (!visitorDetails || !visitorDetails.length) {
        showReportHasNoVisitors(L('Mobile_NoVisitorsShort'), L('Mobile_NoVisitorFound'));
        return;
    }

    showReportContent();

    var rows = [];

    counter30Min.title = String.format(L('Live_LastMinutes'), '30');
    var last30minutes = Alloy.createController('live_counter', counter30Min);
    rows.push(last30minutes.getView());
    last30minutes = null;

    counter24Hours.title = String.format(L('Live_LastHours'), '24');
    var last24hours = Alloy.createController('live_counter', counter24Hours);
    rows.push(last24hours.getView());
    last24hours = null;

    _.forEach(visitorDetails, function (visitorDetail) {
        var params = {account: account, visitor: visitorDetail};
        var visitorOverview = Alloy.createController('visitor_overview', params);
        var visitorRow      = visitorOverview.getView();
        visitorRow.visitor  = visitorDetail;
        rows.push(visitorRow);
        visitorRow = null;
        visitorOverview = null;
    });

    $.liveTable.setData(rows);
    rows = null;
    account = null;
    visitorDetails = null;
    counter30Min   = null;
    counter24Hours = null;

    startRefreshTimer(refreshIntervalInMs);
}

function showReportContent()
{
    if ($.pullToRefresh) {
        $.pullToRefresh.refreshDone();
    } 

    $.content.show();
    $.loadingindicator.hide();
    $.emptyData && $.emptyData.cleanupIfNeeded();
}

function showReportHasNoVisitors(title, message)
{
    $.emptyData.show($.index, doRefresh, title, message);

    $.content.hide();
    $.loadingindicator.hide();
}

function showLoadingMessage()
{
    if ($.pullToRefresh) {
        $.pullToRefresh.refresh();
    } 

    $.loadingindicator.show();
    $.content.hide();
    $.emptyData && $.emptyData.cleanupIfNeeded();
    stopRefreshTimer();
}

function onFetchError(undefined, error)
{
    loading = false;
    if (!closed && error) {
        showReportHasNoVisitors(error.getError(), error.getMessage());
    }
}

function doRefresh()
{
    if (closed) {
        return;
    }
    var accountModel = require('session').getAccount();
    var siteModel    = require('session').getWebsite();
    var segmentModel = require('session').getSegment();

    if (!accountModel || !siteModel) {
        console.log('account or site not found, cannot refresh live visitors');
        return;
    }

    loading = true;
    showLoadingMessage();
    piwikLiveVisitors.fetchVisitors(accountModel, segmentModel, siteModel.id, render, onFetchError);
}

function restartTimerIfSomeVisitorsAreAlreadyDisplayed() {
    if (!covered) {
        return;
    }
    covered = false;
    if ($.liveTable && $.liveTable.data && $.liveTable.data.length) {
        // start auto refresh again if user returns to this window from a previous displayed window
        
        startRefreshTimer(20000);
    }
}

function onBlur() {
    covered = true;
    stopRefreshTimer();
}

function onResume () {
    if (paused) {
        paused = false;
        startRefreshTimer(3000);
    }
}

function onPause () {
    paused = true;
    stopRefreshTimer();
}

function toggleReportConfiguratorVisibility ()
{
    require('report/configurator').toggleVisibility();

    require('Piwik/Tracker').trackEvent({name: 'Toggle Report Configurator', category: 'Visitors in real time'});
}

function toggleReportChooserVisibility()
{
    require('report/chooser').toggleVisibility();

    require('Piwik/Tracker').trackEvent({name: 'Toggle Report Chooser', category: 'Visitors in real time'});
}

exports.open = function () 
{
    registerEvents();
    require('layout').open($.index);
    doRefresh();
};

function close()
{
    require('layout').close($.index);
}

exports.close   = close;
exports.refresh = doRefresh;

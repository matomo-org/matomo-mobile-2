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

var args = arguments[0] || {};
$.piwikProcessedReport = args.processedReport;

$.metric.text = String.format('%s (%s)', '' + $model.getReportName(), '' + $model.getMetricName());

$.footer.accessibilityLabel = L('General_More') + ', ' + $model.getReportName();

function openReport()
{
    var report = Alloy.createController('report_without_dimension', {report: $model});
    report.open();
}

function renderGraph()
{
    var accountModel = require('session').getAccount();
    if ($.piwikProcessedReport.first()) {
        $.graphCtrl.update($.piwikProcessedReport, accountModel, {
            colors: 'F47A36,F47A36,F47A36,F47A36,007D82,10182F,52637A,FFBC85,FFFFFF'
        });
        $.metric_value.text = $.piwikProcessedReport.first().getValue();
    } else {
        $.graphCtrl.hide();
    }
}

function close()
{
    $.piwikProcessedReport.off();
    $.destroy();
    $.off();
}

exports.open = function () {
    // do not render this directly, because the image view width and so on will be wrong
    renderGraph();
    close();
};

exports.close = function () {

};
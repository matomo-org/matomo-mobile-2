// GPL-3.0-or-later. Project only display fields. Never pass raw visit models or links to native code.
function text(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    return String(value).replace(/[\u0000-\u001f]/g, ' ')
        .replace(/(https?:\/\/)[^/\s@]+@/gi, '$1')
        .replace(/([^\s?#]+)[?#][^\s]*/g, '$1')
        .replace(/(?:token_auth|tokenAuth|password)\s*[:=]\s*[^\s&]+/gi, '[redacted]')
        .trim().slice(0, 260);
}

function join(values) {
    return values.map(text).filter(function (v, i, all) { return v && all.indexOf(v) === i; }).join(' · ');
}

function location(v) {
    return join([v.city, v.region, v.country]) || text(v.deviceType) || '—';
}

function stamp(v) {
    return join([v.serverDatePrettyFirstAction || v.serverDatePretty,
        v.serverTimePrettyFirstAction || v.serverTimePretty]);
}

function tr(key) { return require('L')(key); }

exports.row = function (visitor, id) {
    var v = visitor.attributes || visitor;
    return {id:String(id), title:location(v), time:stamp(v),
        subtitle:join([v.deviceType || v.screenType, v.browserName, v.referrerName || v.referrerTypeName,
            v.visitDurationPretty, text(v.actions) && tr('General_Action') + ' × ' + text(v.actions)])};
};

exports.counters = function (short, day) {
    return [short, day].map(function (counts, i) {
        counts = counts || {};
        return {title:String.format(tr(i ? 'Live_LastHours' : 'Live_LastMinutes'), i ? '24' : '30'),
            value:(text(counts.visits) || '—') + ' ' + tr('General_ColumnNbVisits') + ' · ' +
                tr('General_Action') + ' × ' + (text(counts.actions) || '—')};
    });
};

function timeline(a, currency) {
    var kinds = {event:'Events_Event', goal:'General_Goal', download:'General_Download',
        outlink:'General_Outlink', search:'Actions_SubmenuSitesearch',
        ecommerceOrder:'Goals_EcommerceOrder', ecommerceAbandonedCart:'Goals_AbandonedCart'};
    var key = Object.prototype.hasOwnProperty.call(kinds, a.type) ? kinds[a.type] : 'General_Action';
    var title = join([tr(key), a.pageTitle || a.title || a.eventCategory || a.goalName || a.siteSearchKeyword]);
    var value = join([a.serverTimePretty, a.subtitle, a.eventCategory, a.eventAction, a.eventName,
        a.eventValue, a.siteSearchKeyword, a.goalName, a.url, a.timeSpentPretty, a.orderId]);
    function amount(label, number) {
        if (text(number)) value += (value ? ' · ' : '') + tr(label) + ' ' + text(number) + ' ' + text(currency);
    }
    amount('General_ColumnRevenue', a.revenue);
    amount('General_Subtotal', a.revenueSubTotal);
    return {title:title, value:value.trim()};
}

exports.privateFields = function (visitor) {
    var v = visitor.attributes || visitor, fields = [];
    function add(name, value) {
        if (text(name) && text(value)) fields.push({title:text(name), value:text(value)});
    }
    add(tr('General_VisitorIP'), v.visitIp);
    add('User ID', v.userId);
    Object.keys(v.customVariables || {}).forEach(function (index) {
        var item = v.customVariables[index];
        if (!item || typeof item !== 'object') return;
        var name = item['customVariableName' + index];
        if (!/(password|token|secret|authorization|cookie)/i.test(name)) {
            add(name, item['customVariableValue' + index]);
        }
    });
    return fields;
};

exports.detail = function (visitor, register) {
    var v = visitor.attributes || visitor, fields = [], actions = [];
    function add(key, value) {
        if (text(value)) fields.push({title:tr(key), value:text(value)});
    }
    add('Live_VisitorLog',stamp(v));
    add('General_VisitType',join([v.visitorType,v.visitDurationPretty]));
    add('General_ColumnNbVisits',v.visitCount);
    add('General_Action',v.actions);
    add('General_Goal',v.goalConversions);
    add('Goals_Ecommerce',v.visitEcommerceStatus);
    add('General_FromReferrer',join([v.referrerTypeName,v.referrerName,v.referrerKeyword,
        v.referrerKeywordPosition,v.referrerUrl]));
    if (register && text(v.referrerUrl)) register(fields[fields.length - 1], v.referrerUrl);
    add('General_VisitorSettings',join([v.deviceType,v.screenType,v.operatingSystem]));
    add('DevicesDetection_ColumnBrowser',v.browserName);
    add('Resolution_ColumnResolution',v.resolution);
    if (Array.isArray(v.pluginsIcons)) add('General_Plugins',join(v.pluginsIcons.map(function (p) {
        return p && (p.pluginName || p.name);
    })));

    (Array.isArray(v.actionDetails) ? v.actionDetails : []).forEach(function (a) {
        if (!a || typeof a !== 'object') return;
        var action = timeline(a,v.siteCurrency);
        if (register && a.url) register(action, a.url);
        actions.push(action);
        if (Array.isArray(a.itemDetails)) a.itemDetails.forEach(function (item) {
            if (!item) return;
            actions.push({title:join([item.itemName,item.itemSKU]) || tr('Goals_Ecommerce'),
                value:join([item.itemCategory,item.quantity,item.price,v.siteCurrency])});
        });
    });
    return {title:location(v), fields:fields, actions:actions};
};

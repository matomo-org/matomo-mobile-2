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
var accounts = args.accounts || false;

if (OS_ANDROID) {
    var nightMode = Ti.UI.USER_INTERFACE_STYLE_DARK !== undefined && Ti.UI.userInterfaceStyle === Ti.UI.USER_INTERFACE_STYLE_DARK;
    var fieldColor = nightMode ? "#202B40" : "#F1F6FA";
    $.textFieldContainer.backgroundColor = fieldColor;
    $.textFieldContainer.borderColor = nightMode ? "#486172" : "#C3D9DD";
    [$.url, $.username, $.password, $.appSpecificToken].forEach(function (input) {
        input.backgroundColor = fieldColor;
        input.color = nightMode ? "#F4F6FF" : "#0E1328";
        input.hintTextColor = nightMode ? "#BCC8DB" : "#506077";
    });
    $.loginbutton.backgroundColor = nightMode ? "#67E9E5" : "#006B70";
    $.loginbutton.color = nightMode ? "#0E1328" : "#FFFFFF";
    $.appSpecificLoginNotice.color = $.usernameLoginNotice.color = nightMode ? "#67E9E5" : "#006B70";
    $.anonymousLoginNotice.color = nightMode ? "#BCC8DB" : "#506077";
}

function onUrlReturn () 
{
    onUrlBlur();

    $.username.focus();
}

function onUrlBlur () 
{
    var url = require('url');

    if ($.url.value && !url.startsWithHttp($.url.value)) {
        $.url.value = trim(url.addHttpProtocol($.url.value));
    }
}

function showAppSpecificLogin() {
    $.username.hide();
    $.password.hide();
    $.usernameLine.hide();
    $.appSpecificLoginNotice.hide();
    $.usernameLoginNotice.show();
    $.appSpecificToken.show();
}

function showUsernameSpecificLogin() {
    $.usernameLoginNotice.hide();
    $.appSpecificToken.hide();
    $.appSpecificLoginNotice.show();
    $.usernameLine.show();
    $.username.show();
    $.password.show();
}

function onUsernameReturn () 
{
    $.password.focus();
}

function askToUseHttps()
{
    // accessUrl starts with http://
    var alertDialog = Ti.UI.createAlertDialog({
        message: L('Mobile_HttpIsNotSecureWarning'),
        buttonNames: [L('General_Yes'), L('Mobile_LoginUseHttps')]
    });

    alertDialog.show();

    alertDialog.addEventListener('click', function (event) {
        if (!event || (event.cancel === event.index) || (true === event.cancel)) {
            // user pressed hardware back button or cancel button
            return;
        }

        if (1 === event.index) {
            // user pressed 'use secure https' button
            $.url.value = require('url').replaceHttpWithHttps(trim($.url.value));
            login();
        } else if (0 === event.index) {
            login();
        }
        
    });
}

function login()
{
    var username = $.username.value;
    var password = $.password.value;
    var tokenAuth = '';

    if ($.appSpecificToken.visible) {
        username = '';
        password = '';
        tokenAuth = $.appSpecificToken.value;
    }

    require('login').login(
        accounts,
        trim($.url.value),
        username,
        password,
        tokenAuth
    );
}
function trim(str)
{
    str = str + '';
    return str.replace(/^\s\s*/, '').replace(/\s\s*$/, '');
}

function doLogin()
{
    onUrlBlur();
    
    var url = require('url');

    if ($.url.value && !url.startsWithHttps(trim($.url.value))) {
        askToUseHttps();
    } else {
        login();
    }
}
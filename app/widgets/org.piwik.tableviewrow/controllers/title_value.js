/**
 * Matomo - Open source web analytics
 *
 * @link https://matomo.org
 * @license http://www.gnu.org/licenses/gpl-3.0.html Gpl v3 or later
 */

var args = arguments[0] || {};

$.title.text = args.title;
$.value.text = args.value;

// Constrain long addresses without altering their text for assistive technology.
if (args.wrapValue) {
    $.title.width = '34%';
    $.title.wordWrap = true;
    $.title.ellipsize = false;
    $.value.width = '54%';
    $.value.wordWrap = true;
    $.value.ellipsize = false;
    $.value.top = 11;
    $.value.bottom = 11;
}

if (args.hasChild) {
    $.index.hasChild = true;
}

if (args.selectable) {
    $.row.selectionStyle = Ti.UI.iOS.TableViewCellSelectionStyle.GRAY;
}

exports.changeTitle = function (title)
{
    $.title.text = title;
}

exports.changeValue = function (value)
{
    $.value.text = value;
}

// Use the project hook so the same integration runs in local and CI builds.
const path = require('node:path');
const install = require('../native/ios/install');
exports.cliVersion = '>=3.2';
exports.init = function (logger, config, cli) {
    cli.addHook('build.ios.xcodebuild', {
        pre() {
            const project = path.resolve(cli.argv['project-dir']);
            install(project, path.join(project, 'build', 'iphone'));
            logger.info('Matomo iOS dashboard integrated');
        }
    });
};

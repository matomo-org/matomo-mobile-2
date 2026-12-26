// Apply only to Titanium's generated iOS sources, never to the SDK.
const fs = require('fs');
const path = require('path');
module.exports = function install(project, generated) {
    const source = name => fs.readFileSync(path.join(project, 'native/ios', name), 'utf8');
    const classes = path.join(generated,'Classes');
    const app = path.join(classes,'AppModule.m');
    const swift = path.join(classes,'TiUtils+Addons.swift');
    for (const file of [app,swift]) {
        if (!fs.lstatSync(file).isFile() || !fs.realpathSync(file).startsWith(fs.realpathSync(generated) + path.sep))
            throw Error('Expected a generated iOS source file');
    }
    const marker = '// Matomo dashboard generated below';
    const entry = '- (void)fireEvent:(NSArray *)args\n{';
    const original = fs.readFileSync(app,'utf8');
    if (!original.includes(entry)) throw Error('Unsupported Titanium AppModule');
    if (!original.includes('matomoDashboardAction:')) {
        const hook = source('DashboardBridge.inc') + '\n' + entry + `
  if (args.count == 2 && [args[0] isEqual:@"matomoDashboard"] && [args[1] isKindOfClass:[NSDictionary class]]) {
    [self matomoDashboard:args[1]];
    return;
  }`;
        fs.writeFileSync(app, original.replace(entry, () => hook));
    }
    const header = fs.readFileSync(swift,'utf8').split(marker)[0].trimEnd();
    fs.writeFileSync(swift, header + '\n' + marker + '\n' + source('Dashboard.swift'));
};
if (require.main === module) module.exports(process.cwd(),process.argv[2]);

// AppModule already owns the Titanium application's event listeners.
- (void)matomoDashboardAction:(NSNotification *)notification
{
    [self fireEvent:@"matomoAction" withObject:notification.userInfo];
}

- (void)matomoDashboard:(NSDictionary *)params
{
    id proxy = [params objectForKey:@"anchor"];
    NSString *json = [params objectForKey:@"json"];
    if (![json isKindOfClass:[NSString class]]) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        NSNotificationCenter *center = [NSNotificationCenter defaultCenter];
        [center removeObserver:self name:@"MatomoDashboardAction" object:nil];
        if (![json isEqualToString:@"close"]) {
            [center addObserver:self selector:@selector(matomoDashboardAction:)
                           name:@"MatomoDashboardAction" object:nil];
        }
        UIView *anchor = [proxy respondsToSelector:@selector(view)] ? [proxy view] : nil;
        if (!anchor && ![json isEqualToString:@"close"]) {
            anchor = [[[TiApp app] controller] topWindowProxyView];
        }
        NSDictionary *message = anchor ? @{@"anchor":anchor, @"json":json} : @{@"json":json};
        [NSClassFromString(@"MatomoDashboard") performSelector:@selector(render:) withObject:message];
    });
}

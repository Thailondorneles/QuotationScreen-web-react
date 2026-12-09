const { createRequire } = require('node:module');
const requireReactScripts = createRequire(require.resolve('react-scripts/package.json'));
const devServerUtils = requireReactScripts('react-dev-utils/WebpackDevServerUtils');
const { prepareUrls } = devServerUtils;

devServerUtils.prepareUrls = (protocol, host, port, pathname) => {
    const urls = prepareUrls(protocol, host, port, pathname);
    // O CRA passa este campo para a lista de hosts permitidos do proxy.
    const hostPadrao = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
    return { ...urls, lanUrlForConfig: urls.lanUrlForConfig || hostPadrao };
};

requireReactScripts('./scripts/start');

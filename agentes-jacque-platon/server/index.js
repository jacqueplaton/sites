import { readConfig, storeOptions } from './config.js';
import { createEngine } from './engine.js';
import { createHttpServer } from './http.js';
import { createProviders } from './providers.js';
import { createDemoProviders } from './agents/demo.js';
import { checkWebsite } from './agents/sitecheck.js';
import { openStore } from './store.js';

try {
  const config = readConfig();
  const store = openStore(config.dbPath, storeOptions(config));
  // O processo acabou de iniciar: nada está em execução. Rotinas interrompidas
  // podem ser retomadas uma vez se a janela ainda estiver aberta.
  store.interruptRunning();
  const providers = createProviders(config);
  const engine = createEngine({
    config,
    store,
    providers,
    demoProviders: createDemoProviders(config, providers.construtor),
    siteChecker: checkWebsite,
  });
  const server = createHttpServer({ config, store, engine });
  let work;
  function tick() {
    if (work) return;
    work = engine.tick().catch(error => console.error('Falha no agendamento', error.code || error.name))
      .finally(() => { work = null; });
  }

  server.listen(config.port, config.host, () => {
    console.log('Escritório ouvindo em http://' + config.host + ':' + config.port);
    console.log('Pesquisa automática: ' + (config.discoveryEnabled ? 'ativada' : 'desativada') + ' · Envios: ' + (config.outreachEnabled ? 'ativados' : 'desativados'));
    tick();
  });
  const interval = setInterval(tick, 30_000);
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      clearInterval(interval);
      server.close(async () => {
        await work;
        store.close();
      });
    });
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

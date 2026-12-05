import { readConfig } from './config.js';
import { createEngine } from './engine.js';
import { createHttpServer } from './http.js';
import { createProviders } from './providers.js';
import { openStore } from './store.js';

try {
  const config = readConfig();
  const store = openStore(config.dbPath);
  const providers = createProviders(config);
  const engine = createEngine({ config, store, providers });
  const server = createHttpServer({ config, store });
  let work;
  function tick() {
    if (work) return;
    work = engine.tick().catch(error => console.error('Falha no agendamento', error.code || error.name))
      .finally(() => { work = null; });
  }

  server.listen(config.port, config.host, () => {
    console.log('Escritório ouvindo em http://' + config.host + ':' + config.port);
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


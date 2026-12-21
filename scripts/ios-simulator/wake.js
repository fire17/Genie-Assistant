// Appended only by the simulator's loopback server to the dedicated worker.
// No notification permissions, push service, linked account or external dial.
// The real Go client must observe an empty account in the same phone database.
self.addEventListener('message', event => {
  if (event.data !== 'probe-wake' || !event.ports[0]) return;
  event.waitUntil((async () => {
    const port = event.ports[0];
    let stage = 'preflight';
    try {
      if (!self.WebSocket || !navigator.locks || !self.Go) throw new Error();
      // The harness deliberately refuses the local upgrade. Receipt on the
      // server proves a service worker can start a socket request on this OS.
      await new Promise(resolve => {
        const socket = new WebSocket('ws://' + self.location.host + '/__wake_socket');
        socket.onclose = resolve;
        socket.onerror = resolve;
      });
      stage = 'binding';
      const binding = await genieWaAccount('a'.repeat(64));
      if (!await genieWaReceipt('allow') ||
          !await genieWaReceipt('bind', {key:'b'.repeat(64), account:binding})) throw new Error();
      const state = {};
      let outcome;
      stage = 'runtime';
      const run = Go.prototype.run;
      try {
        Go.prototype.run = async function(instance) {
          await run.call(this, instance);
          outcome = JSON.parse(self.genieWake.result).status;
        };
        const card = await coldCard(binding, false, Date.now() + 5800, state);
        if (state.wake !== 'unlinked') {
          stage = state.wake || 'runtime';
          throw new Error();
        }
        if (card || outcome !== 'unlinked' || self.genieWake || self.genieStore) throw new Error();
      } finally {
        Go.prototype.run = run;
        await genieWaReceipt('hide');
        await genieWaReceipt('forget');
      }
      stage = 'wake';
    } catch {}
    port.postMessage(stage);
    port.close();
  })());
});

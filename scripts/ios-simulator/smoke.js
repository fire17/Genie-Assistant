// Runs only on the simulator's loopback origin, before the normal app scripts.
// No linking, permission prompts, personal data or external services.
(() => {
  const status = async step => {
    const response = await fetch('/__status', {method:'POST', body:step});
    if (!response.ok) throw new Error();
  };
  const fail = () => status('failed').catch(() => {});
  const visible = selector => {
    const el = document.querySelector(selector);
    return el && el.offsetWidth > 0 && el.offsetHeight > 0 && getComputedStyle(el).visibility === 'visible' && el;
  };
  async function until(check) {
    for (let i=0; i<150; i++) {
      if (check()) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error();
  }

  // Exercise the actual module, SQLite OPFS pool and Go binary in a fresh origin.
  async function workerState() {
    const worker = new Worker('/iphone/wa/worker.js', {type:'module'});
    try {
      const reply = await new Promise((resolve, reject) => {
        worker.onerror = worker.onmessageerror = reject;
        worker.onmessage = ({data}) => data.id === 1 ? resolve(data.response) : reject();
        worker.postMessage({id:1, request:JSON.stringify({op:'state'})});
      });
      const state = JSON.parse(reply);
      if (state.error || state.phase !== 'idle' || state.linked !== false) throw new Error();
    } finally {
      worker.terminate();
    }
  }

  // Release the normal dedicated worker before waking the real push module.
  // Only the loopback server adds this one-shot message handler.
  async function wakeState() {
    await navigator.locks.request('genie-wa-v1', () => {});
    const reg = await navigator.serviceWorker.register('/iphone/wa-push-sw.js', {
      type:'module', scope:'/iphone/wa-alerts/'
    });
    try {
      await until(() => reg.active?.state === 'activated');
      const result = await new Promise((resolve, reject) => {
        const channel = new MessageChannel();
        const timer = setTimeout(() => reject(new Error()), 20000);
        channel.port1.onmessage = ({data}) => {
          clearTimeout(timer);
          channel.port1.close();
          resolve(data);
        };
        reg.active.postMessage('probe-wake', [channel.port2]);
      });
      await status(result);
    } finally {
      await reg.unregister();
    }
  }

  async function run() {
    if (!/iPhone/.test(navigator.userAgent) || !isSecureContext) throw new Error();
    const standalone = sessionStorage.getItem('smoke') === 'standalone';
    if (standalone) Object.defineProperty(navigator, 'standalone', {value:true});
    await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, {once:true}));
    if (!standalone) {
      await until(() => visible('#genie-install h1') && visible('#genie-install li:nth-child(3)'));
      await status('install');
      // Safari's Add to Home Screen is a system action. Simulate only its launch flag.
      sessionStorage.setItem('smoke','standalone');
      location.reload();
      return;
    }
    await until(() => !document.getElementById('genie-install') &&
      visible('.webWelcome .waAction') && visible('.webWelcomeSkip'));
    await status('welcome');
    visible('.webWelcomeSkip').click();
    await until(() => !visible('.webWelcome') && visible('.iphoneWelcome') &&
      visible('#inbox #searchBox') && visible('#sourceGridKey') &&
      visible('#sourceStrip [data-inbox-source=whatsapp]'));
    for (const source of ['whatsapp','main']) {
      const selector = '#sourceStrip [data-inbox-source=' + source + ']';
      visible(selector).click();
      await until(() => visible(selector)?.getAttribute('aria-pressed') === 'true');
    }
    await status('inbox');
    await workerState();
    await status('worker');
    await wakeState();
  }
  run().catch(fail);
})();

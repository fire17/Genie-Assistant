// Installation in iOS Safari is a browser action. This screen explains where
// to find it. Only a Home Screen launch signals a standalone installation.
window.genieInstall = (() => {
  const standalone = () => !!window.webkit?.messageHandlers?.genieContacts || navigator.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true;

  function shouldShow() {
    // iPads (and iPhones requesting the desktop site) can identify as Macs.
    return !standalone() && (/iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  }

  function installBrowser() {
    const ua = navigator.userAgent;
    if (/FBAN|FBAV|Instagram|WhatsApp|Telegram|TikTok|MicroMessenger|KAKAOTALK|Twitter|Snapchat|LinkedInApp|GSA\/|Line\//i.test(ua)) return '';
    // iOS 16.4 added Add to Home Screen in third-party browsers.
    // Give verified browsers their own instructions. Unknown in-app views
    // still get a safe Copy link action rather than a dead-end share menu.
    const os = ua.match(/\bOS (\d+)[._](\d+)/i);
    if (os && (+os[1] > 16 || (+os[1] === 16 && +os[2] >= 4))) {
      if (/\bCriOS\//i.test(ua)) return 'Chrome';
      if (/\bFxiOS\//i.test(ua)) return 'Firefox';
    }
    return /Version\/.*Safari\//i.test(ua) && !/CriOS|EdgiOS|FxiOS|OPiOS/i.test(ua) ? 'Safari' : '';
  }

  const paths = {
    globe: '<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4" ry="9.5"/><path d="M2.5 12h19"/>',
    share: '<path d="M8.3 8.4H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2h-2.3M12 14V2m-4 4 4-4 4 4"/>',
    add: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 6.9v10.2M6.9 12h10.2"/>',
    done: '<circle cx="12" cy="12" r="9.5"/><path d="m7.6 12.3 3 3 5.8-6.2"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5a2 2 0 0 0-2-2H6a3 3 0 0 0-3 3v7a2 2 0 0 0 2 2"/>',
    more: '<path d="m6 9 6 6 6-6"/>',
    spark: '<path fill="currentColor" stroke="none" d="M12 0C10.4 8.8 8.8 10.4 0 12c8.8 1.6 10.4 3.2 12 12 1.6-8.8 3.2-10.4 12-12C15.2 10.4 13.6 8.8 12 0Z"/>'
  };
  const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths[name]+'</svg>';

  function show() {
    if (!shouldShow() || document.getElementById('genie-install')) return;
    const gate = document.createElement('section');
    gate.id = 'genie-install';
    gate.setAttribute('aria-labelledby', 'install-title');
    for (const child of document.body.children) {
      child.inert = true;
      child.setAttribute('aria-hidden','true');
    }
    document.documentElement.setAttribute('data-genie-install','');
    document.body.append(gate);
    const browser = installBrowser();
    const otherBrowser = browser && browser !== 'Safari';
    let he = /^(he|iw)\b/i.test(navigator.language);
    try {
      const saved = localStorage.getItem('genie.iphone.locale');
      if (saved === 'en' || saved === 'he') he = saved === 'he';
    } catch {} // Language switching also works with storage disabled.
    const t = (english, hebrew) => he ? hebrew : english;
    const lang = '<bdi>Safari</bdi>';
    const current = `<bdi>${browser}</bdi>`;
    const row = (glyph, label, hint) => `<li><span class="gi-glyph">${icon(glyph)}</span><div><strong>${label}</strong><p>${hint}</p></div></li>`;

    function render() {
      const html = document.documentElement;
      html.lang = he ? 'he' : 'en';
      html.dir = he ? 'rtl' : 'ltr';
      gate.dir = html.dir;
      document.title = t('Install Genie','התקנת ג׳יני');
      gate.innerHTML = `<div class="gi-shell">
        <div class="gi-brand">
          <bdi dir="ltr">${icon('spark')}Genie</bdi>
          <button type="button" class="gi-language" lang="${t('he','en')}" dir="${t('rtl','ltr')}">${icon('globe')}${t('עברית','English')}</button>
        </div>
        <div class="gi-hero">
          <div class="gi-mark" aria-hidden="true">
            ${icon('spark')}${icon('spark')}${icon('spark')}
            <img src="./icon-192.png" width="86" height="86" alt="">
          </div>
          <h1 id="install-title">${document.title}</h1>
          <p>${browser ? t('Add Genie to your Home Screen in '+current+'.', 'הוסיפו את ג׳יני למסך הבית דרך '+current+'.') :
            t('First, copy this link and paste it into Safari.', 'קודם העתיקו את הקישור והדביקו אותו ב־'+lang+'.')}</p>
          ${browser ? '' : copyControl()}
        </div>
        <div class="gi-guide">
          <ol role="list">
            ${row('share', t('Tap Share','לחצו על ״שיתוף״'),
              otherBrowser ? t('In the '+current+' address bar.', 'בשורת הכתובת של '+current+'.') :
                t('In Safari’s toolbar or the ••• menu.', 'בסרגל של '+lang+' או בתפריט העמוד (•••).'))}
            ${row('add', t('Add to Home Screen', 'הוספה למסך הבית'),
              t('Scroll down to find it in the share menu.', 'גללו למטה בתפריט השיתוף ובחרו בה.'))}
            ${row('done', t('Tap Add', 'לחצו על ״הוסף״'),
              t('If you see <b>Open as Web App</b>, turn it on before adding.', 'אם מופיעה האפשרות <b>״פתיחה ביישום רשת״</b>, הפעילו אותה לפני ההוספה.'))}
          </ol>
          <p class="gi-launch">${t('Open Genie from your Home Screen to get started.', 'כדי להתחיל, פתחו את ג׳יני ממסך הבית.')}</p>
          <details>
            <summary>${t('Can’t find Add to Home Screen?', 'אין ״הוספה למסך הבית״?')}${icon('more')}</summary>
            <p>${t('In Safari, scroll to the bottom of the share menu. Tap <b>Edit Actions</b> and add <b>Add to Home Screen</b>.', 'גללו לתחתית תפריט השיתוף ב־'+lang+'. לחצו על <b>״עריכת פעולות״</b> והוסיפו את <b>״הוספה למסך הבית״</b>.')}</p>
            ${browser ? '<p>'+t(otherBrowser ? 'Missing in '+current+'? Copy this link and paste it into Safari.' : 'Inside another app? Copy this link and paste it into Safari.',
              otherBrowser ? 'האפשרות חסרה ב־'+current+'? העתיקו את הקישור והדביקו ב־'+lang+'.' : 'פתחתם את הקישור מתוך אפליקציה אחרת? העתיקו אותו והדביקו ב־'+lang+'.')+'</p>'+copyControl() : ''}
          </details>
        </div>
      </div>`;
      const language = gate.querySelector('.gi-language');
      language.addEventListener('click', () => {
        he = !he;
        try { localStorage.setItem('genie.iphone.locale', he ? 'he' : 'en'); } catch {}
        render();
        gate.querySelector('.gi-language').focus({preventScroll:true});
      });
      const details = gate.querySelector('details');
      details.addEventListener('toggle', () => {
        if (details.open) details.scrollIntoView({block:'nearest'});
      });
      const copy = gate.querySelector('.gi-copy');
      copy.addEventListener('click', async () => {
        // Keep query parameters and fragments out of the clipboard.
        const url = location.origin + location.pathname;
        const status = gate.querySelector('.gi-result');
        try {
          await navigator.clipboard.writeText(url);
          status.textContent = t('Link copied. Paste it into Safari.', 'הקישור הועתק. הדביקו אותו ב־Safari.');
        } catch {
          status.textContent = t('Select the link and copy it.', 'בחרו את הקישור והעתיקו אותו.');
          const field = gate.querySelector('input');
          field.hidden = false;
          field.value = url;
          field.focus();
          field.select();
        }
      });
    }

    function copyControl() {
      const title = t('Copy link', 'העתקת הקישור');
      return `<button class="gi-copy" type="button">${icon('copy')}${title}</button>
        <div class="gi-result" role="status"></div>
        <input dir="ltr" type="text" aria-label="${title}" readonly hidden>`;
    }

    render();
  }
  return {standalone, shouldShow, show};
})();

// Scoped presentation helper. Browser speech recognition is optional and never uploads or sends audio.
(() => {
  const icon = (path) => '<svg aria-hidden="true" viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>';
  const plane = icon('<path d="m21 3-7 18-4-8-7-4 18-6ZM10 13 21 3"/>');
  const mic = icon('<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>');
  const button = (text, fn) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = fn; return b;
  };
  function sendIcon(send, editing = false) {
    send.innerHTML = editing ? icon('<path d="m5 12 4 4L19 6"/>') : plane;
    send.setAttribute('aria-label', editing ? 'Save edited message' : 'Send');
    send.title = send.getAttribute('aria-label');
  }
  function dictation(form, input, send) {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) return null;
    let session = null, disposed = false, consent = false;
    const panel = document.createElement('div');
    panel.className = 'wc-dictation-panel';
    panel.hidden = true;
    const status = document.createElement('div');
    status.className = 'wc-dictation-status';
    status.setAttribute('role', 'status');
    const startButton = button('Start microphone', start);
    const stopButton = button('Stop', stop);
    const cancelButton = button('Cancel', () => cancel(true));
    panel.append(status, startButton, stopButton, cancelButton);
    form.after(panel);
    const toggle = button('', () => {
      if (session) { stop(); return; }
      panel.hidden = false;
      if (consent) start();
      else {
        status.textContent = 'Your browser may process speech online. Wheel Child does not store recordings. Review the text, then send it yourself.';
        startButton.hidden = false; stopButton.hidden = true;
      }
    });
    toggle.className = 'wc-dictation-toggle'; toggle.innerHTML = mic;
    toggle.setAttribute('aria-label', 'Dictate message'); toggle.title = 'Dictate message';
    toggle.setAttribute('aria-pressed','false'); form.insertBefore(toggle, send);
    function active(value) {
      toggle.setAttribute('aria-pressed', String(value));
      toggle.title = value ? 'Stop dictation' : 'Dictate message';
      toggle.setAttribute('aria-label', toggle.title);
      if(value) send.disabled = true;
      else if(!form.dataset.wcSending) send.disabled = false;
    }
    function message(text) { panel.hidden = false; status.textContent = text; startButton.hidden = true; stopButton.hidden = true; }
    function cancel(show = false) {
      const s = session; session = null;
      if (s) { clearTimeout(s.timer); try { s.recognition.abort(); } catch {} active(false); }
      if (show) { message('Dictation canceled. Your draft is unchanged.'); }
      else panel.hidden = true;
    }
    function stop() {
      const s = session; if (!s||s.stopping) return;
      s.stopping = true; status.textContent = 'Finishing dictation…'; stopButton.disabled = true;
      try { s.recognition.stop(); } catch { cancel(true); return; }
      s.timer = setTimeout(() => { if(session===s)cancel(true); }, 4000);
    }
    function start() {
      if (disposed||session||!form.isConnected||form.dataset.wcSending) return;
      consent = true;
      let recognition;
      try { recognition = new Recognition(); } catch { message('Dictation is unavailable. Type or use your keyboard microphone instead.'); return; }
      const s = {recognition, final: '', stopping: false, timer: null};
      session = s; active(true); panel.hidden = false; startButton.hidden = true; stopButton.hidden = false; stopButton.disabled = false;
      status.textContent = 'Requesting microphone permission…';
      recognition.continuous = false; recognition.interimResults = true; recognition.lang = navigator.language || 'en-US';
      recognition.onstart = () => { if(session===s) status.textContent = 'Listening… speak now.'; };
      recognition.onresult = event => {
        if (session!==s||disposed||!form.isConnected) return;
        let final = '', interim = '';
        for (let i=0;i<event.results.length;i++) { const r=event.results[i]; if(r.isFinal) final += r[0].transcript + ' '; else interim += r[0].transcript; }
        s.final = final.trim();
        status.textContent = 'Listening… ' + (interim||s.final);
      };
      recognition.onerror = () => {
        if(session!==s) return;
        cancel(); message('Microphone unavailable or denied. Your draft is unchanged. You can type or use keyboard dictation.');
      };
      recognition.onend = () => {
        if (session!==s||disposed||!form.isConnected) return;
        session=null; clearTimeout(s.timer); active(false);
        if(s.final) {
          const draft=input.value, space=draft&&!/\s$/.test(draft)?' ':'', max=input.maxLength;
          const updated=draft+(space+s.final).slice(0,Math.max(0,max-draft.length));
          input.value=updated; input.dispatchEvent(new Event('input',{bubbles:true}));
          message('Dictation added. Review or edit your message before sending.');
          input.focus();
        } else message('No speech detected. Your draft is unchanged.');
      };
      try { recognition.start(); } catch { cancel(); message('Could not start dictation. Use your keyboard microphone or type instead.'); }
    }
    const overlay = form.closest('#wcSocialOverlay');
    const observer = new MutationObserver(() => { if(!form.isConnected||overlay?.hidden) destroy(); });
    observer.observe(overlay || document.body,{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true});
    const onPageHide = () => cancel();
    window.addEventListener('pagehide',onPageHide);
    function destroy(){ if(disposed)return; disposed=true;cancel();observer.disconnect();window.removeEventListener('pagehide',onPageHide); }
    return {cancel:()=>cancel(),destroy};
  }
  window.WheelChildMessages={sendIcon,dictation};
})();

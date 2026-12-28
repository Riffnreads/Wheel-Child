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
  function placeBubbleMenu(menu, line, preview) {
    const viewport = window.visualViewport;
    const style = getComputedStyle(menu);
    const margin = side => parseFloat(style['margin'+side]) || 0;
    const left = (viewport?.offsetLeft ?? 0) + margin('Left');
    const top = (viewport?.offsetTop ?? 0) + margin('Top');
    const right = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth) - margin('Right');
    const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - margin('Bottom');
    const availableHeight = Math.max(0,bottom-top);
    menu.style.setProperty('--wc-bubble-width',Math.max(0,right-left)+'px');
    menu.style.setProperty('--wc-bubble-height',availableHeight+'px');
    const anchor = line.getBoundingClientRect();
    const gap = 10;
    preview.hidden = true;
    let {width,height} = menu.getBoundingClientRect();
    const above = anchor.top-top-gap;
    const below = bottom-anchor.bottom-gap;
    const visible = anchor.bottom>top && anchor.top<bottom;
    let y;
    if (visible && (below >= height || above >= height)) {
      y = below >= height && (below >= above || above < height) ? anchor.bottom+gap : anchor.top-gap-height;
    } else {
      // The centered fallback keeps a short excerpt visible if the original bubble sits behind the menu.
      preview.hidden = !preview.textContent;
      height = menu.getBoundingClientRect().height;
      y = top + (availableHeight-height)/2;
    }
    const x = Math.min(Math.max((anchor.left+anchor.right-width)/2,left),right-width);
    menu.style.left = x-margin('Left')+'px';
    menu.style.top = Math.min(Math.max(y,top),bottom-height)-margin('Top')+'px';
  }

  function bubbleActions(line, scroller, actions, emojis, onError, messageText = '') {
    const controls = document.createElement('div');
    controls.className = 'wc-message-actions';
    const invoke = async (action) => { try { await action(); } catch (error) { onError(error); } };
    const replyIcon = icon('<path d="m9 10-5 5 5 5M4 15h10a5 5 0 0 0 0-10h-2"/>');
    const reactIcon = icon('<circle cx="12" cy="12" r="9"/><path d="M8 14a4 4 0 0 0 8 0M9 9h.01M15 9h.01"/>');
    const moreIcon = icon('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>');
    function control(label, art, run, quick = false) {
      const b = button('', run);
      b.innerHTML = art;
      b.setAttribute('aria-label',label);
      b.title = label;
      if (quick) b.className = 'wc-message-quick';
      return b;
    }
    const reply = control('Reply to message',replyIcon,()=>invoke(actions.reply),true);
    const react = control('React to message',reactIcon,()=>openMenu(true,react),true);
    const more = control('Message actions',moreIcon,()=>openMenu(false,more));
    react.setAttribute('aria-haspopup','dialog');
    more.setAttribute('aria-haspopup','dialog');
    controls.append(reply,react,more);
    line.append(controls);
    line.tabIndex = 0;

    function openMenu(reactionsOnly = false, origin = null, held = false) {
      const social = scroller.closest('#wcSocialWindow');
      const overlay = social?.closest('#wcSocialOverlay');
      if (!line.isConnected || !overlay || overlay.hidden || social.querySelector('.wc-bubble-menu[open]')) return;
      const menu = document.createElement('dialog');
      menu.className = 'wc-action-pop wc-bubble-menu';
      menu.setAttribute('aria-label',reactionsOnly ? 'React to message' : 'Message actions');
      const contextual = held || matchMedia('(hover:none), (pointer:coarse), (max-width:480px)').matches;
      const placement = new AbortController();
      const activity = new MutationObserver(() => { if (!line.isConnected || overlay.hidden) close(); });
      function close() {
        activity.disconnect();
        placement.abort();
        if (!menu.open) return;
        menu.close();
        menu.remove();
        if (origin?.isConnected) origin.focus({preventScroll:true});
      }
      const item = (label, action) => button(label, () => { close(); void invoke(action); });
      const choices = document.createElement('div');
      choices.className = 'wc-reaction-picker';
      const labels = ['Heart','Crying','Laugh','Smile','Thumbs up'];
      emojis.forEach((emoji,i) => {
        const b = item(emoji,()=>actions.react(emoji));
        b.setAttribute('aria-label','React with '+labels[i]);
        choices.append(b);
      });
      const preview = document.createElement('blockquote');
      preview.className = 'wc-bubble-preview';
      preview.textContent = messageText;
      preview.hidden = true;
      if (contextual) {
        menu.classList.add('wc-bubble-contextual');
        menu.append(preview);
      }
      menu.append(choices);
      if (!reactionsOnly) {
        menu.append(item('Copy',actions.copy),item('Reply',actions.reply));
        if (actions.edit) menu.append(item('Edit',actions.edit),item('Unsend',actions.unsend));
      }
      menu.append(button('Close',close));
      menu.addEventListener('cancel',event=>{ event.preventDefault(); close(); });
      const onBackdrop = event => {
        if (event.target !== menu) return false;
        const {left,right,top,bottom} = menu.getBoundingClientRect();
        return event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom;
      };
      let backdropPress = false;
      let buttonPress = null;
      menu.addEventListener('pointerdown',event=>{
        backdropPress = onBackdrop(event);
        buttonPress = event.target.closest('button');
      });
      menu.addEventListener('pointercancel',()=>{ backdropPress = false; buttonPress = null; });
      menu.addEventListener('click',event=>{
        const clickedButton = event.target.closest('button');
        // Releasing the hold can land over a newly opened option. Pointer actions need a fresh press.
        const isPointerClick = event.detail > 0 || event.pointerType;
        const stray = isPointerClick && clickedButton && clickedButton !== buttonPress;
        const dismiss = backdropPress && onBackdrop(event);
        backdropPress = false;
        buttonPress = null;
        if (!dismiss && !stray) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (dismiss) close();
      },true);
      social.append(menu);
      menu.showModal();
      if (contextual) {
        const position = () => placeBubbleMenu(menu,line,preview);
        const options = {signal:placement.signal};
        position();
        window.addEventListener('resize',position,options);
        window.visualViewport?.addEventListener('resize',position,options);
        window.visualViewport?.addEventListener('scroll',position,options);
      }
      (reactionsOnly || contextual ? choices.firstElementChild : menu.lastElementChild).focus({preventScroll:true});
      activity.observe(overlay,{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true});
    }

    const interactive = target => target.closest('button,a,input,textarea,select,[contenteditable],[role=link]');
    const selected = () => window.getSelection()?.isCollapsed === false;
    let press, lastTap = 0, lastTouch = -Infinity;
    function clearPress() {
      if (!press) return;
      clearTimeout(press.timer);
      scroller.removeEventListener('scroll',clearPress);
      press = null;
    }
    line.addEventListener('pointerdown',event=>{
      if (event.pointerType !== 'touch') return;
      clearPress();
      if (!event.isPrimary || interactive(event.target) || selected()) return;
      lastTouch = performance.now();
      press = {id:event.pointerId,x:event.clientX,y:event.clientY,fired:false,timer:setTimeout(()=>{
        if (selected() || !line.isConnected) { clearPress(); return; }
        press.fired = true;
        lastTap = 0;
        openMenu(false,null,true);
      },500)};
      scroller.addEventListener('scroll',clearPress,{passive:true});
    });
    const moved = event => Math.hypot(event.clientX-press.x,event.clientY-press.y)>10;
    line.addEventListener('pointermove',event=>{ if (press?.id === event.pointerId && moved(event)) clearPress(); });
    line.addEventListener('pointercancel',event=>{ if (press?.id === event.pointerId) clearPress(); });
    line.addEventListener('pointerleave',event=>{ if (press?.id === event.pointerId) clearPress(); });
    line.addEventListener('pointerup',event=>{
      if (press?.id !== event.pointerId) return;
      const tap = !press.fired && !moved(event) && !interactive(event.target) && !selected();
      clearPress();
      if (!tap) return;
      const now = performance.now();
      if (lastTap && now-lastTap<300) { lastTap=0; void invoke(()=>actions.react('❤️')); }
      else lastTap=now;
    });
    line.addEventListener('dblclick',event=>{
      if (performance.now()-lastTouch>800 && !event.sourceCapabilities?.firesTouchEvents && !interactive(event.target)) void invoke(()=>actions.react('❤️'));
    });
    line.addEventListener('contextmenu',event=>{
      if (interactive(event.target) || selected()) return;
      if (press || performance.now()-lastTouch<800) { if (press) event.preventDefault(); return; }
      event.preventDefault();
      openMenu(false,line);
    });
  }
  window.WheelChildMessages={sendIcon,dictation,bubbleActions};
})();

/* Shared mode uses the existing Lounge markup. The old device-local mode is explicit. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const {general, reviews, byAge} = window.WheelChildLounge;
  const node = (tag, text) => Object.assign(document.createElement(tag), {textContent: text || ''});
  const button = (text, act, cls = 'small-btn') => {
    const el = node('button', text);
    el.type = 'button';
    el.className = cls;
    el.onclick = act;
    return el;
  };

  function hasSavedPrivateLounge() {
    const stored = key => {
      try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    };
    const threads = stored('wheel-child-discussions-v01');
    if (Array.isArray(threads) && threads.some(thread => thread?.id && thread.title)) return true;
    const books = stored('wheel-child-lounge-books-v01');
    if (Array.isArray(books) && books.some(title => typeof title === 'string' && title.trim())) return true;
    const adventure = localStorage.getItem('wheel-child-active-companion-v01') || 'original';
    const notices = stored('wheel-child-host-notices-v01');
    return Object.entries(notices || {}).some(([key, note]) =>
      key.startsWith(adventure + '::') && typeof note?.text === 'string' && note.text.trim());
  }

  function mount(service, {uid, host, can, privateSave, getName}) {
    const root = $('readingLounge');
    const tabs = document.querySelector('#gameShell [data-panel="lounge"]');
    const home = document.querySelector('#gameShell [data-panel="buddyHome"]');
    const control = new AbortController();
    const picker = $('loungeBook');
    const legacyLabel = 'View saved local discussions';
    const legacyButton = privateSave && host() && hasSavedPrivateLounge()
      ? button(legacyLabel, togglePrivate, 'wc-lounge-recovery') : null;
    if (legacyButton) root.append(legacyButton);

    let closed = false, space = general, current = '', books = [], threads = [], sequence = [], messages = [], ballots = [];
    let active = '', moveFocus = '', ownBallot, parent = '', chapterCount = 0, drag = '', noticeDraft, picking = false, selectingArchive = false;
    let privateMode = false, busy = false, loaded = false;
    let spaceWatches = [], threadWatches = [], noticesWatches = [], roomNotice, mainNotice, bookNotice, stopBallots;
    let generalNoticeReady = false, bookNoticeReady = false, noticeError = false;
    const selected = new Set(), names = new Map(), namePending = new Set();
    const playing = () => !closed && !privateMode;
    const fail = error => {
      if (playing()) feedback(error?.code === 'permission-denied'
        ? 'Shared Lounge access was denied. Check your membership or permissions.'
        : error?.message || 'The shared Lounge is unavailable.');
    };
    const statusText = () => $('wc219Composer').open ? $('wc219Composer').querySelector('.wc219-status')
      : $('wc219Review').open ? $('wc219Review').querySelector('.wc219-status') : $('loungeFeedback');
    const feedback = message => {statusText().textContent = message;};
    const type = () => threads.find(thread => thread.id === active);
    const moderate = thread => host() || thread?.kind === 'poll' && can('poll');
    const hiddenThread = thread => thread.deleted || thread.archived && !moderate(thread);
    const readOnly = thread => thread.locked || thread.archived || thread.deleted;
    const pollAllowed = () => host() || can('poll');
    const noticeAllowed = () => host() || can('announcement');
    const reader = id => {
      if (!names.has(id) && !namePending.has(id)) {
        namePending.add(id);
        Promise.resolve(getName(id)).then(name => {
          names.set(id, name || 'Reader');
          if (playing()) drawConversation();
        }).catch(() => names.set(id, 'Reader')).finally(() => namePending.delete(id));
      }
      return names.get(id) || 'Reader';
    };

    function bind(target, event, action) {
      if (typeof target === 'string') target = $(target);
      target.addEventListener(event, e => {
        if (!playing()) return;
        e.stopImmediatePropagation();
        if (event === 'submit' || event === 'click' && target.tagName === 'BUTTON') e.preventDefault();
        Promise.resolve(action(e)).catch(fail);
      }, {capture: true, signal: control.signal});
    }

    async function commit(action, message) {
      if (!playing() || busy) return false;
      busy = true;
      try {
        await action();
        if (!playing()) return false;
        if (message) feedback(message);
        return true;
      } catch (error) {
        fail(error);
        return false;
      } finally {
        busy = false;
      }
    }

    function title(key) {
      return key === general ? 'General Chat' : books.find(book => book.id === key)?.title || 'Book discussion';
    }

    function drawSelector() {
      picker.replaceChildren(new Option('General Chat', general));
      const other = node('optgroup'), history = node('optgroup');
      other.label = 'Other books on the shelf';
      history.label = 'Past and on-hold discussions';
      for (const book of books) {
        const option = new Option(book.title, book.id);
        if (book.id === current) picker.add(option);
        else (book.archivedAt ? history : other).append(option);
      }
      for (const group of [other, history]) if (group.childElementCount) picker.append(group);
      picker.value = space;
      picker.disabled = false;
    }

    function noticeBanners() {
      const ready = !noticeError && generalNoticeReady && (!current || bookNoticeReady);
      home.dataset.wcHomeNotices = noticeError ? 'error' : ready ? 'ready' : 'loading';
      for (const [id, entry, label, summary] of [
        ['wcGeneralBanner',mainNotice,'wcGeneralBadge','wcGeneralSummary'],
        ['wcAnnouncementBanner',bookNotice,'wcAnnouncementBadge','wcAnnouncementSummary']
      ]) {
        $(id).hidden = !ready || !entry?.text;
        $(label).textContent = id === 'wcGeneralBanner' ? 'General announcement' : 'Book announcement';
        $(summary).textContent = 'Click to view announcement';
      }
    }

    function drawNotice() {
      if (!playing()) return;
      $('wcNoticeboard').hidden = false;
      $('wcNoticeHeading').textContent = space === general ? 'General Noticeboard' : 'Host’s Noticeboard';
      $('wcNoticeText').textContent = roomNotice?.text || 'No announcement yet.';
      $('wc218NoticeMenu').hidden = !noticeAllowed();
      $('wcNoticeEdit').textContent = roomNotice?.text ? 'Edit announcement' : 'Add announcement';
      $('wcNoticeClear').hidden = !roomNotice?.text || !$('wcNoticeForm').hidden;
      if (!noticeAllowed()) endNotice();
      noticeBanners();
    }

    function watchNotices() {
      noticesWatches.forEach(stop => stop());
      noticesWatches = [];
      mainNotice = bookNotice = undefined;
      generalNoticeReady = bookNoticeReady = noticeError = false;
      if (!playing()) return;
      noticeBanners();
      const failNotice = error => {
        if (!playing()) return;
        noticeError = true;
        noticeBanners();
        fail(error);
      };
      noticesWatches.push(service.watchNotice(general, value => {
        generalNoticeReady = true;
        mainNotice = value;
        if (space === general) roomNotice = value;
        drawNotice();
      }, failNotice, true));
      if (current) noticesWatches.push(service.watchNotice(current, value => {
        bookNoticeReady = true;
        bookNotice = value;
        if (space === current) roomNotice = value;
        drawNotice();
      }, failNotice, true));
    }

    function closeThread() {
      threadWatches.forEach(stop => stop());
      threadWatches = [];
      stopBallots?.();
      stopBallots = undefined;
      active = parent = '';
      messages = ballots = [];
      ownBallot = undefined;
      $('replyText').value = '';
      $('replyingTo').hidden = true;
      $('pollReview').hidden = true;
    }

    function resetSelection() {
      picking = selectingArchive = false;
      selected.clear();
      $('chapterAdjust').hidden = true;
    }

    function endNotice() {
      noticeDraft = undefined;
      $('wcNoticeForm').hidden = true;
      $('wcNoticeText').hidden = false;
    }

    function clearDrafts() {
      $('wc219Composer').close();
      $('wc219Review').close();
      for (const id of ['threadTitle', 'pollQuestion', 'pollOptions', 'finalReviewText', 'wcNoticeInput']) $(id).value = '';
      $('finalReviewSpoiler').checked = false;
    }

    function enter(key) {
      if (key !== space) clearDrafts();
      spaceWatches.forEach(stop => stop());
      closeThread();
      resetSelection();
      endNotice();
      space = key;
      feedback('');
      loaded = false;
      threads = sequence = [];
      roomNotice = space === general ? mainNotice : space === current ? bookNotice : undefined;
      drawSelector();
      drawNotice();
      draw();
      spaceWatches = [
        service.watchThreads(key, entries => {
          threads = entries;
          loaded = true;
          if (active && (!type() || hiddenThread(type()))) closeThread();
          checkBallots();
          draw();
        }, fail),
        service.watchOrder(key, order => {
          sequence = order;
          draw();
          if (moveFocus) {
            const row = [...$('loungeThreads').children].find(item => item.dataset.thread === moveFocus);
            row?.querySelector('summary')?.focus({preventScroll:true});
            moveFocus = '';
          }
        }, fail)
      ];
      if (key !== general && key !== current) spaceWatches.push(service.watchNotice(key, entry => {
        roomNotice = entry;
        drawNotice();
      }, fail));
    }

    function ordered(archived = false) {
      const rank = new Map(sequence.map((id, i) => [id, i]));
      return threads.filter(thread => !hiddenThread(thread) && thread.archived === archived && thread.id !== reviews)
        .sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity)
          || (a.created?.toMillis() || 0) - (b.created?.toMillis() || 0)
          || a.chapter - b.chapter || byAge(a, b));
    }

    function move(from, to) {
      if (!host() || !from || !to) return;
      const ids = ordered().map(thread => thread.id);
      if (ids.length > 400) {feedback('Archive older threads before reordering more than 400 active threads.');return;}
      moveFocus = from;
      commit(() => service.move(space, ids, from, to, sequence), 'Thread order saved.').then(ok => {
        if (!ok) moveFocus = '';
      });
    }

    function menu(thread, archived) {
      const wrap = node('details');
      wrap.className = 'dots-menu';
      const summary = node('summary', '⋮');
      summary.setAttribute('aria-label', 'Options for ' + thread.title);
      const options = node('div');
      options.className = 'dots-options';
      const act = (label, handler) => options.append(button(label, () => {wrap.open = false; handler();}));
      const change = (label, fields) => act(label, () => commit(() => service.change(space, [thread], fields), 'Thread updated.'));
      if (archived) change('Restore', {archived: false});
      else {
        if (thread.kind === 'poll') {
          act('Edit poll', () => editPoll(thread));
          change(thread.closed ? 'Reopen poll' : 'Close poll', {closed: !thread.closed});
          act('Review votes', () => openThread(thread));
        }
        change(thread.locked ? 'Unlock' : 'Lock', {locked: !thread.locked});
        change('Archive', {archived: true});
        if (host()) {
          const list = ordered(), index = list.findIndex(item => item.id === thread.id);
          if (index > 0) act('Move up', () => move(thread.id, list[index - 1]?.id));
          if (index + 1 < list.length) act('Move down', () => move(thread.id, list[index + 1]?.id));
        }
      }
      act('Remove discussion', async () => {
        const chosenSpace = space;
        if (await window.wc244Confirm('Remove this discussion from the Lounge? Its shared history will be retained.') &&
            playing() && chosenSpace === space) {
          commit(() => service.change(chosenSpace, [thread], {deleted: true}), 'Discussion removed.');
        }
      });
      wrap.append(summary, options);
      return wrap;
    }

    function row(thread, archived) {
      const item = node('li');
      item.className = 'thread-row';
      item.dataset.thread = thread.id;
      if ((archived ? selectingArchive : picking) && moderate(thread)) {
        const box = node('input');
        box.type = 'checkbox';
        box.checked = selected.has(thread.id);
        box.setAttribute('aria-label', 'Select ' + thread.title);
        box.onchange = () => box.checked ? selected.add(thread.id) : selected.delete(thread.id);
        item.append(box);
      }
      item.append(button(thread.title + (thread.kind === 'poll' ? ' · Poll' : '') + (thread.locked ? ' · Locked' : ''),
        () => openThread(thread), 'thread-open'));
      if (moderate(thread)) item.append(menu(thread, archived));
      if (!archived && host()) {
        const handle = node('span', '⠿');
        handle.className = 'wc-lounge-drag';
        handle.title = 'Drag to reorder. Keyboard reordering is in thread options.';
        handle.setAttribute('aria-hidden', 'true');
        handle.draggable = true;
        handle.ondragstart = event => {drag = thread.id; event.dataTransfer.setData('text/plain', thread.id);};
        handle.ondragend = () => {drag = '';};
        item.ondragover = event => {if (drag) event.preventDefault();};
        item.ondrop = event => {event.preventDefault(); move(drag, thread.id); drag = '';};
        item.prepend(handle);
      }
      return item;
    }

    function draw() {
      if (!playing()) return;
      const actions = host() || can('poll');
      $('loungeThreadsView').hidden = !!active;
      $('loungeConversation').hidden = !active;
      $('threadsHeading').textContent = space === general ? 'General discussions & polls' : 'Book discussions & polls';
      $('loungeThreads').replaceChildren(...ordered().map(item => row(item, false)));
      if (!$('loungeThreads').childElementCount) $('loungeThreads').append(node('li',
        loaded ? 'No discussions yet. Start the first one!' : 'Loading discussions…'));
      $('archiveFolder').hidden = !actions;
      $('archivedThreads').replaceChildren(...ordered(true).map(item => row(item, true)));
      if (!$('archivedThreads').childElementCount) $('archivedThreads').append(node('li', 'No archived discussions.'));
      $('bulkControls').hidden = !actions || !!active;
      $('bulkActions').hidden = !picking || !actions;
      $('bulkToggle').hidden = picking;
      $('archiveSelectToggle').hidden = selectingArchive;
      $('archiveBulkActions').hidden = !selectingArchive || !actions;
      $('bulkDelete').textContent = 'Remove selected';
      $('archiveDeleteSelected').textContent = 'Remove selected';
      $('chapterTools').hidden = space === general || !host();
      $('finalReviewBox').hidden = space === general;
      $('finalReviewList').replaceChildren();
      if (space !== general && type()?.id !== reviews && threads.some(thread => thread.id === reviews && !hiddenThread(thread))) {
        $('finalReviewList').append(button('Open final reviews', () => openThread(threads.find(thread => thread.id === reviews))));
      }
      root.querySelector('[data-wc219-open="poll"]').hidden = !pollAllowed();
      $('pollComposer').dataset.wcLoungeHide = String(!pollAllowed());
      drawConversation();
    }

    function checkBallots() {
      const item = type();
      const allowed = item?.kind === 'poll' && (item.closed || moderate(item) || ownBallot?.round === item.round);
      if (!allowed && stopBallots) {stopBallots(); stopBallots = undefined; ballots = [];}
      if (allowed && !stopBallots) stopBallots = service.watchVotes(space, active, entries => {
        ballots = entries;
        drawConversation();
      }, fail);
    }

    function openThread(item) {
      closeThread();
      if (hiddenThread(item)) return;
      active = item.id;
      watchReplies(100);
      if (item.kind === 'poll') threadWatches.push(service.watchVote(space, active, entry => {
        ownBallot = entry;
        checkBallots();
        drawConversation();
      }, fail));
      checkBallots();
      draw();
    }

    let stopReplies, replyLimit;
    function watchReplies(size) {
      stopReplies?.();
      replyLimit = size;
      stopReplies = service.watchReplies(space, active, size, entries => {messages = entries; drawConversation();}, fail);
      if (!threadWatches.length) threadWatches.push(() => {stopReplies?.(); stopReplies = undefined;});
    }

    function drawPoll(item) {
      const panel = $('pollPanel');
      panel.hidden = item.kind !== 'poll';
      panel.replaceChildren();
      if (panel.hidden) return;
      const mine = ownBallot?.round === item.round;
      const valid = ballots.filter(ballot => ballot.round === item.round);
      const show = mine || item.closed || moderate(item);
      panel.append(node('p', item.closed ? 'Poll closed — results remain visible.' : 'Vote for your favorite option'));
      item.options.forEach((label, i) => {
        if (!mine && !item.closed && !readOnly(item)) {
          panel.append(button(label, () => commit(() => service.vote(space, item, i), 'Vote saved!'), 'poll-choice'));
        }
        if (show) {
          const voters = valid.filter(ballot => ballot.choice === i);
          const percent = valid.length ? Math.round(100 * voters.length / valid.length) : 0;
          const result = node('div', (mine && ownBallot.choice === i ? '✓ ' : '') + label + ' — ' + percent + '%');
          result.className = 'poll-result';
          const track = node('div'), fill = node('div');
          track.className = 'poll-track';
          fill.className = 'poll-progress';
          fill.style.width = percent + '%';
          const namesBox = node('p', voters.map(ballot => reader(ballot.id)).join(', ') || 'No votes yet');
          namesBox.hidden = true;
          track.append(fill);
          result.append(track, button(voters.length + ' vote(s) ▾', () => {namesBox.hidden = !namesBox.hidden;}, 'poll-votes'), namesBox);
          panel.append(result);
        }
      });
      if (mine && !item.closed && !readOnly(item)) panel.append(button('Remove my vote',
        () => commit(() => service.vote(space, item, null), 'Your vote was removed.')));
    }

    function drawConversation() {
      if (!playing() || !active || !type()) return;
      const item = type();
      $('conversationTitle').textContent = item.title;
      $('lockedNotice').hidden = !readOnly(item);
      $('replyForm').hidden = readOnly(item) || item.id === reviews;
      drawPoll(item);
      const view = $('conversationMessages');
      view.replaceChildren();
      if (messages.length >= replyLimit && replyLimit < 500) {
        view.append(button('Load older replies', () => watchReplies(replyLimit + 100)));
      }
      for (const post of [...messages].sort(byAge)) {
        const box = node('article');
        box.className = 'post';
        const meta = node('div');
        meta.className = 'post-meta';
        const date = post.created?.toDate();
        meta.append(node('strong', reader(post.author) + (post.rating ? ' · ★ ' + post.rating / 2 + '/5' : '')),
          node('time', date?.toLocaleString()));
        box.append(meta);
        if (post.parent) {
          const prior = messages.find(reply => reply.id === post.parent);
          box.append(node('p', prior ? 'Replying to ' + reader(prior.author) : 'Replying to an earlier message'));
        }
        const text = node('p', post.spoiler ? '' : post.text);
        box.append(text);
        if (post.spoiler) box.append(button('Reveal spoiler', () => {text.textContent = post.text;}));
        if (!readOnly(item) && item.id !== reviews) box.append(button('↶ Reply', () => {
          parent = post.id;
          $('replyingTo').replaceChildren(node('span', 'Replying to ' + reader(post.author)), button('Cancel', () => {
            parent = '';
            $('replyingTo').hidden = true;
          }));
          $('replyingTo').hidden = false;
          $('replyText').focus();
        }));
        view.append(box);
      }
      if (!messages.length) view.append(node('p', 'No replies yet.'));
    }

    function options(text) {
      return text.split('\n').map(s => s.trim()).filter(Boolean);
    }

    async function editPoll(item) {
      const key = space;
      const title = await window.wc244Prompt('Edit poll question:', item.title);
      if (!title?.trim()) return;
      const raw = await window.wc244Prompt('Edit choices (one per line, 2–10):', item.options.join('\n'));
      if (raw === null || key !== space || !playing()) return;
      const choices = options(raw);
      if (!validPoll(title.trim(), choices)) return;
      const altered = JSON.stringify(choices) !== JSON.stringify(item.options);
      if (altered && !await window.wc244Confirm('Changing choices resets the current votes. Continue?')) return;
      if (key === space && moderate(item)) commit(
        () => service.change(key, [item], {title: title.trim(), options: choices, round: item.round + Number(altered)}), 'Poll updated.');
    }

    function validPoll(title, choices) {
      if (title.length && title.length <= 150 && choices.length >= 2 && choices.length <= 10 &&
          choices.every(choice => choice.length <= 100) && new Set(choices).size === choices.length) return true;
      feedback('Enter a question and 2–10 different choices, up to 100 characters each.');
      return false;
    }

    async function create(kind) {
      if (kind === 'poll' && !pollAllowed()) return;
      const input = $(kind === 'poll' ? 'pollQuestion' : 'threadTitle');
      const title = input.value.trim();
      const choices = kind === 'poll' ? options($('pollOptions').value) : [];
      if (kind === 'poll' ? !validPoll(title, choices) : !title || title.length > 100) {
        if (kind !== 'poll') feedback('Enter a discussion title.');
        return;
      }
      if (threads.some(item => !item.deleted && item.title.toLowerCase() === title.toLowerCase())) {
        feedback('A discussion already uses this title.');
        return;
      }
      if (await commit(() => service.create(space, {kind, title, options: choices}))) {
        input.value = '';
        $('pollOptions').value = '';
        $('wc219Composer').close();
        feedback(kind === 'poll' ? 'Poll created!' : 'Discussion created.');
      }
    }

    async function bulk(fields, archive = false) {
      const items = ordered(archive).filter(item => selected.has(item.id) && moderate(item));
      if (!items.length) {feedback('Select at least one discussion.'); return;}
      if (items.length > 100) {feedback('Choose up to 100 discussions per update.');return;}
      const key = space;
      if (fields.deleted && !await window.wc244Confirm('Remove selected discussions from the Lounge? Their shared history will be retained.')) return;
      if (key === space && await commit(() => service.change(key, items, fields), 'Selected threads updated.')) {
        resetSelection();
        draw();
      }
    }

    bind(picker, 'change', () => enter(picker.value));
    bind('threadForm', 'submit', () => create('discussion'));
    bind('threadCreateButton', 'click', () => create('discussion'));
    bind('createPoll', 'click', () => create('poll'));
    bind('backToThreads', 'click', () => {closeThread(); draw();});
    bind('replyForm', 'submit', async () => {
      const item = type(), text = $('replyText').value.trim(), key = space;
      if (item && !readOnly(item) && text.length && text.length <= 3000 &&
          await commit(() => service.reply(key, item.id, {text, parent}), 'Reply posted!') && active === item.id && space === key) {
        $('replyText').value = '';
        $('replyingTo').hidden = true;
        parent = '';
      }
    });
    bind('submitFinalReview', 'click', async () => {
      const text = $('finalReviewText').value.trim(), rating = Number($('finalReviewStars').value) * 2;
      if (space === general || !text || text.length > 4000 || !Number.isInteger(rating) || rating < 1 || rating > 10) {
        feedback('Choose a rating and enter your final thoughts.');
        return;
      }
      const item = {text, rating, spoiler: $('finalReviewSpoiler').checked};
      if (await commit(() => service.reply(space, reviews, item))) {
        $('wc219Review').close();
        $('finalReviewText').value = '';
        $('finalReviewSpoiler').checked = false;
        feedback('Review posted.');
      }
    });
    for (const [id, archive] of [['bulkToggle', false], ['archiveSelectToggle', true]]) bind(id, 'click', () => {
      resetSelection();
      picking = !archive;
      selectingArchive = archive;
      draw();
    });
    for (const id of ['bulkCancel', 'archiveSelectCancel']) bind(id, 'click', () => {resetSelection(); draw();});
    for (const [id, archive] of [['bulkSelectAll', false], ['archiveSelectAll', true]]) bind(id, 'click', () => {
      ordered(archive).filter(moderate).forEach(item => selected.add(item.id));
      draw();
    });
    for (const [id, archive, fields] of [
      ['bulkLock', false, {locked: true}], ['bulkUnlock', false, {locked: false}], ['bulkArchive', false, {archived: true}],
      ['bulkDelete', false, {deleted: true}], ['archiveRestoreSelected', true, {archived: false}], ['archiveDeleteSelected', true, {deleted: true}]
    ]) bind(id, 'click', () => bulk(fields, archive));
    for (const el of root.querySelectorAll('[data-chapters]')) bind(el, 'click', async () => {
      if (space === general || !host()) return;
      const key = space;
      const value = el.dataset.chapters === 'custom' ? await window.wc244Prompt('How many chapters? (1–100)') : el.dataset.chapters;
      if (key !== space || !playing() || value === null) return;
      chapterCount = Number(value);
      if (!Number.isInteger(chapterCount) || chapterCount < 1 || chapterCount > 100) {
        feedback('Choose between 1 and 100 chapters.');
        return;
      }
      $('chapterAdjustLabel').textContent = 'Adjust by ' + chapterCount + ' chapter(s).';
      $('chapterAdd').textContent = '+ Add ' + chapterCount;
      $('chapterRemove').textContent = 'Archive latest ' + chapterCount;
      $('chapterRemove').disabled = ordered().filter(item => item.chapter > 0).length < chapterCount;
      $('chapterAdjust').hidden = false;
    });
    bind('chapterCancel', 'click', () => {$('chapterAdjust').hidden = true;});
    bind('chapterAdd', 'click', async () => {
      if (host() && space !== general && await commit(() => service.chapters(space, chapterCount), 'Chapter threads added.')) {
        $('chapterAdjust').hidden = true;
      }
    });
    bind('chapterRemove', 'click', async () => {
      const key = space;
      const threads = ordered().filter(item => item.chapter > 0).sort((a,b) => b.chapter - a.chapter).slice(0, chapterCount);
      if (!host() || threads.length < chapterCount || !await window.wc244Confirm('Archive these chapter discussions? Their replies will be preserved.')) return;
      if (key === space && await commit(() => service.change(key, threads, {archived: true}), 'Chapter threads archived.')) {
        $('chapterAdjust').hidden = true;
      }
    });

    bind('wcNoticeEdit', 'click', () => {
      if (!noticeAllowed()) return;
      noticeDraft = {space, before: roomNotice};
      $('wc218NoticeMenu').open = false;
      $('wcNoticeBody').hidden = false;
      $('wcNoticeForm').hidden = false;
      $('wcNoticeText').hidden = true;
      $('wcNoticeInput').value = roomNotice?.text || '';
      $('wcNoticeInput').focus();
    });
    bind('wcNoticeCancel', 'click', endNotice);
    async function saveNotice() {
      const text = $('wcNoticeInput').value.trim(), draft = noticeDraft;
      if (!draft || draft.space !== space || !noticeAllowed() || !text || text.length > 4000) {
        feedback('Enter an announcement for this discussion space.');
        return;
      }
      if (await commit(() => service.saveNotice(draft.space, text, draft.before), 'Announcement saved.')) endNotice();
    }
    bind('wcNoticeSave', 'click', saveNotice);
    bind('wcNoticeForm', 'submit', saveNotice);
    bind('wcNoticeClear', 'click', async () => {
      const key = space, previous = roomNotice;
      if (!noticeAllowed() || !previous?.text || !await window.wc244Confirm('Clear this announcement?')) return;
      if (key === space) await commit(() => service.saveNotice(key, '', previous), 'Announcement cleared.');
    });
    const noticeJump = key => {
      document.querySelector('[data-tab="lounge"]').click();
      enter(key);
      $('wcNoticeboard').scrollIntoView({block:'start'});
    };
    bind('wcGeneralJump', 'click', () => noticeJump(general));
    bind('wcAnnouncementJump', 'click', () => noticeJump(current || general));

    function togglePrivate() {
      if (closed || (!privateMode && !host())) return;
      privateMode = !privateMode;
      root.dataset.sharedLounge = privateMode ? 'legacy' : 'true';
      clearDrafts();
      legacyButton.textContent = privateMode ? 'Return to shared Lounge' : legacyLabel;
      if (privateMode) {
        stopReads();
        home.dataset.wcHomeNotices = 'private';
        $('wcGeneralBanner').hidden = $('wcAnnouncementBanner').hidden = true;
        resetSelection();
        endNotice();
        root.querySelector('[data-wc219-open="poll"]').hidden = false;
        $('pollComposer').dataset.wcLoungeHide = 'false';
        $('chapterTools').hidden = false;
        $('archiveFolder').hidden = false;
        $('wc218NoticeMenu').hidden = false;
        window.wc292RefreshLounge?.();
        picker.dispatchEvent(new Event('change'));
        feedback('Read-only private Lounge on this device. These discussions and notices are not shared.');
      } else {
        $('conversationTitle').textContent = '';
        $('conversationMessages').replaceChildren();
        $('pollPanel').replaceChildren();
        watchNotices();
        enter(current || general);
      }
    }

    function stopReads() {
      spaceWatches.forEach(stop => stop());
      noticesWatches.forEach(stop => stop());
      spaceWatches = noticesWatches = [];
      closeThread();
    }

    root.dataset.sharedLounge = 'true';
    const visibility = new MutationObserver(() => {
      if (playing() && !tabs.hidden && !spaceWatches.length) enter(space);
      if (playing() && tabs.hidden && spaceWatches.length) {
        spaceWatches.forEach(stop => stop());
        spaceWatches = [];
        closeThread();
      }
    });
    visibility.observe(tabs, {attributes:true,attributeFilter:['hidden']});
    watchNotices();
    if (!tabs.hidden) enter(general);
    else {
      drawSelector();
      drawNotice();
      draw();
    }
    return {
      catalog(entries, id) {
        const previous = current;
        books = entries.filter(book => !book.removedAt);
        // Book and state snapshots can arrive separately. Always refresh the filtered options,
        // even while waiting for the next current book to arrive.
        const has = key => books.some(book => book.id === key);
        current = has(id) ? id : id && has(previous) ? previous : '';
        if (!playing()) return;
        if (previous !== current) watchNotices();
        const key = previous !== current && (space === previous || !previous && space === general) ? current || general
          : books.some(book => book.id === space) ? space : general;
        if (key !== space && !tabs.hidden) enter(key);
        else {
          space = key;
          drawSelector();
        }
      },
      refresh() {if (playing()) {checkBallots();drawNotice();draw();}},
      close() {
        closed = true;
        control.abort();
        visibility.disconnect();
        stopReads();
        clearDrafts();
        endNotice();
        root.querySelector('[data-wc219-open="poll"]').hidden = false;
        $('chapterTools').hidden = $('archiveFolder').hidden = $('wc218NoticeMenu').hidden = false;
        delete $('pollComposer').dataset.wcLoungeHide;
        legacyButton?.remove();
        delete root.dataset.sharedLounge;
        delete home.dataset.wcHomeNotices;
        for (const id of ['loungeThreads','archivedThreads','conversationMessages','finalReviewList','pollPanel']) $(id).replaceChildren();
        $('wcGeneralBanner').hidden = $('wcAnnouncementBanner').hidden = true;
      }
    };
  }

  window.WheelChildLounge.mount = mount;
})();

'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const audio = $('audio');
const deck = $('aside');
const two = n => String(n).padStart(2, '0');
const time = n => Number.isFinite(n) ? Math.floor(n / 60) + ':' + two(Math.floor(n % 60)) : '–:––';

function make(tag, text = '', className = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function icon(el, id, label) {
  el.innerHTML = `<svg aria-hidden="true"><use href="icons.svg#${id}"/></svg>`;
  if (label) {
    el.title = label;
    el.setAttribute('aria-label', label);
  }
}

function download(file) {
  const link = make('a', '', 'download');
  link.href = file.url;
  icon(link, 'download', 'Download ' + file.title);
  return link;
}

function paint(input) {
  input.style.setProperty('--fill', (100 * input.value / input.max || 0) + '%');
}

// Audio waits for playback. Visible videos also load their opening frame.
function player(root, media) {
  const video = media !== audio;
  const toggle = $('.toggle', root);
  const seek = $('input', root);
  const alert = $('[role=alert]', root);
  const mute = $('.mute', root);
  let file, pending;
  const duration = () => Number.isFinite(media.duration) ? media.duration : file.duration;

  function update() {
    const now = pending ?? media.currentTime;
    const total = duration();
    seek.disabled = !total;
    seek.max = total || 1;
    seek.value = now;
    seek.setAttribute('aria-valuetext', time(now));
    paint(seek);
    if (video) {
      $('.markers', root).hidden = !total;
      $('.time', root).textContent = time(now) + ' / ' + time(total);
      const index = file.chapters.findLastIndex(c => c.start <= now);
      all('.markers button, .chapters button', root).forEach(btn => {
        btn.classList.toggle('current', Number(btn.dataset.index) === index);
        if (total) btn.style.setProperty('--position', (100 * btn.dataset.start / total) + '%');
      });
    } else {
      $('.progress span').textContent = time(now);
      $('.progress span:last-child').textContent = time(total);
    }
  }

  function state() {
    const paused = media.paused;
    icon(toggle, paused ? 'play' : 'pause', (paused ? 'Play ' : 'Pause ') + (video ? 'video' : 'audio'));
    if (video) $('.big', root).hidden = !paused;
    else if (file) icon(file.button.firstChild, paused ? 'play' : 'pause');
  }

  function failure() {
    root.classList.remove('loading');
    alert.hidden = false;
    const link = make('a', 'Download ' + file.title);
    link.href = file.url;
    alert.replaceChildren('Playback unavailable. ', link);
    state();
  }

  function select(item) {
    root.classList.remove('loading');
    media.pause();
    if (media.hasAttribute('src')) {
      media.removeAttribute('src');
      media.load();
    }
    file = item;
    pending = null;
    alert.hidden = true;
    $('.download', root).href = file.url;
    state();
    update();
  }

  function play(start) {
    if (start != null) pending = start;
    alert.hidden = true;
    root.classList.toggle('loading', media.readyState < 3);
    if (!media.src || media.error) media.src = file.url;
    if (video) media.playbackRate = parseFloat($('select', root).value);
    if (media.readyState && pending != null) {
      media.currentTime = pending;
      pending = null;
    }
    const item = file;
    media.play().catch(error => {
      if (item === file && error.name !== 'AbortError') failure();
    });
  }

  toggle.onclick = () => media.paused ? play() : media.pause();
  media.onplay = () => {
    all('video,audio').forEach(other => { if (media !== other) other.pause(); });
    state();
  };
  media.onwaiting = () => root.classList.toggle('loading', !media.paused);
  media.onplaying = () => root.classList.remove('loading');
  media.onpause = () => {
    root.classList.remove('loading');
    state();
  };
  media.onerror = () => { if (media.hasAttribute('src')) failure(); };
  media.onloadedmetadata = () => {
    if (pending != null) media.currentTime = pending;
    pending = null;
    update();
  };
  media.ontimeupdate = media.ondurationchange = update;
  seek.oninput = () => {
    if (media.readyState) media.currentTime = Number(seek.value);
    else pending = Number(seek.value);
    update();
  };
  mute.onclick = () => {
    if (!media.volume) { media.volume = 1; media.muted = false; }
    else media.muted = !media.muted;
  };
  media.onvolumechange = () => {
    const silent = media.muted || !media.volume;
    icon(mute, silent ? 'muted' : 'volume', silent ? 'Unmute' : 'Mute');
    if (!video) {
      const volume = $('.sound input');
      volume.value = silent ? 0 : media.volume;
      paint(volume);
    }
  };
  media.onvolumechange();
  return { select, play, toggle };
}

function films(root, files) {
  if (!files.length) return root.replaceChildren(make('h2', 'Video'), 'No videos yet.');
  const screen = $('.screen', root);
  const video = $('video', root);
  const tools = $('.tools', screen);
  let idleTimer;
  function showControls() {
    clearTimeout(idleTimer);
    screen.classList.remove('idle');
    if (document.fullscreenElement !== screen || tools.matches(':hover')) return;
    idleTimer = setTimeout(() => screen.classList.add('idle'), 2000);
  }
  screen.addEventListener('fullscreenchange', showControls);
  screen.addEventListener('pointermove', showControls);
  screen.addEventListener('pointerdown', showControls);
  tools.addEventListener('pointerleave', showControls);
  const control = player(root, video);
  const parts = $('.parts', root.parentElement);
  const markers = $('.markers', root);
  const list = $('.chapters', root);
  // A tiny media fragment prompts Safari to display the first frame too.
  const preview = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && !video.hasAttribute('src')) {
      video.src = video.dataset.url + '#t=0.001';
      preview.disconnect();
    }
  });
  $('.big', root).onclick = video.onclick = control.toggle.onclick;
  $('select', root).onchange = event => video.playbackRate = parseFloat(event.target.value);
  $('.full', root).onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (screen.requestFullscreen) await screen.requestFullscreen();
      else video.webkitEnterFullscreen();
    } catch { video.controls = true; }
  };
  function choose(file, part) {
    for (const button of parts.children) button.setAttribute('aria-pressed', button === part);
    preview.disconnect();
    video.dataset.url = file.url;
    video.setAttribute('aria-label', file.title);
    markers.replaceChildren();
    list.replaceChildren();
    $('details', root).hidden = !file.chapters.length;
    $('summary span', root).textContent = file.chapters.length;
    file.chapters.forEach(({ start, title }, index) => {
      const label = time(start) + '  ' + title;
      for (const parent of [markers, list]) {
        const button = make('button');
        button.dataset.start = start;
        button.dataset.index = index;
        button.setAttribute('aria-label', label);
        if (parent === markers) button.append(make('span', label));
        else button.append(make('span', time(start)), title);
        button.onclick = () => control.play(start);
        parent.append(button);
      }
    });
    control.select(file);
    preview.observe(video);
  }
  files.forEach((file, i) => {
    const button = make('button', file.title);
    button.onclick = () => choose(file, button);
    parts.append(button);
    if (!i) choose(file, button);
  });
}

const music = player(deck, audio);
let current, playlist, order;
const enabled = id => $(id).getAttribute('aria-pressed') === 'true';

function queue() {
  order = [...playlist];
  if (!enabled('#shuffle')) return;
  order.splice(order.indexOf(current), 1);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  order.unshift(current);
}

function loadTrack(file, tracks, autoplay = true) {
  if (current) {
    current.button.removeAttribute('aria-current');
    current.button.firstChild.textContent = two(playlist.indexOf(current) + 1);
  }
  current = file;
  if (tracks) {
    playlist = tracks;
    queue();
  }
  file.button.setAttribute('aria-current', 'true');
  $('.now img').src = file.artwork;
  $('.now strong').textContent = file.title;
  $('.now span').textContent = file.artist;
  deck.hidden = false;
  document.body.classList.add('with-player');
  music.select(file);
  if (autoplay) music.play();
}

function step(delta, auto = false) {
  const next = order.indexOf(current) + delta;
  if (auto && next === order.length && !enabled('#repeat')) return;
  const file = order[(next + order.length) % order.length];
  loadTrack(file);
  const list = file.button.closest('.tracks');
  const row = file.button.parentNode;
  if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)
    list.scrollTop = row.offsetTop;
}

$('#next').onclick = () => step(1);
$('#prev').onclick = () => step(-1);
audio.onended = () => step(1, true);
for (const id of ['#shuffle', '#repeat']) {
  $(id).onclick = () => {
    $(id).setAttribute('aria-pressed', !enabled(id));
    if (id === '#shuffle') queue();
  };
}
$('.sound input').oninput = event => {
  audio.muted = false;
  audio.volume = Number(event.target.value);
};

function songs(root, files) {
  $('.count', root.parentElement).textContent = files.length + (files.length === 1 ? ' track' : ' tracks');
  files.forEach((file, i) => {
    const row = make('div', '', 'track');
    const button = file.button = make('button');
    button.append(make('span', two(i + 1)), make('span', file.title), make('span', time(file.duration)));
    button.onclick = () => current === file ? music.toggle.click() : loadTrack(file, files);
    row.append(button, download(file));
    $('.tracks', root).append(row);
  });
}

function setupTabs(article, tracks, hasVideo) {
  const tabs = all('[role=tab]', article);
  const panels = all('[role=tabpanel]', article);
  const index = $('#concerts').children.length;
  function select(active) {
    const showAudio = active === 1;
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', i === active);
      tab.tabIndex = i === active ? 0 : -1;
      panels[i].hidden = i !== active;
    });
    $('.parts', article).hidden = showAudio;
    $('.count', article).hidden = !showAudio;
    if (showAudio) {
      $('video', article)?.pause();
      if (playlist !== tracks) loadTrack(tracks[0], tracks, false);
      deck.hidden = false;
      document.body.classList.add('with-player');
    } else if (playlist === tracks) {
      audio.pause();
      deck.hidden = true;
      document.body.classList.remove('with-player');
    }
  }
  tabs[0].disabled = !hasVideo;
  tabs[1].disabled = !tracks.length;
  tabs.forEach((tab, i) => {
    tab.id = `tab-${index}-${i}`;
    panels[i].id = `panel-${index}-${i}`;
    tab.setAttribute('aria-controls', panels[i].id);
    panels[i].setAttribute('aria-labelledby', tab.id);
    tab.onclick = () => select(i);
    tab.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = tabs[event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - i];
      next.focus();
      next.click();
    };
  });
  select(hasVideo ? 0 : 1);
}

function render(config, catalogue) {
  const groups = new Map();
  for (const entry of catalogue) {
    const folder = entry.path.includes('/') ? entry.path.split('/')[0] : '';
    const defaults = config.concerts?.[folder] || {};
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder).push({
      artist: defaults.artist || config.artist, artwork: defaults.artwork || config.artwork,
      chapters: [], ...entry, ...config.files?.[entry.path]
    });
  }
  for (const [folder, group] of groups) {
    const data = config.concerts?.[folder] || {};
    const article = $('#concert').content.firstElementChild.cloneNode(true);
    $('h1', article).textContent = data.title || folder.replaceAll('_', ' ') || 'Recordings';
    for (const [name, value] of [['date', data.date], ['pin', data.venue]]) {
      if (!value) continue;
      const item = make('span');
      icon(item, name);
      item.append(value);
      $('.meta', article).append(item);
    }
    const videos = group.filter(f => f.kind === 'video');
    const tracks = group.filter(f => f.kind === 'audio');
    const titles = videos.flatMap(f => f.chapters.map(c => c.title));
    const rank = f => f.order ?? (titles.includes(f.title) ? titles.indexOf(f.title) + 1 : Infinity);
    tracks.sort((a, b) => rank(a) - rank(b));
    films($('.films', article), videos);
    songs($('.songs', article), tracks);
    setupTabs(article, tracks, videos.length > 0);
    $('#concerts').append(article);
  }
  all('[data-icon]').forEach(el => icon(el, el.dataset.icon));
  $('#share').href = 'https://polybox.ethz.ch/index.php/s/' + config.share;
  $('#status').textContent = groups.size ? '' : 'No recordings yet.';
}

async function json(name) {
  const response = await fetch(name);
  if (!response.ok) throw Error(name);
  return response.json();
}
Promise.all([json('config.json'), json('catalogue.json')])
  .then(([config, files]) => render(config, files))
  .catch(error => {
    console.error(error);
    $('#status').textContent = 'Could not load recordings. Please refresh to try again.';
  });

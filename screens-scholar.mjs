/**
 * Scholar Guides screen renderer for Sofos. Loads domain-sharded Scholar
 * guides, provides domain filtering and keyword search, and displays full
 * 6-part Scholar Guides.
 */

import { el, buildSubScreenBar } from './setup-ui.mjs';
import { setState } from './app-state.mjs';
import { loadScholarShard } from './data-load.mjs';
import {
  loadAllScholarGuides,
  filterScholarGuides,
  getGuideById,
  isGuideRead,
  loadScholarReadIds,
  markGuideRead,
  toggleGuideRead,
} from './scholar-data.mjs';
import { buildScholarList, buildScholarGuideDetail } from './scholar-ui.mjs';
import { navigate, goBack } from './nav.mjs';

// Render domain filter pills and keyword search bar for the Scholar directory inside a unified .panel.
function buildScholarToolbar(initialState, onChange) {
  const current = { domain: initialState.domain || 'all', query: initialState.query || '' };
  const bar = el('div', 'panel gloss-tools sofos-glossary-toolbar');
  bar.dataset.tone = 'scholar';
  const searchField = el('label', 'field', 'Search');
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'sofos-input';
  input.placeholder = 'Search Scholar Guides...';
  input.value = current.query;
  input.setAttribute('aria-label', 'Search Scholar Guides');
  input.addEventListener('input', () => {
    current.query = input.value;
    onChange({ ...current });
  });
  searchField.appendChild(input);
  bar.appendChild(searchField);

  const pills = el('div', 'sofos-pill-row');
  const pillBtns = [];
  for (const id of ['all', '1', '2', '3', '4', '5']) {
    const label = id === 'all' ? 'All Domains' : `D${id}`;
    const isOn = current.domain === id;
    const btn = el('button', isOn ? 'sofos-pill active' : 'sofos-pill', label);
    btn.type = 'button';
    btn.dataset.domain = id;
    btn.setAttribute('aria-pressed', String(isOn));
    btn.addEventListener('click', () => {
      current.domain = id;
      for (const pb of pillBtns) {
        const on = pb.dataset.domain === id;
        pb.classList.toggle('active', on);
        pb.setAttribute('aria-pressed', String(on));
      }
      onChange({ ...current });
    });
    pillBtns.push(btn);
    pills.appendChild(btn);
  }
  bar.appendChild(pills);
  return bar;
}

// Observe a bottom sentinel inside a Scholar guide so scrolling to the end marks it Read cleanly.
function observeScholarScrollRead(sentinel, guideId, isUnmarkedManually, onAutoRead) {
  if (!sentinel || typeof globalThis.IntersectionObserver !== 'function') {
    return () => {};
  }
  let hasScrolled = false;
  let isSentinelVisible = false;
  let done = false;
  let observer = null;
  // Mark guide read once the learner has scrolled and reached the bottom sentinel.
  const finishAutoRead = () => {
    if (done || !hasScrolled || !isSentinelVisible || isUnmarkedManually()) return;
    done = true;
    markGuideRead(guideId);
    onAutoRead();
    observer?.disconnect();
    globalThis.window?.removeEventListener?.('scroll', onScroll);
  };
  // Track genuine user scroll before allowing the sentinel to mark the guide read.
  const onScroll = () => {
    if ((globalThis.window?.scrollY || 0) > 40) {
      hasScrolled = true;
      finishAutoRead();
    }
  };
  globalThis.window?.addEventListener?.('scroll', onScroll, { passive: true });
  observer = new globalThis.IntersectionObserver((entries) => {
    isSentinelVisible = entries.some((e) => e.isIntersecting);
    finishAutoRead();
  }, { threshold: 0.1 });
  observer.observe(sentinel);
  return () => {
    done = true;
    observer?.disconnect();
    globalThis.window?.removeEventListener?.('scroll', onScroll);
  };
}

// Mount a single Scholar guide view and return a cleanup callback for its scroll-read observer.
function mountScholarGuideView(container, guides, guide, returnTo, onBack, onOpenGuide) {
  const idx = guides.findIndex((g) => g.id === guide.id);
  const prevGuide = idx > 0 ? guides[idx - 1] : null;
  const nextGuide = idx >= 0 && idx < guides.length - 1 ? guides[idx + 1] : null;
  const initiallyRead = isGuideRead(guide.id);
  let manuallyUnmarked = false;

  container.innerHTML = '';
  const sec = el('section', 'sofos-screen sofos-scholar-screen');
  const detailEl = buildScholarGuideDetail(guide, {
    onBack,
    onReturn: returnTo ? () => goBack() : null,
    onPracticeObjective: (domId, objective) => navigate(
      'quiz-setup',
      objective ? { domains: [domId], objectives: [objective] } : { domains: [domId] }
    ),
    onPracticeDomain: (domId) => navigate('quiz-setup', { domains: [domId] }),
    isRead: initiallyRead,
    onToggleRead: (guideId) => {
      const res = toggleGuideRead(guideId);
      manuallyUnmarked = !res.read;
      return res.read;
    },
    onGuidedAnswered: (guideId) => {
      if (manuallyUnmarked) return false;
      markGuideRead(guideId);
      return true;
    },
    prevGuide,
    nextGuide,
    onOpenGuide,
  });
  sec.appendChild(detailEl);
  container.appendChild(sec);
  globalThis.scrollTo?.(0, 0);
  if (initiallyRead) return () => {};
  return observeScholarScrollRead(
    detailEl.querySelector('.scholar-read-sentinel'),
    guide.id,
    () => manuallyUnmarked,
    () => detailEl.markReadUi?.(),
  );
}

// Mount the searchable Scholar directory view into container.
function mountScholarDirectoryView(container, guides, filterState, onFilterChange, onOpenGuide) {
  container.innerHTML = '';
  const sec = el('section', 'sofos-screen sofos-scholar-screen');
  sec.appendChild(buildSubScreenBar('Learn', () => navigate('learn')));
  const head = el('div', 'page-head');
  head.append(
    el('p', 'label', 'SY0-801 Concept Guides'),
    el('h1', 'sofos-h1', 'Scholar Guides'),
    el('p', 'lede sofos-lead', 'Go in-depth on core concepts with diagrams and ungraded practice checks.'),
  );
  sec.appendChild(head);

  const barHost = el('div', '');
  const statusLine = el('p', 'status count sofos-muted', '');
  statusLine.setAttribute('role', 'status');
  const listHost = el('div', '');
  sec.append(barHost, statusLine, listHost);
  container.appendChild(sec);

  // Re-filter and render matching guides with current Read status badges.
  function sync(curFilter) {
    const readIds = new Set(loadScholarReadIds());
    const shown = filterScholarGuides(guides, curFilter);
    const readCount = guides.filter((g) => readIds.has(g.id)).length;
    statusLine.textContent = `${shown.length} of ${guides.length} guides shown · ${readCount} of ${guides.length} read`;
    listHost.innerHTML = '';
    listHost.appendChild(buildScholarList(shown, onOpenGuide, { readIds }));
  }

  barHost.appendChild(buildScholarToolbar(filterState, (next) => {
    onFilterChange(next);
    sync(next);
  }));
  sync(filterState);
  globalThis.scrollTo?.(0, 0);
}

/**
 * Render the Scholar Guides screen into container.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params: { guideId, domain, returnTo } }.
 * @returns {Promise<function(): void>} Cleanup callback disconnecting scroll/intersection observers.
 */
export async function renderScholarScreen(container, ctx = {}) {
  container.innerHTML = '';
  const guides = await loadAllScholarGuides(loadScholarShard);
  let filterState = { domain: ctx?.params?.domain || 'all', query: '' };
  let activeCleanup = null;

  // Disconnect any active scroll/intersection observer on guide switch or unmount.
  const clearObserver = () => {
    if (typeof activeCleanup === 'function') {
      activeCleanup();
      activeCleanup = null;
    }
  };

  // Display a single Scholar Guide with deferred read tracking.
  function showGuide(guide) {
    clearObserver();
    setState({ lastNonQuizRoute: { screen: 'scholar', params: { guideId: guide.id } } });
    activeCleanup = mountScholarGuideView(
      container, guides, guide, ctx?.params?.returnTo, showDirectory, showGuide,
    );
  }

  // Display the searchable Scholar guide directory.
  function showDirectory() {
    clearObserver();
    setState({ lastNonQuizRoute: { screen: 'scholar', params: {} } });
    mountScholarDirectoryView(container, guides, filterState, (next) => { filterState = next; }, showGuide);
  }

  const initial = ctx?.params?.guideId ? getGuideById(guides, ctx.params.guideId) : null;
  if (initial) showGuide(initial);
  else showDirectory();
  return clearObserver;
}

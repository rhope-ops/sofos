/**
 * Umbrella Scholar screen renderer for Sofos. Loads domain-sharded Scholar
 * guides, provides domain filtering and keyword search, and displays full
 * 6-part Umbrella Category Guides.
 */

import { el } from './setup-ui.mjs';
import { loadScholarShard } from './data-load.mjs';
import { loadAllScholarGuides, filterScholarGuides, getGuideById } from './scholar-data.mjs';
import { buildScholarList, buildScholarGuideDetail } from './scholar-ui.mjs';
import { navigate } from './nav.mjs';

// Render domain filter pills and keyword search bar for the Scholar directory.
function buildScholarToolbar(initialState, onChange) {
  const current = { domain: initialState.domain || 'all', query: initialState.query || '' };
  const bar = el('div', 'sofos-glossary-toolbar');
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'sofos-input';
  input.placeholder = 'Search Umbrella Category Guides...';
  input.value = current.query;
  input.setAttribute('aria-label', 'Search Umbrella Category Guides');
  input.addEventListener('input', () => {
    current.query = input.value;
    onChange({ ...current });
  });
  bar.appendChild(input);

  const pills = el('div', 'sofos-pill-row');
  const pillBtns = [];
  for (const id of ['all', '1', '2', '3', '4', '5']) {
    const label = id === 'all' ? 'All Domains' : `D${id}`;
    const btn = el('button', current.domain === id ? 'sofos-pill active' : 'sofos-pill', label);
    btn.type = 'button';
    btn.dataset.domain = id;
    btn.addEventListener('click', () => {
      current.domain = id;
      for (const pb of pillBtns) {
        pb.classList.toggle('active', pb.dataset.domain === id);
      }
      onChange({ ...current });
    });
    pillBtns.push(btn);
    pills.appendChild(btn);
  }
  bar.appendChild(pills);
  return bar;
}

/**
 * Render the Umbrella Scholar screen into container.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params: { guideId, domain } }.
 */
export async function renderScholarScreen(container, ctx = {}) {
  container.innerHTML = '';
  const guides = await loadAllScholarGuides(loadScholarShard);
  let filterState = { domain: ctx?.params?.domain || 'all', query: '' };

  // Display a single 6-part Umbrella Category Guide.
  function showGuide(guide) {
    container.innerHTML = '';
    const sec = el('section', 'sofos-screen sofos-scholar-screen');
    sec.appendChild(buildScholarGuideDetail(guide, {
      onBack: () => showDirectory(),
      onPracticeDomain: (domId) => navigate('quiz-setup', { domains: [domId] })
    }));
    container.appendChild(sec);
    globalThis.scrollTo?.(0, 0);
  }

  // Display the searchable Scholar guide directory.
  function showDirectory() {
    container.innerHTML = '';
    const sec = el('section', 'sofos-screen sofos-scholar-screen');
    sec.appendChild(el('h1', 'sofos-h1', 'Umbrella Scholar Guides'));
    sec.appendChild(el('p', 'sofos-lead', 'Concise topic guides with diagrams and ungraded practice checks.'));

    const barHost = el('div', '');
    const listHost = el('div', '');
    sec.appendChild(barHost);
    sec.appendChild(listHost);
    container.appendChild(sec);

    barHost.appendChild(buildScholarToolbar(filterState, (next) => {
      filterState = next;
      sync();
    }));

    // Re-filter and render matching guides.
    function sync() {
      listHost.innerHTML = '';
      listHost.appendChild(buildScholarList(filterScholarGuides(guides, filterState), showGuide));
    }

    sync();
    globalThis.scrollTo?.(0, 0);
  }

  const initial = ctx?.params?.guideId ? getGuideById(guides, ctx.params.guideId) : null;
  if (initial) {
    showGuide(initial);
  } else {
    showDirectory();
  }
}

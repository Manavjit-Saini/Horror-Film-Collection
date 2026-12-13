const AUTH0_CONFIG = {
  domain: 'dev-fh48cdzzcxqaqfmo.us.auth0.com',
  clientId: 'FpDnvSNdCvsFXA7qFQbqZ03PABtnlYou'
};

const DASHBOARD_FONT_FAMILY = "Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const CHART_PALETTE = [
  '#b83b43', // muted crimson
  '#c9974c', // warm ochre
  '#5b84a8', // slate blue
  '#85659c', // muted plum
  '#4b8b82', // muted teal
  '#9c5a6e', // dusty rose
  '#6c7582'  // cool slate
];

let auth0Client = null;
let currentUser = null;
let loadedEras = [];
let activeMoviesList = [];
let currentViewMode = 'era'; // 'era' | 'watchlist' | 'dashboard'
let ratingChartInstance = null;
let eraChartInstance = null;

function getUserId() {
  return currentUser?.sub || null;
}

function getUsername() {
  return currentUser?.name || currentUser?.nickname || currentUser?.email || 'Horror Fan';
}

function destroyCharts() {
  if (ratingChartInstance) {
    ratingChartInstance.destroy();
    ratingChartInstance = null;
  }
  if (eraChartInstance) {
    eraChartInstance.destroy();
    eraChartInstance = null;
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getPreferredRegion() {
  const lang = navigator.language || '';
  if (lang.toUpperCase().endsWith('-CA')) return 'CA';
  if (lang.toUpperCase().endsWith('-US')) return 'US';
  if (lang.toUpperCase().endsWith('-GB')) return 'GB';
  return 'CA';
}

function extractRegionProviders(providersPayload, region = getPreferredRegion()) {
  const results = providersPayload?.results || providersPayload || {};
  return results[region] || results.CA || results.US || null;
}

function renderProviderGroupHtml(label, list) {
  if (!Array.isArray(list) || list.length === 0) return '';

  const chips = list.slice(0, 6).map(provider => {
    const logoUrl = provider.logo_path
      ? `https://image.tmdb.org/t/p/w92${provider.logo_path}`
      : '';
    const safeName = escapeHtml(provider.provider_name || 'Provider');

    return `
      <span
        class="watch-provider-chip"
        title="${safeName}"
        style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 999px; background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(148, 163, 184, 0.22); font-size: 0.78rem; color: #e2e8f0; line-height: 1.2;"
      >
        ${logoUrl
          ? `<img src="${logoUrl}" alt="${safeName}" loading="lazy" style="width: 18px; height: 18px; border-radius: 4px; object-fit: cover; flex-shrink: 0;">`
          : ''}
        <span>${safeName}</span>
      </span>
    `;
  }).join('');

  return `
    <div class="watch-tier-row" style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px;">
      <span style="font-size: 0.76rem; font-weight: 600; color: #94a3b8; min-width: 66px;">${escapeHtml(label)}:</span>
      <div style="display: flex; flex-wrap: wrap; gap: 6px;">${chips}</div>
    </div>
  `;
}

function renderWhereToWatchHtml(watchData) {
  const regionData = extractRegionProviders(watchData);
  const streamList = regionData?.flatrate || [];
  const buyList = regionData?.buy || [];
  const hasAny = streamList.length > 0 || buyList.length > 0;

  const linkAttr = regionData?.link
    ? `<a href="${escapeHtml(regionData.link)}" target="_blank" rel="noopener noreferrer" style="font-size: 0.76rem; color: #94a3b8; text-decoration: underline;">TMDb</a>`
    : '';

  if (!hasAny) {
    return `
      <div
        id="where-to-watch-section"
        class="where-to-watch-box"
        style="margin: 12px 0 14px; padding: 10px 12px; border-radius: 8px; background: rgba(15, 23, 42, 0.55); border: 1px solid rgba(148, 163, 184, 0.16);"
      >
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
          <span style="font-size: 0.85rem; font-weight: 600; color: #f1f5f9;">Where to Watch</span>
          ${linkAttr}
        </div>
        <p style="margin: 5px 0 0; font-size: 0.8rem; color: #94a3b8;">No streaming or purchase availability listed on TMDb right now.</p>
      </div>
    `;
  }

  return `
    <div
      id="where-to-watch-section"
      class="where-to-watch-box"
      style="margin: 12px 0 14px; padding: 10px 12px; border-radius: 8px; background: rgba(15, 23, 42, 0.55); border: 1px solid rgba(148, 163, 184, 0.16);"
    >
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
        <span style="font-size: 0.85rem; font-weight: 600; color: #f1f5f9;">Where to Watch</span>
        ${linkAttr}
      </div>
      ${renderProviderGroupHtml('Stream', streamList)}
      ${renderProviderGroupHtml('Buy', buyList)}
    </div>
  `;
}

async function initAuth0() {
  const loadingEl = document.getElementById('auth-loading');
  const loggedOutEl = document.getElementById('logged-out-view');
  const loggedInEl = document.getElementById('logged-in-view');
  const userDisplayEl = document.getElementById('user-display');
  const loginBtn = document.getElementById('btn-login');
  const signupBtn = document.getElementById('btn-signup');
  const logoutBtn = document.getElementById('btn-logout');

  if (loginBtn) {
    loginBtn.addEventListener('click', async () => {
      if (!auth0Client) return;
      await auth0Client.loginWithRedirect({
        authorizationParams: {
          redirect_uri: window.location.origin
        }
      });
    });
  }

  if (signupBtn) {
    signupBtn.addEventListener('click', async () => {
      if (!auth0Client) return;
      await auth0Client.loginWithRedirect({
        authorizationParams: {
          redirect_uri: window.location.origin,
          screen_hint: 'signup'
        }
      });
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      if (!auth0Client) return;
      await auth0Client.logout({
        logoutParams: {
          returnTo: window.location.origin
        }
      });
    });
  }

  try {
    if (!window.auth0 || typeof window.auth0.createAuth0Client !== 'function') {
      throw new Error('Auth0 SPA SDK did not load.');
    }

    auth0Client = await window.auth0.createAuth0Client({
      domain: AUTH0_CONFIG.domain,
      clientId: AUTH0_CONFIG.clientId,
      cacheLocation: 'localstorage',
      useRefreshTokens: true,
      authorizationParams: {
        redirect_uri: window.location.origin
      }
    });

    const query = window.location.search;
    if (query.includes('code=') && query.includes('state=')) {
      await auth0Client.handleRedirectCallback();
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    const isAuthenticated = await auth0Client.isAuthenticated();
    currentUser = isAuthenticated ? await auth0Client.getUser() : null;

    if (loadingEl) loadingEl.classList.add('hidden');

    if (isAuthenticated && currentUser) {
      if (loggedOutEl) loggedOutEl.classList.add('hidden');
      if (loggedInEl) loggedInEl.classList.remove('hidden');
      if (userDisplayEl) userDisplayEl.textContent = `Signed in as ${getUsername()}`;
    } else {
      if (loggedInEl) loggedInEl.classList.add('hidden');
      if (loggedOutEl) loggedOutEl.classList.remove('hidden');
    }
  } catch (err) {
    console.error('Auth0 initialization error:', err);
    if (loadingEl) loadingEl.textContent = 'Auth unavailable';
    if (loggedOutEl) loggedOutEl.classList.remove('hidden');
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  setupModalEvents();
  await initAuth0();

  try {
    const res = await fetch('eras.json');
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);

    const rawText = await res.text();
    const cleanText = rawText.replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ');
    const eras = JSON.parse(cleanText);
    loadedEras = eras;

    initNav(eras);
    if (eras.length > 0) selectEra(eras[0]);
  } catch (err) {
    console.error('Failed to load eras.json:', err);
    const container = document.getElementById('movie-container');
    if (container) {
      container.innerHTML = `<p style="color: red; text-align: center;">Error loading eras data: ${err.message}</p>`;
    }
  }
});

// Populates the Eras dropdown menu and wires top-bar Eras / Watchlist / Stats Dashboard tabs
function initNav(eras) {
  const dropdownGroup = document.getElementById('eras-nav-group');
  const erasTabBtn = document.getElementById('tab-eras');
  const dropdownMenu = document.getElementById('eras-dropdown-menu');
  const watchlistTabBtn = document.getElementById('tab-watchlist');
  const dashboardTabBtn = document.getElementById('tab-dashboard');

  if (!erasTabBtn || !dropdownMenu) return;

  dropdownMenu.innerHTML = '';

  function closeDropdown() {
    dropdownMenu.classList.add('hidden');
    erasTabBtn.setAttribute('aria-expanded', 'false');
    if (dropdownGroup) dropdownGroup.classList.remove('open');
  }

  function openDropdown() {
    dropdownMenu.classList.remove('hidden');
    erasTabBtn.setAttribute('aria-expanded', 'true');
    if (dropdownGroup) dropdownGroup.classList.add('open');
  }

  function toggleDropdown() {
    if (dropdownMenu.classList.contains('hidden')) {
      openDropdown();
    } else {
      closeDropdown();
    }
  }

  function setPrimaryTab(mode) {
    currentViewMode = mode;
    [erasTabBtn, watchlistTabBtn, dashboardTabBtn].forEach(btn => {
      if (btn) btn.classList.remove('active');
    });
    if (mode === 'era' && erasTabBtn) erasTabBtn.classList.add('active');
    if (mode === 'watchlist' && watchlistTabBtn) watchlistTabBtn.classList.add('active');
    if (mode === 'dashboard' && dashboardTabBtn) dashboardTabBtn.classList.add('active');
  }

  let activeEraObj = eras[0] || null;
  const menuItems = [];

  eras.forEach((era, index) => {
    const itemBtn = document.createElement('button');
    itemBtn.type = 'button';
    itemBtn.className = 'era-dropdown-item';
    itemBtn.setAttribute('role', 'menuitem');
    itemBtn.textContent = era.title;
    itemBtn.setAttribute('data-era-id', era.id || index);
    if (index === 0) itemBtn.classList.add('active');

    itemBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      activeEraObj = era;
      menuItems.forEach(b => b.classList.remove('active'));
      itemBtn.classList.add('active');
      closeDropdown();
      destroyCharts();
      setPrimaryTab('era');
      selectEra(era);
    });

    dropdownMenu.appendChild(itemBtn);
    menuItems.push(itemBtn);
  });

  erasTabBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (currentViewMode !== 'era') {
      destroyCharts();
      setPrimaryTab('era');
      if (activeEraObj) selectEra(activeEraObj);
      openDropdown();
    } else {
      toggleDropdown();
    }
  });

  document.addEventListener('click', (e) => {
    if (dropdownGroup && !dropdownGroup.contains(e.target)) {
      closeDropdown();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeDropdown();
    }
  });

  if (watchlistTabBtn) {
    watchlistTabBtn.addEventListener('click', () => {
      closeDropdown();
      destroyCharts();
      setPrimaryTab('watchlist');
      fetchWatchlist();
    });
  }

  if (dashboardTabBtn) {
    dashboardTabBtn.addEventListener('click', () => {
      closeDropdown();
      setPrimaryTab('dashboard');
      renderStatsDashboard();
    });
  }

  setPrimaryTab('era');
}

// Handles selecting an era and fetching movie data
async function selectEra(era) {
  destroyCharts();
  const container = document.getElementById('movie-container');
  if (!container) return;

  container.innerHTML = `
    <div class="era-header era-hero-banner">
      <div class="era-hero-content">
        <h2>${escapeHtml(era.title)}</h2>
        ${era.thematicFocus ? `<p><strong>Thematic Focus:</strong> ${escapeHtml(era.thematicFocus)}</p>` : ''}
        <p><strong>Cultural Context:</strong> ${escapeHtml(era.culturalContext)}</p>
      </div>
      <div class="era-hero-visual" aria-hidden="true"></div>
    </div>
    <div class="grid"><p>Loading films...</p></div>
  `;

  try {
    let allMovieItems = [];
    if (era.subgenres && era.subgenres.length > 0) {
      allMovieItems = era.subgenres.flatMap(sg => sg.movies || []);
    } else if (era.featuredMovies) {
      allMovieItems = era.featuredMovies;
    }

    const moviePromises = allMovieItems.map(async (item) => {
      try {
        let fetchUrl = '/api/movies?';
        if (item.id) {
          fetchUrl += `id=${item.id}`;
        } else {
          fetchUrl += `title=${encodeURIComponent(item.title)}&year=${item.year}`;
        }

        const res = await fetch(fetchUrl);
        const data = await res.json();

        if (!data || data.success === false || !data.title) return null;
        return data;
      } catch (e) {
        console.error(`Failed to fetch ${item.title || item.id}:`, e);
        return null;
      }
    });

    const movies = (await Promise.all(moviePromises)).filter(Boolean);

    const heroMovie = movies.find(m => m.backdrop_path || m.poster_path);
    const heroImageUrl = heroMovie?.backdrop_path
      ? `https://image.tmdb.org/t/p/w1280${heroMovie.backdrop_path}`
      : heroMovie?.poster_path
        ? `https://image.tmdb.org/t/p/w780${heroMovie.poster_path}`
        : '';

    const bannerEl = container.querySelector('.era-hero-banner');
    const visualEl = container.querySelector('.era-hero-visual');
    if (bannerEl && visualEl && heroImageUrl) {
      visualEl.style.backgroundImage = `url("${heroImageUrl}")`;
      bannerEl.classList.add('has-era-backdrop');
    }

    renderMovies(movies);
  } catch (err) {
    console.error('Error fetching movies:', err);
    const grid = container.querySelector('.grid');
    if (grid) grid.innerHTML = '<p>Error loading movie data.</p>';
  }
}

// Fetches and displays the logged-in user's saved watchlist from MongoDB
async function fetchWatchlist() {
  destroyCharts();
  const container = document.getElementById('movie-container');
  if (!container) return;

  const userId = getUserId();
  if (!userId) {
    container.innerHTML = `
      <div class="era-header">
        <div class="era-hero-content">
          <h2>My Watchlist</h2>
          <p><strong>Sign in required:</strong> Log in with Auth0 to view and manage your personal watchlist.</p>
        </div>
      </div>
      <div class="grid"><p>Please click <strong>Sign In</strong> in the top bar to load your saved films.</p></div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="era-header">
      <div class="era-hero-content">
        <h2>My Watchlist</h2>
        <p><strong>Saved Films:</strong> Movies saved under <strong>${escapeHtml(getUsername())}</strong>.</p>
      </div>
    </div>
    <div class="grid"><p>Loading watchlist...</p></div>
  `;

  try {
    const res = await fetch(`/api/watchlist?userId=${encodeURIComponent(userId)}`);
    if (!res.ok) throw new Error('Failed to fetch watchlist');

    const movies = await res.json();
    renderMovies(movies);
  } catch (err) {
    console.error('Error loading watchlist:', err);
    const grid = container.querySelector('.grid');
    if (grid) grid.innerHTML = '<p>Error loading watchlist data.</p>';
  }
}

function getPieOptions(legendPosition = 'right') {
  return {
    responsive: true,
    maintainAspectRatio: false,
    layout: {
      padding: { top: 6, bottom: 6, left: 6, right: 10 }
    },
    plugins: {
      legend: {
        position: legendPosition,
        labels: {
          color: '#e6edf3',
          boxWidth: 14,
          boxHeight: 14,
          padding: 14,
          usePointStyle: true,
          pointStyle: 'circle',
          font: {
            family: DASHBOARD_FONT_FAMILY,
            size: 13,
            weight: '500'
          }
        }
      },
      tooltip: {
        backgroundColor: '#0d1117',
        titleColor: '#f8fafc',
        bodyColor: '#e2e8f0',
        borderColor: 'rgba(148, 163, 184, 0.25)',
        borderWidth: 1,
        padding: 10,
        titleFont: {
          family: DASHBOARD_FONT_FAMILY,
          size: 13,
          weight: '600'
        },
        bodyFont: {
          family: DASHBOARD_FONT_FAMILY,
          size: 13,
          weight: '500'
        }
      }
    }
  };
}

// Renders Chart.js pie visualizations from the current user's MongoDB watchlist
async function renderStatsDashboard() {
  destroyCharts();
  const container = document.getElementById('movie-container');
  if (!container) return;

  const userId = getUserId();
  if (!userId) {
    container.innerHTML = `
      <div class="era-header" style="font-family: ${DASHBOARD_FONT_FAMILY};">
        <div class="era-hero-content">
          <h2>Stats Dashboard</h2>
          <p><strong>Sign in required:</strong> Log in with Auth0 to see charts of your saved films, ratings, and era breakdown.</p>
        </div>
      </div>
      <div class="dashboard-empty" style="font-family: ${DASHBOARD_FONT_FAMILY};"><p>Please click <strong>Sign In</strong> in the top bar to view your dashboard.</p></div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="era-header" style="font-family: ${DASHBOARD_FONT_FAMILY};">
      <div class="era-hero-content">
        <h2>Stats Dashboard</h2>
        <p><strong>Personal Archive Analytics:</strong> Breakdown of your saved films, star ratings, and written reviews for <strong>${escapeHtml(getUsername())}</strong>.</p>
      </div>
    </div>
    <div class="dashboard-empty" style="font-family: ${DASHBOARD_FONT_FAMILY};"><p>Loading dashboard charts...</p></div>
  `;

  try {
    const res = await fetch(`/api/watchlist?userId=${encodeURIComponent(userId)}`);
    if (!res.ok) throw new Error('Failed to fetch watchlist for dashboard');

    const savedMovies = await res.json();

    if (!Array.isArray(savedMovies) || savedMovies.length === 0) {
      container.innerHTML = `
        <div class="era-header" style="font-family: ${DASHBOARD_FONT_FAMILY};">
          <div class="era-hero-content">
            <h2>Stats Dashboard</h2>
            <p><strong>Personal Archive Analytics:</strong> Breakdown of your saved films and ratings for <strong>${escapeHtml(getUsername())}</strong>.</p>
          </div>
        </div>
        <div class="dashboard-empty" style="font-family: ${DASHBOARD_FONT_FAMILY};">
          <p>No saved films yet. Add movies to your watchlist and rate or review them to populate your charts.</p>
        </div>
      `;
      return;
    }

    const totalSaved = savedMovies.length;
    const ratedMovies = savedMovies.filter(m => Number.isInteger(Number(m.userRating)) && Number(m.userRating) >= 1 && Number(m.userRating) <= 5);
    const reviewedMovies = savedMovies.filter(m => typeof m.reviewText === 'string' && m.reviewText.trim().length > 0);
    const avgStar = ratedMovies.length > 0
      ? (ratedMovies.reduce((sum, m) => sum + Number(m.userRating), 0) / ratedMovies.length).toFixed(1)
      : '—';

    const nonZeroRatingEntries = [1, 2, 3, 4, 5]
      .map(star => ({
        label: `${star} ★`,
        count: ratedMovies.filter(m => Number(m.userRating) === star).length
      }))
      .filter(item => item.count > 0);

    const hasRatings = nonZeroRatingEntries.length > 0;
    const ratingLabels = hasRatings ? nonZeroRatingEntries.map(item => item.label) : ['No Ratings Yet'];
    const ratingValues = hasRatings ? nonZeroRatingEntries.map(item => item.count) : [1];
    const ratingColors = hasRatings
      ? nonZeroRatingEntries.map((_, idx) => CHART_PALETTE[idx % CHART_PALETTE.length])
      : ['#334155'];

    const eraLabels = loadedEras.length > 0
      ? [...loadedEras.map(e => e.title), 'Other Eras']
      : ['1930s–1950s', '1960s–1970s', '1980s', '1990s', '2000s', '2010s–Present', 'Other Eras'];

    const eraCountsMap = new Map(eraLabels.map(label => [label, 0]));

    savedMovies.forEach(movie => {
      const releaseDateVal = movie.releaseDate || movie.release_date || '';
      const year = parseInt(releaseDateVal.split('-')[0], 10);

      let matchedEra = null;
      if (!Number.isNaN(year) && loadedEras.length > 0) {
        const eraIds = new Set();
        loadedEras.forEach(era => {
          const items = era.subgenres && era.subgenres.length > 0
            ? era.subgenres.flatMap(sg => sg.movies || [])
            : (era.featuredMovies || []);
          items.forEach(item => {
            if (item.id && Number(item.id) === Number(movie.tmdbId)) {
              eraIds.add(era.title);
            }
          });
        });

        if (eraIds.size === 1) {
          matchedEra = [...eraIds][0];
        } else if (eraIds.size > 1) {
          const matchByYear = loadedEras.find(era => {
            const items = era.subgenres && era.subgenres.length > 0
              ? era.subgenres.flatMap(sg => sg.movies || [])
              : (era.featuredMovies || []);
            return items.some(item => item.id && Number(item.id) === Number(movie.tmdbId) && Number(item.year) === year);
          });
          matchedEra = matchByYear ? matchByYear.title : [...eraIds][0];
        }
      }

      if (!matchedEra) {
        if (!Number.isNaN(year)) {
          if (year <= 1959) matchedEra = eraLabels.find(l => l.includes('1930') || l.includes('1950')) || 'Other Eras';
          else if (year <= 1979) matchedEra = eraLabels.find(l => l.includes('1960') || l.includes('1970')) || 'Other Eras';
          else if (year <= 1989) matchedEra = eraLabels.find(l => l.includes('1980')) || 'Other Eras';
          else if (year <= 1999) matchedEra = eraLabels.find(l => l.includes('1990')) || 'Other Eras';
          else if (year <= 2009) matchedEra = eraLabels.find(l => l.includes('2000')) || 'Other Eras';
          else matchedEra = eraLabels.find(l => l.includes('2010')) || 'Other Eras';
        } else {
          matchedEra = 'Other Eras';
        }
      }

      eraCountsMap.set(matchedEra, (eraCountsMap.get(matchedEra) || 0) + 1);
    });

    const nonZeroEraEntries = [...eraCountsMap.entries()].filter(([, count]) => count > 0);
    const chartEraLabels = nonZeroEraEntries.length > 0 ? nonZeroEraEntries.map(([label]) => label) : ['No Era Data'];
    const chartEraValues = nonZeroEraEntries.length > 0 ? nonZeroEraEntries.map(([, count]) => count) : [1];
    const chartEraColors = nonZeroEraEntries.length > 0
      ? nonZeroEraEntries.map((_, idx) => CHART_PALETTE[idx % CHART_PALETTE.length])
      : ['#334155'];

    container.innerHTML = `
      <div class="era-header" style="font-family: ${DASHBOARD_FONT_FAMILY}; letter-spacing: -0.01em;">
        <div class="era-hero-content">
          <h2 style="font-weight: 700; letter-spacing: -0.02em;">Stats Dashboard</h2>
          <p style="font-size: 0.98rem; line-height: 1.5; color: #cbd5e1;"><strong>Personal Archive Analytics:</strong> Breakdown of your saved films, star ratings, and written reviews for <strong>${escapeHtml(getUsername())}</strong>.</p>
        </div>
      </div>

      <div class="dashboard-kpis" style="font-family: ${DASHBOARD_FONT_FAMILY};">
        <div class="kpi-card">
          <span class="kpi-value" style="font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.02em;">${totalSaved}</span>
          <span class="kpi-label" style="font-size: 0.85rem; font-weight: 500; letter-spacing: 0.02em;">Saved Films</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-value" style="font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.02em;">${ratedMovies.length}</span>
          <span class="kpi-label" style="font-size: 0.85rem; font-weight: 500; letter-spacing: 0.02em;">Rated Films</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-value" style="font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.02em;">${reviewedMovies.length}</span>
          <span class="kpi-label" style="font-size: 0.85rem; font-weight: 500; letter-spacing: 0.02em;">Written Reviews</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-value" style="font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.02em;">${avgStar}${avgStar !== '—' ? ' ★' : ''}</span>
          <span class="kpi-label" style="font-size: 0.85rem; font-weight: 500; letter-spacing: 0.02em;">Avg Star Rating</span>
        </div>
      </div>

      <div class="dashboard-charts-grid" style="font-family: ${DASHBOARD_FONT_FAMILY};">
        <div class="chart-card">
          <h3 style="font-size: 1.05rem; font-weight: 600; letter-spacing: -0.01em; margin-bottom: 14px;">Star Rating Breakdown</h3>
          <div class="chart-canvas-wrap">
            <canvas id="ratings-chart"></canvas>
          </div>
        </div>

        <div class="chart-card">
          <h3 style="font-size: 1.05rem; font-weight: 600; letter-spacing: -0.01em; margin-bottom: 14px;">Saved Films by Era</h3>
          <div class="chart-canvas-wrap">
            <canvas id="eras-chart"></canvas>
          </div>
        </div>
      </div>
    `;

    if (!window.Chart) {
      throw new Error('Chart.js did not load.');
    }

    const ratingsCtx = document.getElementById('ratings-chart').getContext('2d');
    ratingChartInstance = new window.Chart(ratingsCtx, {
      type: 'pie',
      data: {
        labels: ratingLabels,
        datasets: [{
          label: 'Films Rated',
          data: ratingValues,
          backgroundColor: ratingColors,
          borderWidth: 0
        }]
      },
      options: getPieOptions('right')
    });

    const erasCtx = document.getElementById('eras-chart').getContext('2d');
    eraChartInstance = new window.Chart(erasCtx, {
      type: 'pie',
      data: {
        labels: chartEraLabels,
        datasets: [{
          label: 'Saved Films',
          data: chartEraValues,
          backgroundColor: chartEraColors,
          borderWidth: 0
        }]
      },
      options: getPieOptions('right')
    });
  } catch (err) {
    console.error('Error rendering stats dashboard:', err);
    container.innerHTML = `
      <div class="era-header" style="font-family: ${DASHBOARD_FONT_FAMILY};">
        <div class="era-hero-content">
          <h2>Stats Dashboard</h2>
          <p>Error loading dashboard analytics.</p>
        </div>
      </div>
      <div class="dashboard-empty" style="font-family: ${DASHBOARD_FONT_FAMILY};"><p>${escapeHtml(err.message)}</p></div>
    `;
  }
}

// Renders the movies array into HTML cards
function renderMovies(movies) {
  activeMoviesList = movies;
  const grid = document.querySelector('#movie-container .grid');
  if (!grid) return;

  if (movies.length === 0) {
    grid.innerHTML = '<p>No films found.</p>';
    return;
  }

  grid.innerHTML = movies.map((movie, index) => {
    const posterPathVal = movie.poster_path || movie.posterPath;
    const posterUrl = posterPathVal
      ? `https://image.tmdb.org/t/p/w500${posterPathVal}`
      : 'https://via.placeholder.com/500x750?text=No+Poster';

    const releaseDateVal = movie.release_date || movie.releaseDate;
    const year = releaseDateVal ? releaseDateVal.split('-')[0] : 'N/A';
    const userRatingBadge = movie.userRating
      ? `<p class="user-rating-badge">Your Rating: ${'★'.repeat(movie.userRating)}${'☆'.repeat(5 - movie.userRating)}</p>`
      : '';

    return `
      <div class="movie-card" data-index="${index}" style="cursor: pointer;">
        <img src="${posterUrl}" alt="${escapeHtml(movie.title)}" loading="lazy">
        <div class="movie-info">
          <h3>${escapeHtml(movie.title)}</h3>
          <p>${escapeHtml(year)}</p>
          ${userRatingBadge}
        </div>
      </div>
    `;
  }).join('');

  document.querySelectorAll('.movie-card').forEach(card => {
    card.addEventListener('click', () => {
      const idx = card.getAttribute('data-index');
      openMovieModal(activeMoviesList[idx]);
    });
  });
}

function renderStarRatingHtml(currentRating) {
  const starsHtml = [1, 2, 3, 4, 5].map(star => {
    const filled = Number(currentRating) >= star;
    return `
      <button
        type="button"
        class="star-rating-btn"
        data-star="${star}"
        aria-label="Rate ${star} out of 5 stars"
        style="color: ${filled ? '#f5b942' : '#556070'};"
      >
        ${filled ? '★' : '☆'}
      </button>
    `;
  }).join('');

  const clearBtnHtml = currentRating
    ? `<button type="button" id="clear-star-rating-btn" class="clear-rating-btn">Clear</button>`
    : '';

  return `
    <div id="star-rating-widget" class="star-rating-row">
      <span class="star-rating-label"><strong>Rating:</strong></span>
      <div class="star-buttons-group">${starsHtml}</div>
      ${clearBtnHtml}
    </div>
  `;
}

function renderWatchlistBtnHtml(isSaved) {
  if (!isSaved) {
    return `
      <button
        id="watchlist-toggle-btn"
        type="button"
        class="watchlist-action-btn"
      >
        ⭐ Add to Watchlist
      </button>
    `;
  }

  return `
    <button
      id="watchlist-toggle-btn"
      type="button"
      class="watchlist-action-btn added"
      title="Click to remove from watchlist"
    >
      ✓ In Your Watchlist
    </button>
  `;
}

function renderReviewEditorHtml(currentReview) {
  return `
    <div id="review-section" class="review-section">
      <label for="movie-review-input" class="review-label"><strong>Your Review</strong></label>
      <textarea
        id="movie-review-input"
        class="review-textarea"
        rows="3"
        maxlength="1000"
        placeholder="Write your thoughts on this horror film..."
      >${escapeHtml(currentReview || '')}</textarea>
      <div class="review-actions-row">
        <button id="save-review-btn" type="button" class="save-review-btn">Save Review</button>
        <span id="review-status-msg" class="review-status-msg"></span>
      </div>
    </div>
  `;
}

// Opens the detail modal overlay
async function openMovieModal(movie) {
  const modal = document.getElementById('movie-modal');
  const modalBody = document.getElementById('modal-body');
  if (!modal || !modalBody || !movie) return;

  let fullMovie = { ...movie };
  const movieId = fullMovie.id || fullMovie.tmdbId;
  const releaseDateVal = fullMovie.release_date || fullMovie.releaseDate;
  const year = releaseDateVal ? releaseDateVal.split('-')[0] : '';

  if (!fullMovie.overview || !fullMovie.credits) {
    try {
      const query = movieId
        ? `id=${encodeURIComponent(movieId)}`
        : `title=${encodeURIComponent(fullMovie.title)}&year=${encodeURIComponent(year)}`;
      const detailRes = await fetch(`/api/movies?${query}`);
      if (detailRes.ok) {
        const detailData = await detailRes.json();
        fullMovie = {
          ...detailData,
          ...fullMovie,
          overview: fullMovie.overview || detailData.overview,
          vote_average: fullMovie.vote_average ?? detailData.vote_average,
          runtime: fullMovie.runtime ?? detailData.runtime,
          credits: fullMovie.credits || detailData.credits,
          'watch/providers': fullMovie['watch/providers'] || detailData['watch/providers'],
          watchProviders: fullMovie.watchProviders || detailData.watchProviders
        };
      }
    } catch (err) {
      console.error('Error hydrating movie details:', err);
    }
  }

  let watchProvidersData = fullMovie['watch/providers'] || fullMovie.watchProviders || null;
  const resolvedId = Number(fullMovie.id || fullMovie.tmdbId);

  if (!watchProvidersData && resolvedId) {
    try {
      const wpRes = await fetch(`/api/movies?id=${encodeURIComponent(resolvedId)}&providers=true`);
      if (wpRes.ok) {
        const wpJson = await wpRes.json();
        watchProvidersData = wpJson['watch/providers'] || wpJson.watchProviders || wpJson.results || null;
      }
    } catch (err) {
      console.error('Error fetching watch providers:', err);
    }
  }

  const posterPathVal = fullMovie.poster_path || fullMovie.posterPath;
  const posterUrl = posterPathVal
    ? `https://image.tmdb.org/t/p/w500${posterPathVal}`
    : 'https://via.placeholder.com/500x750?text=No+Poster';

  const finalReleaseDate = fullMovie.release_date || fullMovie.releaseDate;
  const displayYear = finalReleaseDate ? finalReleaseDate.split('-')[0] : 'N/A';
  const rating = fullMovie.vote_average ? `${fullMovie.vote_average.toFixed(1)} / 10` : 'N/A';
  const overview = fullMovie.overview || 'No overview available for this title.';

  let runtimeFormatted = '';
  if (fullMovie.runtime) {
    const hours = Math.floor(fullMovie.runtime / 60);
    const mins = fullMovie.runtime % 60;
    runtimeFormatted = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  }

  let directorName = 'N/A';
  if (fullMovie.credits && fullMovie.credits.crew) {
    const director = fullMovie.credits.crew.find(person => person.job === 'Director');
    if (director) directorName = director.name;
  }

  let castNames = 'N/A';
  if (fullMovie.credits && fullMovie.credits.cast) {
    castNames = fullMovie.credits.cast.slice(0, 3).map(actor => actor.name).join(', ');
  }

  const userId = getUserId();

  let savedRecord = null;
  if (userId) {
    try {
      const res = await fetch(`/api/watchlist?userId=${encodeURIComponent(userId)}`);
      if (res.ok) {
        const savedList = await res.json();
        savedRecord = savedList.find(m => Number(m.tmdbId) === resolvedId) || null;
      }
    } catch (err) {
      console.error('Error checking watchlist status:', err);
    }
  }

  let isAlreadySaved = Boolean(savedRecord);
  let currentRating = savedRecord?.userRating ?? fullMovie.userRating ?? null;
  let currentReview = savedRecord?.reviewText ?? fullMovie.reviewText ?? '';

  modalBody.innerHTML = `
    <img class="modal-poster" src="${posterUrl}" alt="${escapeHtml(fullMovie.title)}">
    <div class="modal-details">
      <h2>${escapeHtml(fullMovie.title)} (${displayYear})</h2>

      <div class="modal-meta-row">
        <span class="modal-rating">★ ${rating}</span>
        ${runtimeFormatted ? `<span>• ${runtimeFormatted}</span>` : ''}
        <span>• Horror</span>
      </div>

      <p class="modal-overview">${escapeHtml(overview)}</p>

      <div class="modal-crew-info">
        <p><strong>Director:</strong> ${escapeHtml(directorName)}</p>
        <p><strong>Cast:</strong> ${escapeHtml(castNames)}</p>
      </div>

      ${renderWhereToWatchHtml(watchProvidersData)}

      <div id="modal-user-actions"></div>
    </div>
  `;

  modal.classList.remove('hidden');

  function refreshActiveView() {
    if (currentViewMode === 'watchlist') {
      fetchWatchlist();
    } else if (currentViewMode === 'dashboard') {
      renderStatsDashboard();
    }
  }

  function renderAndBindActions(statusMessage = '') {
    const actionsBox = document.getElementById('modal-user-actions');
    if (!actionsBox) return;

    const activeUserId = getUserId();
    if (!activeUserId) {
      actionsBox.innerHTML = `
        <p class="modal-auth-prompt">
          Log in with Auth0 to save films, rate them, and write reviews.
        </p>
      `;
      return;
    }

    actionsBox.innerHTML = `
      ${isAlreadySaved ? renderStarRatingHtml(currentRating) : ''}
      ${isAlreadySaved ? renderReviewEditorHtml(currentReview) : ''}
      ${renderWatchlistBtnHtml(isAlreadySaved)}
    `;

    const statusEl = document.getElementById('review-status-msg');
    if (statusEl && statusMessage) {
      statusEl.textContent = statusMessage;
    }

    const toggleBtn = document.getElementById('watchlist-toggle-btn');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', async () => {
        toggleBtn.disabled = true;

        if (!isAlreadySaved) {
          toggleBtn.classList.add('clicked');
          try {
            const response = await fetch('/api/watchlist', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                userId: activeUserId,
                username: getUsername(),
                tmdbId: resolvedId,
                title: fullMovie.title,
                posterPath: posterPathVal,
                releaseDate: finalReleaseDate,
                overview: fullMovie.overview || ''
              })
            });

            if (response.ok) {
              const data = await response.json();
              isAlreadySaved = true;
              currentRating = data.movie?.userRating ?? null;
              currentReview = data.movie?.reviewText ?? '';
              renderAndBindActions();
              refreshActiveView();
            } else {
              alert('Failed to save movie.');
              toggleBtn.classList.remove('clicked');
              toggleBtn.disabled = false;
            }
          } catch (err) {
            console.error('Error saving movie:', err);
            toggleBtn.classList.remove('clicked');
            toggleBtn.disabled = false;
          }
        } else {
          try {
            const res = await fetch(
              `/api/watchlist?tmdbId=${encodeURIComponent(resolvedId)}&userId=${encodeURIComponent(activeUserId)}`,
              { method: 'DELETE' }
            );

            if (!res.ok) throw new Error('Failed to remove movie');

            isAlreadySaved = false;
            currentRating = null;
            currentReview = '';
            fullMovie.userRating = null;
            fullMovie.reviewText = '';
            renderAndBindActions();
            refreshActiveView();
          } catch (err) {
            console.error('Error removing movie:', err);
            toggleBtn.disabled = false;
            alert('Failed to remove movie from watchlist.');
          }
        }
      });
    }

    async function saveStarRating(newStar) {
      try {
        const res = await fetch('/api/watchlist', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: activeUserId,
            tmdbId: resolvedId,
            userRating: newStar
          })
        });

        if (!res.ok) throw new Error('Failed to update star rating');
        const data = await res.json();
        currentRating = data.movie?.userRating ?? null;
        fullMovie.userRating = currentRating;
        renderAndBindActions('Rating saved');
        refreshActiveView();
      } catch (err) {
        console.error('Error saving star rating:', err);
      }
    }

    document.querySelectorAll('.star-rating-btn').forEach(starBtn => {
      starBtn.addEventListener('click', async () => {
        const clickedStar = Number(starBtn.getAttribute('data-star'));
        const nextRating = currentRating === clickedStar ? null : clickedStar;
        await saveStarRating(nextRating);
      });
    });

    const clearStarBtn = document.getElementById('clear-star-rating-btn');
    if (clearStarBtn) {
      clearStarBtn.addEventListener('click', async () => {
        await saveStarRating(null);
      });
    }

    const saveReviewBtn = document.getElementById('save-review-btn');
    const reviewInput = document.getElementById('movie-review-input');
    if (saveReviewBtn && reviewInput) {
      saveReviewBtn.addEventListener('click', async () => {
        saveReviewBtn.disabled = true;
        try {
          const res = await fetch('/api/watchlist', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: activeUserId,
              tmdbId: resolvedId,
              reviewText: reviewInput.value
            })
          });

          if (!res.ok) throw new Error('Failed to save review');
          const data = await res.json();
          currentReview = data.movie?.reviewText ?? '';
          fullMovie.reviewText = currentReview;
          renderAndBindActions('Review saved');
          refreshActiveView();
        } catch (err) {
          console.error('Error saving review:', err);
          if (statusEl) statusEl.textContent = 'Error saving review';
        } finally {
          saveReviewBtn.disabled = false;
        }
      });
    }
  }

  renderAndBindActions();
}

function setupModalEvents() {
  const modal = document.getElementById('movie-modal');
  const closeBtn = document.getElementById('modal-close');

  if (closeBtn && modal) {
    closeBtn.addEventListener('click', () => modal.classList.add('hidden'));
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  }
}

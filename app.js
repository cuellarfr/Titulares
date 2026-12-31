// app.js

// The newspapers are listed in netlify/functions/feeds.mjs
const FEEDS_URL = '/api/feeds';

let currentFilter = 'all';
let headlines = [];   // the last headlines we got, even if the page doesn't show them yet
let shownLinks = null; // the links on the page, or null if there are no headlines on it
let fetching = false;
const CACHE_DURATION = 10 * 60 * 1000; // 10 minutes in milliseconds
const AUTO_REFRESH_INTERVAL = 15 * 60 * 1000; // 15 minutes in milliseconds
const FETCH_TIMEOUT = 15000; // 15 seconds in milliseconds
const MAX_STALE_AGE = 24 * 60 * 60 * 1000; // how long a feed's last good copy can stand in for it

// Storage can be blocked or full. The page works without it.
function readStorage(key) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeStorage(key, value) {
    try {
        localStorage.setItem(key, value);
    } catch (e) {
        console.warn('Could not save', key, e);
    }
}

// Format relative time (e.g., "2 hours ago")
function getRelativeTime(timestamp) {
    const now = new Date();
    const date = new Date(timestamp);
    const diff = now - date;

    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return 'justo ahora';
    if (minutes < 60) return `hace ${minutes}m`;
    if (hours < 24) return `hace ${hours}h`;
    return `hace ${days}d`;
}

// Check if cache is valid
function isCacheValid() {
    const cacheTime = readStorage('headlinesCacheTime');
    if (!cacheTime) return false;

    const now = Date.now();
    return (now - parseInt(cacheTime)) < CACHE_DURATION;
}

// Load headlines from cache
function loadFromCache() {
    const cachedData = readStorage('headlinesCache');
    if (!cachedData) return null;

    try {
        return JSON.parse(cachedData);
    } catch (e) {
        console.error('Error parsing cache:', e);
        return null;
    }
}

// Save headlines to cache
function saveToCache(headlines) {
    writeStorage('headlinesCache', JSON.stringify(headlines));
    writeStorage('headlinesCacheTime', Date.now().toString());
}

function getLinks(headlinesData) {
    return headlinesData.flatMap(({ items }) => items.map(({ link }) => link));
}

// The bar at the bottom: what happened, and a button to act on it
function showUpdate(text, buttonLabel, onClick) {
    const button = document.getElementById('updates-button');
    const hadFocus = document.activeElement === button;

    document.getElementById('updates-text').textContent = text;
    document.getElementById('updates').classList.toggle('shown', text !== '');
    button.hidden = !buttonLabel;
    button.textContent = buttonLabel || '';
    button.onclick = onClick || null;

    // The button is gone: leave the focus somewhere useful, without moving the page
    if (hadFocus && button.hidden) focusHeadlines();
}

function focusHeadlines() {
    document.getElementById('headlines').focus({ preventScroll: true });
}

// Show new headlines when the reader asks for them, from the top
function showLatest() {
    displayHeadlines(headlines);
    showUpdate('');
    focusHeadlines();
    window.scrollTo(0, 0);
}

// When the headlines on the page are from, such as "14:32" or "30 dic, 22:10"
function getUpdateTime(headlinesData) {
    const date = new Date(Math.max(...headlinesData.map(({ fetchedAt }) => fetchedAt || 0)));
    const options = { hour: '2-digit', minute: '2-digit' };
    if (date.toDateString() !== new Date().toDateString()) {
        options.day = 'numeric';
        options.month = 'short';
    }
    return date.toLocaleString('es-ES', options);
}

// Display headlines from data
function displayHeadlines(headlinesData) {
    shownLinks = headlinesData.length > 0 ? new Set(getLinks(headlinesData)) : null;

    const headlinesContainer = document.getElementById('headlines');
    const filtersContainer = document.getElementById('filters');

    // Clear existing content
    headlinesContainer.innerHTML = '';

    // Clear existing filter buttons (except "All")
    const filterButtons = filtersContainer.querySelectorAll('.filter-btn:not([data-source="all"])');
    filterButtons.forEach(btn => btn.remove());

    // Say which sources are missing
    const missing = headlinesData.filter(({ items }) => items.length === 0);
    if (missing.length > 0) {
        const notice = document.createElement('p');
        notice.className = 'notice';
        notice.setAttribute('role', 'status');
        notice.textContent = `Ahora no se puede cargar: ${missing.map(({ feed }) => feed.name).join(', ')}. Se volverá a intentar en unos minutos.`;
        headlinesContainer.appendChild(notice);
    }

    // Create filter buttons and display headlines
    const sourcesAdded = new Set();

    headlinesData.forEach(({ feed, items }) => {
        if (items.length === 0) return;

        // Create filter button for this source (only once per source)
        if (!sourcesAdded.has(feed.name)) {
            const filterBtn = document.createElement('button');
            filterBtn.className = 'button filter-btn';
            filterBtn.type = 'button';
            filterBtn.textContent = feed.name;
            filterBtn.dataset.source = feed.name;
            filterBtn.addEventListener('click', () => filterBySource(feed.name));
            filtersContainer.appendChild(filterBtn);
            sourcesAdded.add(feed.name);
        }

        // Display headlines
        items.forEach(item => {
            const headlineDiv = document.createElement('div');
            headlineDiv.className = 'headline';
            headlineDiv.dataset.source = feed.name;

            // Source tag
            const sourceTag = document.createElement('span');
            sourceTag.className = 'source-tag';
            sourceTag.textContent = feed.name;

            // Headline link
            const link = document.createElement('a');
            link.href = item.link;
            link.textContent = item.title;
            link.target = '_blank';

            // Timestamp
            const timestamp = document.createElement('span');
            timestamp.className = 'timestamp';
            timestamp.dataset.date = item.pubDate;
            timestamp.textContent = getRelativeTime(item.pubDate);

            headlineDiv.appendChild(sourceTag);
            headlineDiv.appendChild(link);
            headlineDiv.appendChild(timestamp);
            headlinesContainer.appendChild(headlineDiv);
        });
    });

    // Keep the chosen source after a refresh, unless it failed to load this time
    filterBySource(sourcesAdded.has(currentFilter) ? currentFilter : 'all');
}

// Headlines can stay on the page for hours, so keep their times right
function updateTimestamps() {
    document.querySelectorAll('.timestamp').forEach(timestamp => {
        timestamp.textContent = getRelativeTime(timestamp.dataset.date);
    });
}

// Fetch every feed at once. A feed that failed comes with no items.
async function fetchFeeds() {
    try {
        const response = await fetch(FEEDS_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const results = await response.json();
        return results.map(result => ({ ...result, fetchedAt: Date.now() }));
    } catch (error) {
        console.error('Error fetching headlines:', error);
        return null;
    }
}

// With headlines on the page, a refresh never replaces them by itself: someone
// may be reading. asked = the reader pressed a button to get them.
async function fetchHeadlines({ useCache = true, asked = false } = {}) {
    if (fetching) return;

    // Check cache first and display immediately if available
    if (useCache && isCacheValid()) {
        const cachedData = loadFromCache();
        if (cachedData) {
            headlines = cachedData;
            displayHeadlines(headlines);
            return;
        }
    }

    fetching = true;
    const headlinesContainer = document.getElementById('headlines');
    if (shownLinks === null) {
        headlinesContainer.innerHTML = '<div class="loading" role="status"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>Cargando noticias...</div>';
    } else if (asked) {
        document.getElementById('updates-text').textContent = 'Actualizando...';
    }

    const results = await fetchFeeds();
    fetching = false;

    // Where a feed failed, use its last good copy if it isn't too old
    const previous = headlines.length > 0 ? headlines : loadFromCache() || [];
    const lastGood = previous.filter(({ items, fetchedAt }) =>
        items.length > 0 && Date.now() - fetchedAt < MAX_STALE_AGE
    );

    if (!results) {
        showFailure(lastGood);
        return;
    }

    headlines = results.map(result => result.items.length > 0
        ? result
        : lastGood.find(({ feed }) => feed.name === result.feed.name) || result);
    saveToCache(headlines); // only after a good answer, so an old copy never counts as new

    if (shownLinks === null) {
        displayHeadlines(headlines);
        showUpdate('');
    } else if (getLinks(headlines).every(link => shownLinks.has(link))) {
        showUpdate('');
    } else if (asked) {
        showLatest();
    } else {
        showUpdate('Hay titulares nuevos.', 'Mostrar', showLatest);
    }
}

// The refresh failed: keep the headlines we have and say when they're from
function showFailure(lastGood) {
    const retry = () => fetchHeadlines({ useCache: false, asked: true });

    if (shownLinks === null && lastGood.length > 0) {
        headlines = lastGood;
        displayHeadlines(headlines);
    }

    if (shownLinks !== null) {
        showUpdate(`No se pudo actualizar. Noticias de: ${getUpdateTime(headlines)}.`, 'Reintentar', retry);
        return;
    }

    const headlinesContainer = document.getElementById('headlines');
    headlinesContainer.innerHTML = '<div class="error" role="alert">No se pudieron cargar las noticias. Volveremos a intentarlo en unos minutos.</div>';
    const button = document.createElement('button');
    button.className = 'button retry';
    button.type = 'button';
    button.textContent = 'Reintentar ahora';
    button.addEventListener('click', () => {
        focusHeadlines(); // this button is about to disappear
        retry();
    });
    headlinesContainer.appendChild(button);
}

function filterBySource(source) {
    currentFilter = source;

    // Update active button
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.setAttribute('aria-pressed', String(btn.dataset.source === source));
    });

    // Show/hide headlines
    document.querySelectorAll('.headline').forEach(headline => {
        if (source === 'all' || headline.dataset.source === source) {
            headline.classList.remove('hidden');
        } else {
            headline.classList.add('hidden');
        }
    });
}

// Initialize the "All" button
function initAllButton() {
    const allButton = document.querySelector('[data-source="all"]');
    if (allButton) {
        allButton.addEventListener('click', () => filterBySource('all'));
    }
}

// Dark mode toggle. A script in each page's <head> sets the first theme, and
// the button's label and icon follow data-theme in style.css.
function initDarkMode() {
    const root = document.documentElement;

    // theme-color paints the bar around the installed app
    function setTheme(dark) {
        root.dataset.theme = dark ? 'dark' : 'light';
        document.querySelector('meta[name="theme-color"]').content = dark ? '#100f0f' : '#fffcf0';
    }

    document.getElementById('dark-mode-toggle').addEventListener('click', () => {
        const goingDark = root.dataset.theme !== 'dark';
        setTheme(goingDark);
        writeStorage('darkMode', goingDark ? 'enabled' : 'disabled');
    });

    // Follow the system only if the user hasn't chosen a theme
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
        if (!readStorage('darkMode')) {
            setTheme(e.matches);
        }
    });
}

// Auto-refresh functionality
function initAutoRefresh() {
    setInterval(() => {
        fetchHeadlines({ useCache: false });
    }, AUTO_REFRESH_INTERVAL);
    setInterval(updateTimestamps, 60 * 1000);
}

// Initialize everything
initDarkMode();

// The About page has no headlines
if (document.getElementById('headlines')) {
    initAllButton();
    fetchHeadlines();
    initAutoRefresh();
}

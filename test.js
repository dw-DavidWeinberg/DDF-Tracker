const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

const root = path.join(__dirname);
const seriesPath = path.join(root, 'data/series.json');

const data = JSON.parse(fs.readFileSync(seriesPath, 'utf8'));

assert(Array.isArray(data.series), 'series must be an array');
assert.deepStrictEqual(
    data.series.map(function(series) { return series.key; }).sort(),
    Object.keys(data.titles).sort(),
    'series and title catalogs must have matching keys'
);
assert.deepStrictEqual(
    data.categories.map(function(category) { return category.key; }),
    ['books', 'audio', 'graphic', 'games', 'movies']
);
data.series.forEach(function(series) {
    assert.ok(data.categories.some(function(category) { return category.key === series.category; }));
    const expectedMediaType = {audio: 'audio', games: 'game', movies: 'movie'}[series.category];
    if (expectedMediaType) assert.equal(series.mediaType, expectedMediaType);
    const titles = data.titles[series.key];
    assert.ok(titles, `missing titles for ${series.key}`);
    assert.strictEqual(
        Object.keys(titles).length,
        series.count,
        `title count mismatch for ${series.key}`
    );
    Object.keys(titles).forEach(function(key) {
        assert.match(key, /^(?:[1-9][0-9]*|(?=.*[a-z])[a-z0-9]+(?:-[a-z0-9]+)*)$/);
    });
    if (series.key === 'kidsaudiospecials') {
        assert.ok(Object.keys(titles).every(key => !/^\d+$/.test(key)));
        const index = JSON.parse(fs.readFileSync(path.join(root, 'data', series.key, 'index.json'), 'utf8'));
        assert.ok(Object.values(index.episodes).every(episode => episode.nummer == null));
    }
    const tmdbIds = Object.entries(series.tmdbIds || {});
    if (tmdbIds.length) {
        const index = JSON.parse(fs.readFileSync(path.join(root, 'data', series.key, 'index.json'), 'utf8'));
        tmdbIds.forEach(function([key, id]) {
            assert.ok(Object.hasOwn(titles, key));
            assert.ok(Number.isSafeInteger(id) && id > 0);
            const movie = index.episodes[key];
            assert.strictEqual(movie.ids.tmdb, id);
            assert.strictEqual(movie.links.tmdb, 'https://www.themoviedb.org/movie/' + id);
            const file = path.join(root, 'data', series.key, key + '.json');
            assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), movie);
        });
    }
});

[
    'index.html',
    'css/style.css',
    'js/app.js',
    'js/storage.js',
    'js/theme.js',
    'manifest.json'
].forEach(function(file) {
    assert.ok(
        fs.existsSync(path.join(root, file)),
        `missing required file ${file}`
    );
});

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
for (const size of [192, 512]) {
    const icon = manifest.icons.find(icon => icon.sizes === size + 'x' + size);
    assert.ok(icon, 'missing install icon for ' + size);
    assert.equal(icon.type, 'image/png');
    const png = fs.readFileSync(path.join(root, icon.src));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.subarray(12, 16).toString(), 'IHDR');
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
}

async function testTracker() {
    const stored = new Map([
        ['ddd-v1', 'null'],
        ['ddd-v1-heard', '{"mainaudio:1":true,"kidsaudio:adventskalender":true}'],
        ['ddd-v1-owned', '{"kidsaudio:adventskalender":true,"moderngames:2":true}'],
        ['ddd-v1-played', '{"games:14":true}'],
        ['ddd-visible-series', '{"moderngames":true}'],
        ['ddd-theme-mode', '1']
    ]);
    const requests = [];
    const images = [];
    const notices = [];
    const elements = {};
    let activeElement;
    let failWrite = false;
    let reloaded = false;
    let categoryTimeout;
    let confirmed = true;

    function element() {
        return {
            children: [], events: {}, attrs: {}, parts: {}, style: {}, isConnected: true,
            classList: {add() {}, remove() {}, toggle() {}},
            get firstElementChild() { return this.children[0]; },
            get innerHTML() { return this.html || ''; },
            set innerHTML(html) { this.html = html; this.children = []; this.parts = {}; },
            contains(child) { return this.children.includes(child); },
            appendChild(child) { this.children.push(child); },
            replaceChildren(...children) { this.children = children; },
            setAttribute(key, value) { this.attrs[key] = value; },
            removeAttribute(key) { delete this[key]; },
            addEventListener(type, cb) { this.events[type] = cb; },
            querySelector(selector) { return this.parts[selector] ||= element(); },
            querySelectorAll() { return []; },
            focus() { activeElement = this; },
            showModal() { this.open = true; },
            close() { this.open = false; this.events.close.call(this); }
        };
    }

    class FixedDate extends Date {
        constructor(...args) {
            super(...(args.length ? args : [2026, 11, 6, 12]));
        }
    }

    const app = {
        console, Date: FixedDate,
        setTimeout(callback, delay) {
            categoryTimeout = {callback, delay};
            return categoryTimeout;
        },
        clearTimeout() { categoryTimeout = undefined; },
        localStorage: {
            getItem(key) { return stored.get(key) ?? null; },
            setItem(key, value) {
                if (failWrite) throw new Error('simulierter Schreibfehler');
                stored.set(key, value);
            }
        },
        window: {
            confirm: () => confirmed,
            alert: message => notices.push(message),
            location: {reload() { reloaded = true; }}
        },
        FileReader: class {
            readAsText(file) { this.result = file; this.onload(); }
        },
        IntersectionObserver: class { observe() {} disconnect() {} },
        Image: class {
            set src(url) { this.url = url; images.push(url); queueMicrotask(() => this.onload()); }
            get src() { return this.url; }
        },
        async fetch(url) {
            requests.push(url);
            return {ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, url), 'utf8'))};
        },
        document: {
            body: element(),
            addEventListener() {},
            createElement: element,
            createDocumentFragment: element,
            getElementById(id) { return elements[id] ||= element(); },
            querySelector(selector) {
                if (selector === '#tabsrow [aria-expanded="true"]') {
                    return elements.tabsrow.children.find(button => button.attrs['aria-expanded'] === 'true');
                }
                return element();
            },
            querySelectorAll() { return []; }
        }
    };
    vm.createContext(app);
    for (const script of ['storage.js', 'app.js']) {
        await vm.runInContext(fs.readFileSync(path.join(root, 'js', script), 'utf8'), app);
    }

    assert.deepEqual(requests, ['data/series.json', 'data/catalog-index.json']);
    const links = {steam: 'https://store.steampowered.com/app/123',
        googlePlay: 'https://play.google.com/store/apps/details?id=example.game',
        appStore: 'https://apps.apple.com/de/app/id123', manufacturer: 'javascript:alert(1)'};
    app.navigator = {userAgent: 'Android'};
    assert.equal(app.getGameLinks({links})[0].label, 'Google Play');
    app.navigator = {userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5};
    assert.equal(app.getGameLinks({links})[0].label, 'App Store');
    app.navigator = {userAgent: 'Windows'};
    assert.equal(app.getGameLinks({links})[0].label, 'Steam');
    assert.equal(app.getGameLinks({links}).length, 3);
    assert.equal(app.read['kids:1'], undefined);
    assert.equal(app.heard['mainaudio:1'], true);
    assert.equal(app.heard['kidsaudio:adventskalender'], undefined);
    assert.equal(app.owned['kidsaudio:adventskalender'], undefined);
    assert.equal(app.heard['kidsaudiospecials:adventskalender'], true);
    assert.equal(app.owned['kidsaudiospecials:adventskalender'], true);
    app.toggleStatus('owned', 'kidsaudiospecials', 'adventskalender');
    assert.equal(app.readTrackerStorage()['ddd-theme-mode'], 'dark');
    assert.equal(app.getSeriesDone('othergames'), 1);
    assert.equal(app.getSeriesDone('moderngames'), 0);
    assert.equal(app.countMarkedEntries('moderngames', app.owned), 1);
    assert.equal(app.countMarkedEntries('othergames', app.owned), 0);
    assert.equal(app.TITLES.othergames[1], 'Das Geheimnis der Toten');
    assert.equal(app.TITLES.moderngames[1], 'Unter Verdacht');
    assert.equal(app.TITLES.moderngames[7], 'Ruf der Trolle');
    assert.equal(Object.keys(app.TITLES.moderngames).length, 7);
    assert.equal(app.getMeta('eschbach').category, 'books');
    const games = elements.tabsrow.children.find(tab => tab.attrs['data-category'] === 'games');
    games.onclick();
    for (const key of ['moderngames', 'othergames']) {
        assert.ok(elements.categorySeries.children.some(tab => tab.attrs['data-key'] === key));
    }
    const gamesSettings = elements.seriesSettings.children.find(group => group.attrs['aria-label'] === 'Videospiele');
    assert.equal(gamesSettings.children.length, 5);
    app.setSeries('moderngames');
    assert.equal(app.cur.series, 'moderngames');

    const category = elements.tabsrow.children.find(tab => tab.attrs['data-category'] === 'audio');
    assert.ok(category);
    category.onclick();
    assert.equal(elements.categorySeries.hidden, false);
    assert.ok(elements.categorySeries.children.some(tab => tab.attrs['data-key'] === 'mainaudio'));
    assert.equal(categoryTimeout.delay, 5000);
    categoryTimeout.callback();
    assert.equal(elements.categorySeries.hidden, true);
    assert.equal(app.openCategory, null);

    const filterOptions = app.document.getElementById('filterOptions');
    const filterToggle = app.document.getElementById('filterToggle');
    filterOptions.hidden = true;
    filterOptions.appendChild(element());
    app.toggleFilterOptions();
    assert.equal(filterOptions.hidden, false);
    assert.equal(filterToggle.attrs['aria-expanded'], 'true');
    assert.equal(categoryTimeout.delay, 5000);
    categoryTimeout.callback();
    assert.equal(filterOptions.hidden, true);
    assert.equal(filterToggle.attrs['aria-expanded'], 'false');

    const getVisibleSeries = app.getVisibleSeries;
    const visible = getVisibleSeries();
    assert.ok(visible.length > 5);
    app.getVisibleSeries = () => visible.slice(0, 5);
    app.buildTabs();
    assert.deepEqual(elements.tabsrow.children.map(tab => tab.attrs['data-key']),
        Array.from(visible.slice(0, 5), series => series.key));
    app.getVisibleSeries = getVisibleSeries;
    app.buildTabs();

    const mainBooksSetting = elements.seriesSettings.children[0].children[1].children[0];
    const visibilityBefore = stored.get('ddd-tracker-state');
    mainBooksSetting.checked = false;
    mainBooksSetting.onchange();
    assert.equal(stored.get('ddd-tracker-state'), visibilityBefore);
    assert.equal(app.visibleSeries.mainbooks, true);
    app.applySeriesVisibility();
    assert.equal(app.readTrackerStorage()['ddd-visible-series'].mainbooks, false);

    assert.deepEqual(Array.from(app.parseBulkNumbers('1, 3, 5-7, 5', ['1', '3', '5', '6', '7'])),
        ['1', '3', '5', '6', '7']);
    assert.throws(() => app.parseBulkNumbers('1-3', ['1', '3', '4']), /Ausgabe 2/);
    assert.throws(() => app.parseBulkNumbers('5-1', ['1', '5']), /aufsteigende/);

    app.document.getElementById('settingsMenu').hidden = false;
    app.document.getElementById('bulkSeries').value = 'mainaudio';
    app.document.getElementById('bulkNumbers').value = '2, 4-5';
    Object.assign(app.document.getElementById('bulkStatus'), {
        value: 'both', selectedIndex: 0, options: [{textContent: 'In Besitz und gehört'}]
    });
    let celebrations = 0;
    app.spawnConfetti = () => { celebrations++; };
    const submit = () => app.applyBulkSelection({preventDefault() {}});
    const bulkBefore = stored.get('ddd-tracker-state');
    confirmed = false;
    await submit();
    assert.equal(stored.get('ddd-tracker-state'), bulkBefore);
    confirmed = true;
    failWrite = true;
    await submit();
    assert.match(elements.bulkResult.textContent, /nicht gespeichert/);
    assert.equal(stored.get('ddd-tracker-state'), bulkBefore);
    assert.equal(app.owned['mainaudio:2'], undefined);
    failWrite = false;
    await submit();
    assert.match(elements.bulkResult.textContent, /3 Ausgaben erfolgreich/);
    const bulkSaved = app.readTrackerStorage();
    for (const key of ['2', '4', '5']) {
        assert.equal(bulkSaved['ddd-v1-owned']['mainaudio:' + key], true);
        assert.equal(bulkSaved['ddd-v1-heard']['mainaudio:' + key], true);
    }
    assert.equal(bulkSaved['ddd-v1-heard']['mainaudio:1'], true);
    assert.equal(celebrations, 0);

    const restore = payload => app.restoreBackup({target: {files: [JSON.stringify({
        format: 'DDF-Tracker-Backup', version: 1, data: payload
    })]}});
    app.replaceTrackerStorage({'ddd-v1-heard': {'mainaudio:1': true}});
    const before = stored.get('ddd-tracker-state');
    failWrite = true;
    restore({'ddd-v1-seen': {'moviesnew:1': true}});
    assert.equal(stored.get('ddd-tracker-state'), before);
    assert.match(notices.at(-1), /Schreibfehler/);
    failWrite = false;
    restore({'ddd-theme-mode': 0, 'ddd-v1-seen': {'moviesnew:1': true}});
    assert.deepEqual(JSON.parse(stored.get('ddd-tracker-state')), {
        'ddd-v1-seen': {'moviesnew:1': true}, 'ddd-theme-mode': 'light'
    });
    assert.equal(app.readTrackerStorage()['ddd-v1-heard'], undefined);
    assert.equal(reloaded, true);

    app.cur.series = 'diedr3i';
    app.renderGrid();
    const card = elements.grid.children.at(-1).children[0];
    assert.match(card.innerHTML, /<button class="cwrap" type="button" aria-haspopup="dialog">/);
    assert.equal(card.events.click, undefined);
    const opener = card.querySelector('.cwrap');
    await opener.onclick();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests.at(-1), 'data/diedr3i/1.json');
    assert.equal(elements.episodeOverlay.open, true);
    assert.match(elements.episodeTitle.textContent, /Das Seeungeheuer/);
    assert.deepEqual(images, ['covers/diedr3i/1.png', 'covers/diedr3i/1_a.png', 'covers/diedr3i/1_b.png']);
    elements.episodeCoverNext.onclick();
    assert.equal(elements.episodeCover.src, 'covers/diedr3i/1_a.png');
    app.closeEpisodeCard();
    assert.equal(activeElement, opener);

    app.cur.series = 'mainbooks';
    await app.openEpisodeCard('mainbooks', '2', opener);
    const book = JSON.parse(fs.readFileSync(path.join(root, 'data/mainbooks/2.json'), 'utf8'));
    assert.ok(book.klappentext);
    assert.equal(elements.episodeDescriptionSection.hidden, false);
    assert.equal(elements.episodeDescriptionTitle.textContent, 'Klappentext');
    assert.equal(elements.episodeDescription.textContent, book.klappentext);
    assert.ok(elements.episodeMeta.children.some(item =>
        item.children[0].textContent === 'Übersetzt von' &&
        item.children[1].textContent === 'Leonore Puschert'
    ));
    app.closeEpisodeCard();

    for (const [series, label] of [
        ['mainbooks', 'gelesen'], ['mainaudio', 'gehört'],
        ['moviesnew', 'gesehen'], ['classicgames', 'gespielt']
    ]) {
        app.cur.series = series;
        app.updateHeader();
        assert.equal(elements.unfinishedFilter.textContent, 'Noch nicht ' + label);
    }

    app.cur.series = 'mainaudio';
    app.setFilter({getAttribute: () => 'nichtinbesitz'});
    const visibleNumbers = () => elements.grid.children.at(-1).children.map(entry => entry.attrs['data-n']);
    assert.ok(visibleNumbers().includes('1'));
    assert.ok(!visibleNumbers().includes('2'));
    app.updateHeader();
    const seriesTotal = app.getSeriesEntryKeys('mainaudio').length;
    assert.equal(elements.seriesOwnedText.textContent, '3 / ' + seriesTotal);
    assert.equal(elements.totalOwnedText.textContent, '4 / ' + app.getVisibleTotal());
    const progressBefore = stored.get('ddd-tracker-state');
    elements.seriesOwnedSetting.checked = false;
    app.updateProgressBarApplyButton();
    assert.equal(elements.applyProgressBars.disabled, false);
    assert.equal(elements.seriesOwnedBar.hidden, false);
    assert.equal(stored.get('ddd-tracker-state'), progressBefore);
    app.saveProgressBarVisibility();
    assert.equal(elements.applyProgressBars.disabled, true);
    assert.equal(elements.seriesOwnedBar.hidden, true);
    assert.equal(elements.totalOwnedBar.hidden, false);
    assert.equal(app.readTrackerStorage()['ddd-progress-bars'].seriesOwned, false);
    app.toggleStatus('owned', 'mainaudio', '1');
    assert.ok(!visibleNumbers().includes('1'));
    assert.equal(elements.seriesOwnedText.textContent, '4 / ' + seriesTotal);
    assert.equal(elements.totalOwnedText.textContent, '5 / ' + app.getVisibleTotal());

    assert.equal(app.getUpcomingRelease('moviesnew', '4'), '19.08.2027');
    app.entryDetails.delete('mainbooks:1');
    app.seriesMetadata.mainbooks = {1: {veröffentlichungsdatum: '2027-02-30'}};
    assert.equal(app.getUpcomingRelease('mainbooks', '1'), '');
    app.seriesMetadata.mainbooks[1].veröffentlichungsdatum = '2026-12-06';
    assert.equal(app.getUpcomingRelease('mainbooks', '1'), '');
    app.seriesMetadata.mainbooks[1].veröffentlichungsdatum = '2026-12-07';
    app.cur.series = 'moviesnew';
    app.setFilter({getAttribute: () => 'alle'});
    const originalOrder = visibleNumbers();
    const orderButton = element();
    app.toggleSeriesOrder(orderButton);
    assert.deepEqual(visibleNumbers(), originalOrder.slice().reverse());
    assert.equal(orderButton.attrs['aria-pressed'], 'true');
    app.toggleSeriesOrder(orderButton);
    assert.deepEqual(visibleNumbers(), originalOrder);

    app.cur.series = 'specials';
    app.toggleSeriesOrder(orderButton);
    const specialDates = visibleNumbers().map(key => app.getEntryMetadata('specials', key).veröffentlichungsdatum);
    assert.deepEqual(specialDates, specialDates.slice().sort().reverse());
    app.toggleSeriesOrder(orderButton);

    app.cur.series = 'mainbooks';
    app.toggleStatus('read', 'mainbooks', '1');
    assert.equal(app.read['mainbooks:1'], undefined);
    const spotifyFallback = 'https://open.spotify.com/album/fallback';
    const spotifySource = 'https://open.spotify.com/album/source';
    const bookbeat = 'https://example.org/book';
    app.seriesMetadata.mainaudio['242'] = {links: {spotify: spotifyFallback}};
    app.fetch = async () => ({ok: true, json: async () => ({links: {bookbeat}})});
    app.entryDetails.delete('mainaudio:242');
    let details = await app.loadEntryDetails('mainaudio', '242');
    assert.equal(details.links.spotify, spotifyFallback);
    assert.equal(details.links.bookbeat, bookbeat);
    app.fetch = async () => ({ok: true, json: async () => ({links: {bookbeat, spotify: spotifySource}})});
    app.entryDetails.delete('mainaudio:242');
    details = await app.loadEntryDetails('mainaudio', '242');
    assert.equal(details.links.spotify, spotifySource);

    const title = elements['series-title-text'];
    const logo = elements['series-title-logo'];
    app.updateSeriesTitle(null);
    app.updateSeriesTitle({key: 'mainaudio', label: 'Die Drei ???'});
    const firstLogo = logo.firstElementChild;
    assert.equal(firstLogo.src, 'logos/mainaudio.webp');
    assert.equal(firstLogo.alt, 'Die Drei ???');
    assert.equal(title.hidden, false);
    app.updateSeriesTitle({key: 'kidsaudio', label: 'Die Drei ??? Kids'});
    const secondLogo = logo.firstElementChild;
    firstLogo.events.load();
    assert.equal(logo.hidden, true);
    assert.equal(title.textContent, 'DIE DREI ??? KIDS');
    secondLogo.events.error();
    assert.equal(title.hidden, false);
    assert.equal(logo.hidden, true);
    app.updateSeriesTitle({key: 'mainaudio', label: 'Die Drei ???'});
    logo.firstElementChild.naturalWidth = 900;
    logo.firstElementChild.events.load();
    assert.equal(title.hidden, true);
    assert.equal(logo.hidden, false);
    const displayedLogo = logo.firstElementChild;
    app.updateSeriesTitle({key: 'mainaudio', label: 'Die Drei ???'});
    assert.equal(logo.firstElementChild, displayedLogo);
    app.updateSeriesTitle(null);
    assert.equal(logo.hidden, true);
    assert.equal(title.textContent, 'Keine Serie eingeblendet');

}

testTracker().then(function() {
    console.log('All tests passed');
}).catch(function(error) {
    console.error(error);
    process.exitCode = 1;
});

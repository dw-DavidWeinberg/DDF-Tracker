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
assert.deepStrictEqual(
    data.series.filter(function(series) { return series.category === 'games'; })
        .map(function(series) { return series.mediaType; }),
    ['game', 'game', 'game']
);
assert.deepStrictEqual(
    data.series.filter(function(series) { return series.category === 'audio'; })
        .map(function(series) { return series.mediaType; }),
    ['audio', 'audio', 'audio', 'audio']
);

data.series.forEach(function(series) {
    assert.ok(data.categories.some(function(category) { return category.key === series.category; }));
    const titles = data.titles[series.key];
    assert.ok(titles, `missing titles for ${series.key}`);
    assert.strictEqual(
        Object.keys(titles).length,
        series.count,
        `title count mismatch for ${series.key}`
    );
    if (series.category === 'movies') {
        assert.strictEqual(series.mediaType, 'movie');
        assert.deepStrictEqual(Object.keys(series.tmdbIds), Object.keys(titles));
        const index = JSON.parse(fs.readFileSync(path.join(root, 'data', series.key, 'index.json'), 'utf8'));
        Object.entries(series.tmdbIds).forEach(function([key, id]) {
            assert.ok(Number.isSafeInteger(id) && id > 0);
            const movie = index.episodes[key];
            assert.deepStrictEqual(movie.ids, {tmdb: id});
            assert.strictEqual(movie.links.tmdb, 'https://www.themoviedb.org/movie/' + id);
            assert.match(movie.veröffentlichungsdatum, /^\d{4}-\d{2}-\d{2}$/);
            assert.ok(movie.beschreibung);
            assert.ok(movie.besetzung.length > 0);
            const file = path.join(root, 'data', series.key, key + '.json');
            assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), movie);
        });
    }

    for (let n = 1; n <= series.count; n++) {
        assert.ok(
            Object.prototype.hasOwnProperty.call(titles, String(n)),
            `missing title ${series.key}/${n}`
        );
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

async function testTracker() {
    const stored = new Map([
        ['ddd-v1', 'null'],
        ['ddd-v1-heard', '{"mainaudio:1":true}'],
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

    function element() {
        return {
            children: [], events: {}, attrs: {}, parts: {}, style: {}, isConnected: true,
            classList: {add() {}, remove() {}, toggle() {}},
            get innerHTML() { return this.html || ''; },
            set innerHTML(html) { this.html = html; this.children = []; this.parts = {}; },
            appendChild(child) { this.children.push(child); },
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
        localStorage: {
            getItem(key) { return stored.get(key) ?? null; },
            setItem(key, value) {
                if (failWrite) throw new Error('simulierter Schreibfehler');
                stored.set(key, value);
            }
        },
        window: {
            confirm: () => true,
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
            querySelector: element,
            querySelectorAll() { return []; }
        }
    };
    vm.createContext(app);
    for (const script of ['storage.js', 'app.js']) {
        await vm.runInContext(fs.readFileSync(path.join(root, 'js', script), 'utf8'), app);
    }

    assert.deepEqual(requests, ['data/series.json', 'data/catalog-index.json']);
    assert.equal(app.read['kids:1'], undefined);
    assert.equal(app.heard['mainaudio:1'], true);
    assert.equal(app.readTrackerStorage()['ddd-theme-mode'], 'dark');
    assert.equal(app.played['moderngames:1'], true);
    assert.equal(app.visibleSeries.moderngames, true);
    assert.equal(Object.keys(app.TITLES.moderngames).length, 8);
    assert.equal(app.getVisibleSeries().some(series => series.key === 'moderngames'), false);
    assert.equal(elements.tabsrow.children.some(tab => tab.attrs['data-key'] === 'moderngames'), false);
    const gamesSettings = elements.seriesSettings.children.find(group => group.attrs['aria-label'] === 'Videospiele');
    assert.equal(gamesSettings.children.length, 3);
    const selected = app.cur.series;
    app.setSeries('moderngames');
    assert.equal(app.cur.series, selected);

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
    assert.equal(elements.episodeDescriptionSection.hidden, true);
    assert.ok(elements.episodeMeta.children.some(item =>
        item.children[0].textContent === 'Übersetzt von' &&
        item.children[1].textContent === 'Leonore Puschert'
    ));
    app.closeEpisodeCard();

    assert.equal(app.getUpcomingRelease('moviesnew', '4'), '19.08.2027');
    app.entryDetails.delete('mainbooks:1');
    app.seriesMetadata.mainbooks = {1: {veröffentlichungsdatum: '2027-02-30'}};
    assert.equal(app.getUpcomingRelease('mainbooks', '1'), '');
    app.seriesMetadata.mainbooks[1].veröffentlichungsdatum = '2026-12-06';
    assert.equal(app.getUpcomingRelease('mainbooks', '1'), '');
    app.seriesMetadata.mainbooks[1].veröffentlichungsdatum = '2026-12-07';
    app.toggleStatus('read', 'mainbooks', '1');
    assert.equal(app.read['mainbooks:1'], undefined);
}

testTracker().then(function() {
    console.log('All tests passed');
}).catch(function(error) {
    console.error(error);
    process.exitCode = 1;
});

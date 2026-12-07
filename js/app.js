var SK = 'ddd-v1';
var SERIES_META = [];
var SERIES_CATEGORIES = [];
var TITLES = {};
var TOTAL_ALL = 0;
var VISIBLE_SERIES_KEY = 'ddd-visible-series';
var visibleSeries = {};

async function loadSeriesData() {
    var response = await fetch('data/series.json');
    if (!response.ok) throw new Error('HTTP ' + response.status);

    var data;
    try {
        data = await response.json();
    } catch (e) {
        throw new Error('Ungültiges JSON in data/series.json');
    }

    if (!data || !Array.isArray(data.series) || !Array.isArray(data.categories) || !data.titles) {
        throw new Error('Ungültige Seriendaten');
    }
    SERIES_META = data.series;
    SERIES_CATEGORIES = data.categories;
    TITLES = data.titles;
    migrateSeriesProgress();
    loadVisibleSeries();
    TOTAL_ALL = getVisibleTotal();
}

var cur={series:'mainbooks',filter:'alle',search:''};
var read={};
var heard = {};
var played = {};
var seen = {};
var owned = {};
var completionStatus = {
    book: { type: 'read', label: 'Gelesen', icon: '📖' },
    audio: { type: 'heard', label: 'Gehört', icon: '🎧' },
    game: { type: 'played', label: 'Gespielt', icon: '🎮' },
    movie: { type: 'seen', label: 'Gesehen', icon: '🎬' }
};

function getCompletionStatus(series) {
    return completionStatus[getMeta(series).mediaType || 'book'];
}

function getStatusStorage(type) {
    switch (type) {
        case 'read': return read;
        case 'heard': return heard;
        case 'played': return played;
        case 'seen': return seen;
        case 'owned': return owned;
    }
}
/* ========================================
   LOKALE SERIEN-METADATEN
======================================== */

var seriesMetadata = Object.create(null);
var metadataRequests = new Map();
var entryDetails = new Map();
var coverCatalog = null;
var detailRequest = 0;
var currentEpisode = null;

async function loadSeriesMetadata(series) {
    var entries = Object.create(null);
    try {
        var response = await fetch('data/' + encodeURIComponent(series.key) + '/index.json');
        if (response.status === 404) return entries;
        if (!response.ok) throw new Error('HTTP ' + response.status);

        var index = await response.json();
        if (!index || !index.episodes || typeof index.episodes !== 'object' ||
            Array.isArray(index.episodes)) {
            throw new Error('Ungültiger Metadaten-Index');
        }

        Object.keys(index.episodes).forEach(function(key) {
            var number = Number(key);
            var entry = index.episodes[key];
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
            if (Number.isSafeInteger(number) && number > 0 && String(number) === key) {
                if (entry.nummer != null && entry.nummer !== number) return;
            } else if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key) ||
                /^\d+$/.test(key) || entry.nummer != null || typeof entry.titel !== 'string') {
                return;
            }
            entries[key] = entry;
        });
    } catch (error) {
        console.error('Fehler beim Laden der Metadaten für ' + series.key + ':', error);
    }
    return entries;
}

function getEntryMetadata(series, key) {
    return entryDetails.get(rkey(series, key)) || (seriesMetadata[series] && seriesMetadata[series][key]);
}

async function loadCatalogIndex() {
    try {
        var response = await fetch('data/catalog-index.json');
        if (!response.ok) return;
        var catalog = await response.json();
        if (!isTrackerObject(catalog.metadata) || !isTrackerObject(catalog.covers)) return;
        coverCatalog = catalog.covers;
        SERIES_META.forEach(function(series) {
            seriesMetadata[series.key] = catalog.metadata[series.key] || Object.create(null);
        });
        updateTmdbCredits();
    } catch (error) {
        console.warn('Katalogindex konnte nicht geladen werden:', error);
    }
}

function updateTmdbCredits() {
    document.getElementById('tmdbCredits').hidden = !SERIES_META.some(function(series) {
        return series.mediaType === 'movie' && Object.keys(seriesMetadata[series.key] || {}).length > 0;
    });
}

function ensureSeriesMetadata(series) {
    if (metadataRequests.has(series.key)) return;
    metadataRequests.set(series.key, loadSeriesMetadata(series).then(function(entries) {
        seriesMetadata[series.key] = entries;
        TOTAL_ALL = getVisibleTotal();
        updateTmdbCredits();
        if (cur.series === series.key) renderGrid();
        updateHeader();
        buildTabs();
    }));
}

async function loadEntryDetails(series, key) {
    var entry = getEntryMetadata(series, key);
    var storageKey = rkey(series, key);
    if (!coverCatalog || entryDetails.has(storageKey)) return entry;
    var path = 'data/' + encodeURIComponent(series) + '/' + encodeURIComponent(key) + '.json';
    try {
        var response = await fetch(path);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        var details = await response.json();
        if (!isTrackerObject(details)) throw new Error('Ungültige Detaildaten');
        entry = Object.assign({}, entry, details);
        entryDetails.set(storageKey, entry);
    } catch (error) {
        console.warn('Detaildaten konnten nicht geladen werden:', error);
    }
    return entry;
}

function getSeriesEntryKeys(series) {
    return Object.keys(Object.assign({}, TITLES[series], seriesMetadata[series]));
}
var storedTracker = readTrackerStorage();

function readStatusFlags(value) {
    var flags = Object.create(null);
    if (isTrackerObject(value)) {
        Object.keys(value).forEach(function(key) {
            if (value[key] === true) flags[key] = true;
        });
    }
    return flags;
}

read = readStatusFlags(storedTracker[SK]);
heard = readStatusFlags(storedTracker[SK + '-heard']);
owned = readStatusFlags(storedTracker[SK + '-owned']);
played = readStatusFlags(storedTracker[SK + '-played']);
seen = readStatusFlags(storedTracker[SK + '-seen']);

function save(statusType, entryKey, marked) {
    try {
        if (statusType) {
            var key = statusType === 'read' ? SK : SK + '-' + statusType;
            var flags = readStatusFlags(readTrackerStorage()[key]);
            if (marked) flags[entryKey] = true;
            else delete flags[entryKey];
            updateTrackerStorage({[key]: flags});
        } else {
            updateTrackerStorage({[SK]: read, [SK + '-heard']: heard, [SK + '-played']: played,
                [SK + '-seen']: seen, [SK + '-owned']: owned});
        }
        return true;
    } catch(e) {
        console.warn('Speichern fehlgeschlagen:', e);
        return false;
    }
}

function getBackupKeys() {
    return TRACKER_BACKUP_KEYS;
}

function validateBackupData(data) {
    var keys = getBackupKeys();
    var result = {};
    var found = false;

    keys.forEach(function(key) {
        if (!Object.prototype.hasOwnProperty.call(data, key)) return;

        found = true;
        var value = data[key];

        if (key === SK || key === SK + '-heard' || key === SK + '-played' ||
            key === SK + '-seen' || key === SK + '-owned') {
            if (!isTrackerObject(value) || Object.values(value).some(function(flag) {
                return typeof flag !== 'boolean';
            })) {
                throw new Error('Ungültiger Backup-Wert für ' + key);
            }
            result[key] = value;
        } else if (key === 'ddd-theme-mode') {
            value = normalizeTrackerTheme(value);
            if (!value) {
                throw new Error('Ungültiger Theme-Wert');
            }
            result[key] = value;
        } else if (key === VISIBLE_SERIES_KEY) {
            if (typeof value !== 'object' || value === null || Array.isArray(value)) {
                throw new Error('Ungültiger sichtbare Serien-Wert');
            }
            for (var k in value) {
                if (typeof value[k] !== 'boolean') {
                    throw new Error('Ungültiger sichtbare Serien-Wert');
                }
            }
            result[key] = value;
        }
    });

    if (!found) throw new Error('Keine App-Daten gefunden');
    return result;
}

function createBackup() {
    var stored = readTrackerStorage();
    var data = Object.create(null);
    getBackupKeys().forEach(function(key) {
        if (!Object.prototype.hasOwnProperty.call(stored, key)) return;
        if (key === 'ddd-theme-mode') {
            var mode = normalizeTrackerTheme(stored[key]);
            if (mode) data[key] = mode;
        } else if (key === VISIBLE_SERIES_KEY) {
            if (isTrackerObject(stored[key])) {
                data[key] = Object.fromEntries(Object.entries(stored[key]).filter(function(entry) {
                    return typeof entry[1] === 'boolean';
                }));
            }
        } else {
            data[key] = readStatusFlags(stored[key]);
        }
    });

    var backup = {
        format: 'DDF-Tracker-Backup',
        version: 1,
        createdAt: new Date().toISOString(),
        data: data
    };
    var blob = new Blob(
        [JSON.stringify(backup, null, 2)],
        {type: 'application/json'}
    );
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'ddf-tracker-backup-' +
        new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

function openBackupFilePicker() {
    var input = document.getElementById('backupFileInput');
    if (!input) return;
    input.value = '';
    input.click();
}

function restoreBackup(event) {
    var input = event.target;
    var file = input.files && input.files[0];
    if (!file) return;

    var reader = new FileReader();
    reader.onload = function() {
        try {
            var backup = JSON.parse(reader.result);

            if (
                !backup ||
                backup.format !== 'DDF-Tracker-Backup' ||
                backup.version !== 1 ||
                !backup.data ||
                typeof backup.data !== 'object' ||
                Array.isArray(backup.data)
            ) {
                throw new Error('Ungültiges Backup-Format');
            }

            var validatedData = validateBackupData(backup.data);

            if (!window.confirm(
                'Die aktuellen lokalen Daten werden durch das Backup ersetzt. Fortfahren?'
            )) return;

            replaceTrackerStorage(validatedData);

            window.alert('Backup erfolgreich wiederhergestellt.');
            window.location.reload();
        } catch(error) {
            window.alert('Backup konnte nicht wiederhergestellt werden: ' +
                error.message);
        }
    };
    reader.onerror = function() {
        window.alert('Die Backup-Datei konnte nicht gelesen werden.');
    };
    reader.readAsText(file);
}

function rkey(s,n){return s+':'+n;}

function getMeta(key){for(var i=0;i<SERIES_META.length;i++){if(SERIES_META[i].key===key)return SERIES_META[i];}return null;}

function legacyVisibilityKey(series) {
    if (series.key === 'kidsbooks' || series.key === 'kidsaudio') return 'kids';
    if (series.legacyGameNumbers) return 'games';
    return series.key;
}

function migrateSeriesProgress() {
    var changed = false;

    function moveStatus(from, to, previousKey, nextKey) {
        if (!Object.prototype.hasOwnProperty.call(from, previousKey)) return;
        if (!Object.prototype.hasOwnProperty.call(to, nextKey)) {
            to[nextKey] = from[previousKey];
        }
        delete from[previousKey];
        changed = true;
    }

    SERIES_META.forEach(function(series) {
        if (series.key !== 'kidsbooks' && series.key !== 'diedr3i' && !series.legacyGameNumbers) return;
        for (var n = 1; n <= series.count; n++) {
            var nextKey = rkey(series.key, n);
            if (series.key === 'kidsbooks') {
                var previousKey = rkey('kids', n);
                moveStatus(read, read, previousKey, nextKey);
                moveStatus(owned, owned, previousKey, nextKey);
            } else if (series.key === 'diedr3i') {
                moveStatus(read, heard, nextKey, nextKey);
            } else if (series.legacyGameNumbers[n - 1]) {
                var previousGameKey = rkey('games', series.legacyGameNumbers[n - 1]);
                moveStatus(played, played, previousGameKey, nextKey);
                moveStatus(owned, owned, previousGameKey, nextKey);
            }
        }
    });

    if (changed) save();
}

function isSeriesVisible(series) {
    return !!series && !series.hidden && visibleSeries[series.key] !== false;
}

function getVisibleSeries() {
    return SERIES_META.filter(isSeriesVisible);
}

function getVisibleTotal() {
    return getVisibleSeries().reduce(function(sum, series) {
        return sum + getSeriesEntryKeys(series.key).length;
    }, 0);
}

function loadVisibleSeries() {
    var stored = readTrackerStorage()[VISIBLE_SERIES_KEY];

    SERIES_META.forEach(function(series) {
        var enabled = stored && stored[series.key];
        if (typeof enabled !== 'boolean') {
            enabled = stored && stored[legacyVisibilityKey(series)];
        }
        visibleSeries[series.key] = enabled !== false;
    });

    selectVisibleSeries();
}

function selectVisibleSeries() {
    if (isSeriesVisible(getMeta(cur.series))) return;
    var firstVisible = getVisibleSeries()[0];
    cur.series = firstVisible ? firstVisible.key : null;
    cur.filter = 'alle';
    cur.search = '';
    document.querySelector('.sbox').value = '';
    updateFilterButtons();
}

function saveVisibleSeries() {
    try {
        updateTrackerStorage({[VISIBLE_SERIES_KEY]: visibleSeries});
    } catch(e) {}
}

function buildSettingsMenu() {
    var container = document.getElementById('seriesSettings');
    if (!container) return;

    container.innerHTML = '';
    function addCheckbox(parent, keys, title, isCategory) {
        var label = document.createElement('label');
        label.className = isCategory ? 'series-setting series-category' : 'series-setting';

        var checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = 'visibility-' + (isCategory ? 'category-' : 'series-') + keys[0];
        var visibleCount = keys.filter(function(key) { return visibleSeries[key]; }).length;
        checkbox.checked = visibleCount === keys.length;
        checkbox.indeterminate = visibleCount > 0 && !checkbox.checked;
        checkbox.onchange = function() {
            setSeriesVisibility(keys, checkbox.checked);
            document.getElementById(checkbox.id).focus();
        };

        var text = document.createElement('span');
        text.textContent = title;

        label.appendChild(checkbox);
        label.appendChild(text);
        parent.appendChild(label);
    }

    SERIES_CATEGORIES.forEach(function(category) {
        var members = SERIES_META.filter(function(series) {
            return series.category === category.key && !series.hidden;
        });
        if (!members.length) return;

        var group = document.createElement('div');
        group.className = 'series-category-group';
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', category.label);
        addCheckbox(group, members.map(function(series) { return series.key; }), category.label, true);
        members.forEach(function(series) {
            addCheckbox(group, [series.key], series.label, false);
        });
        container.appendChild(group);
    });
}

function toggleSettingsMenu() {
    var menu = document.getElementById('settingsMenu');
    var button = document.getElementById('settingsToggle');
    if (!menu || !button) return;

    var open = menu.hidden;
    if (open) buildSettingsMenu();
    menu.hidden = !open;
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function closeSettingsMenu() {
    var menu = document.getElementById('settingsMenu');
    var button = document.getElementById('settingsToggle');
    if (!menu || !button) return;

    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
}

document.addEventListener('click', function(event) {
    var menu = document.getElementById('settingsMenu');
    var button = document.getElementById('settingsToggle');
    if (!menu || menu.hidden) return;

    if (!menu.contains(event.target) && !button.contains(event.target)) {
        closeSettingsMenu();
    }
});

document.addEventListener('keydown', function(event) {
    var menu = document.getElementById('settingsMenu');
    if (event.key === 'Escape' && menu && !menu.hidden) {
        closeSettingsMenu();
        document.getElementById('settingsToggle').focus();
    }
});

function setSeriesVisibility(keys, enabled) {
    keys.forEach(function(key) {
        var series = getMeta(key);
        if (series && !series.hidden) visibleSeries[key] = enabled;
    });
    saveVisibleSeries();
    TOTAL_ALL = getVisibleTotal();

    selectVisibleSeries();

    buildSettingsMenu();
    buildTabs();
    updateHeader();
    renderGrid();
}

function getTitle(series, n) {
    var entry = getEntryMetadata(series, n);
    if (entry && typeof entry.titel === 'string' && entry.titel) return entry.titel;
    var t = TITLES[series];
    return (t && t[n]) ? t[n] : null;
}

function getTotalDone() {
    var done = 0;

    getVisibleSeries().forEach(function(series) {
        done += getSeriesDone(series.key);
    });

    return done;
}

function updateTotal() {
    var done = getTotalDone();
    var pct = TOTAL_ALL ? Math.round(done / TOTAL_ALL * 100) : 0;

    document.getElementById('totaltext').textContent =
        done + ' / ' + TOTAL_ALL;

    document.getElementById('totalfill').style.width = pct + '%';
}

function buildTabs(){
  var row=document.getElementById('tabsrow');
  row.innerHTML='';
  getVisibleSeries().forEach(function(s){
    var done = getSeriesDone(s.key);
    var count = getSeriesEntryKeys(s.key).length;
    var btn=document.createElement('button');
    btn.className='tbtn'+(s.key===cur.series?' on':'');
    btn.innerHTML=s.emoji+' '+s.label+'<span class="tbadge">'+done+'/'+count+'</span>';
    btn.setAttribute('data-key',s.key);
    btn.setAttribute('aria-pressed', String(s.key === cur.series));
    btn.onclick=function(){setSeries(this.getAttribute('data-key'));};
    row.appendChild(btn);
  });
}

function updateHeader(){
  var m=getMeta(cur.series);
  document.getElementById('seriesFilters').hidden = !m;
  if (!m) {
    document.getElementById('htitle').textContent = 'Keine Serie eingeblendet';
    document.getElementById('hsub').textContent = '';
    document.getElementById('pfill').style.width = '0%';
    document.getElementById('hdr').style.background = '';
    updateTotal();
    return;
  }
  var done = getSeriesDone(cur.series);
  var count = getSeriesEntryKeys(cur.series).length;
  var pct = count ? Math.round(done / count * 100) : 0;
  var smap={aktiv:'aktiv',eingestellt:'eingestellt',abgeschlossen:'abgeschlossen',beendet:'beendet',pause:'Pause'};
  document.getElementById('htitle').textContent=m.label.toUpperCase();
  var status = getCompletionStatus(cur.series);
  var finishedFilter = document.getElementById('finishedFilter');
  if (finishedFilter) {
    finishedFilter.textContent = status.label;
  }

  document.getElementById('hsub').innerHTML =
    done + ' von ' + count + ' ' + status.label.toLowerCase() + ' &middot; ' + pct + '%'
    +' <span class="schip s-'+m.status+'">'+smap[m.status]+'</span>';
  document.getElementById('pfill').style.width=pct+'%';
  document.getElementById('hdr').style.background='linear-gradient(135deg,'+m.c1+','+m.c2+')';
  updateTotal();
}

function setSeries(key){
  if (!isSeriesVisible(getMeta(key))) return;
  detailRequest++;
  cur.series=key;cur.filter='alle';cur.search='';
  document.querySelector('.sbox').value='';
  document.querySelectorAll('.fbtn').forEach(function(b){b.classList.toggle('on',b.getAttribute('data-f')==='alle');});
  var row = document.getElementById('tabsrow');
  Array.from(row.children).forEach(function(tab) {
    var active = tab.getAttribute('data-key') === key;
    tab.classList.toggle('on', active);
    tab.setAttribute('aria-pressed', String(active));
    if (!active) return;

    var visible = row.getBoundingClientRect();
    var position = tab.getBoundingClientRect();
    if (position.left < visible.left) row.scrollLeft += position.left - visible.left;
    else if (position.right > visible.right) row.scrollLeft += position.right - visible.right;
  });
  updateHeader();
  renderGrid();
}

var ioObs=typeof IntersectionObserver === 'function' && new IntersectionObserver(function(entries){
  entries.forEach(function(e){if(e.isIntersecting){loadCover(e.target);ioObs.unobserve(e.target);}});
},{rootMargin:'400px'});

function makeCss(n,m){
  var chars=['🔍','📖','🕵','🔦','🗝','💀','🌊','🏔','🕯','⚡','🌙','🎭','🐍','🦅','🔮'];
  var numbered = /^\d+$/.test(n);
  var ch = numbered ? chars[(n - 1) % chars.length] : m.emoji;
  return '<span class="ccss" style="background:linear-gradient(145deg,'+m.c1+' 0%,'+m.c2+' 100%)">'
    +'<span class="st" style="top:-10%"></span><span class="st" style="top:25%"></span><span class="st" style="top:60%"></span>'
    +'<span class="logo">DIE DREI ???</span>'
    +'<span class="emo">'+ch+'</span>'
    +(numbered ? '<span class="num">'+n+'</span>' : '')+'</span>';
}

function loadCover(card) {

    var n = card.getAttribute('data-n');
    var series = card.getAttribute('data-s');

    var wrap = card.querySelector('.cwrap');

    if (!wrap) return;

    loadLocalCover(series, n).then(function(img) {
        if (!img) return;
        img.className = 'cimg';
        img.alt = '';
        wrap.innerHTML = '';
        wrap.appendChild(img);
    });
}
function getCoverUrls(series, key) {
    var directory = getMeta(series).coverDirectory || series;
    var prefix = 'covers/' + encodeURIComponent(directory) + '/';
    if (coverCatalog) {
        var files = coverCatalog[directory] && coverCatalog[directory][key];
        return Array.isArray(files) ? files.map(function(file) {
            return prefix + encodeURIComponent(file);
        }) : [];
    }
    return ['jpg', 'png', 'webp', 'jpeg'].map(function(extension) {
        return prefix + encodeURIComponent(key) + '.' + extension;
    });
}

function loadCoverImage(url) {
    return new Promise(function(resolve) {
        var img = new Image();
        img.onload = function() { resolve(img); };
        img.onerror = function() { resolve(null); };
        img.src = url;
    });
}

async function loadLocalCover(series, key) {
    for (var url of getCoverUrls(series, key)) {
        var img = await loadCoverImage(url);
        if (img) return img;
    }
    return null;
}

async function loadEpisodeCovers(episode) {
    var gallery = document.getElementById('episodeCoverGallery');
    var cover = document.getElementById('episodeCover');
    var controls = document.getElementById('episodeCoverControls');
    var position = document.getElementById('episodeCoverPosition');
    var covers = [];
    var index = 0;

    gallery.hidden = true;
    controls.hidden = true;
    cover.removeAttribute('src');

    function showCover() {
        if (!covers.length) return;
        if (cover.src !== covers[index].src) cover.src = covers[index].src;
        cover.alt = 'Cover ' + (index + 1) + ' von ' + covers.length;
        position.textContent = (index + 1) + ' / ' + covers.length;
        gallery.hidden = false;
        controls.hidden = covers.length < 2;
    }

    function step(offset) {
        if (currentEpisode !== episode || covers.length < 2) return;
        index = (index + offset + covers.length) % covers.length;
        showCover();
    }

    document.getElementById('episodeCoverPrevious').onclick = function() { step(-1); };
    document.getElementById('episodeCoverNext').onclick = function() { step(1); };

    if (!coverCatalog) {
        var main = await loadLocalCover(episode.series, episode.key);
        if (currentEpisode === episode && main) {
            covers.push(main);
            showCover();
        }
        return;
    }
    var urls = getCoverUrls(episode.series, episode.key);
    if (!urls.length) return;
    var first = await loadCoverImage(urls[0]);
    if (currentEpisode !== episode) return;
    if (first) {
        covers.push(first);
        showCover();
    }
    var images = await Promise.all(urls.slice(1).map(loadCoverImage));
    if (currentEpisode !== episode) return;
    covers.push(...images.filter(Boolean));
    showCover();
}

function setEpisodeToggleState(section, expanded) {
    var isChapters = section === 'chapters';
    var list = document.getElementById(isChapters ? 'episodeChapters' : 'episodeCast');
    var button = document.getElementById(isChapters ? 'episodeChaptersToggle' : 'episodeCastToggle');
    if (!list || !button) return;

    list.hidden = !expanded;
    button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    var label = button.querySelector('span');
    var arrow = button.querySelectorAll('span')[1];
    if (label) {
        var castLabel = currentEpisode && getMeta(currentEpisode.series).mediaType === 'movie'
            ? 'Besetzung' : 'Sprecherrollen';
        label.textContent = (isChapters ? 'Kapitel' : castLabel) +
            (expanded ? ' ausblenden' : ' anzeigen');
    }
    if (arrow) arrow.textContent = expanded ? '▲' : '▼';
}

function toggleEpisodeSection(section) {
    var isChapters = section === 'chapters';
    var list = document.getElementById(isChapters ? 'episodeChapters' : 'episodeCast');
    if (!list) return;
    setEpisodeToggleState(section, list.hidden);
}

function showEpisodeDescription(data, mediaType) {
    var text = data.klappentext || data.gesamtbeschreibung || data.beschreibung || data.kurzbeschreibung;
    document.getElementById('episodeDescriptionSection').hidden = mediaType === 'book' && !text;
    document.getElementById('episodeDescriptionTitle').textContent = data.klappentext ? 'Klappentext' : 'Beschreibung';
    document.getElementById('episodeDescription').textContent = text || 'Noch keine Beschreibung verfügbar.';
}

async function openEpisodeCard(series, n, trigger) {
    var request = ++detailRequest;
    var data = await loadEntryDetails(series, n);
    if (!data || request !== detailRequest || series !== cur.series) return;

    var episode = { series: series, key: n, trigger: trigger, overflow: document.body.style.overflow };
    currentEpisode = episode;
    loadEpisodeCovers(episode);

    var numbered = /^\d+$/.test(n);
    var mediaType = getMeta(series).mediaType || 'book';
    document.getElementById('episodeTitle').textContent =
        (numbered ? n + '. ' : '') + (data.titel || getTitle(series, n) || 'Ohne Titel');
    document.getElementById('episodeAuthor').textContent = mediaType === 'movie'
        ? (data.regie ? 'Regie: ' + data.regie : '')
        : 'Autor: ' + (data.autor || 'Unbekannt') +
            (data.hörspielskriptautor ? ' · Hörspielskript: ' + data.hörspielskriptautor : '');

    // Zusatzangaben aus dem lokal gespeicherten Metadatensatz
    var meta = document.getElementById('episodeMeta');
    meta.innerHTML = '';
    function addMeta(label, value) {
        if (value === undefined || value === null || value === '') return;
        var item = document.createElement('div');
        item.className = 'episode-meta-item';
        var heading = document.createElement('strong');
        heading.textContent = label;
        var content = document.createElement('span');
        content.textContent = value;
        item.appendChild(heading);
        item.appendChild(content);
        meta.appendChild(item);
    }
    var release = data.veröffentlichungsdatum || '';
    if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(release)) {
        release = release.split('-').reverse().join('.');
    }
    addMeta(mediaType === 'book' ? 'Ersterscheinung' :
        mediaType === 'movie' ? 'Erscheinungsdatum' : 'Veröffentlichung',
        release || data.erscheinungsjahr);
    addMeta('Originaltitel', data.originaltitel);
    addMeta('Übersetzt von', data.übersetzt_von);
    addMeta('Deutsche Ersterscheinung', data.deutsche_ersterscheinung);
    addMeta('Drehbuch', data.drehbuch);
    addMeta('Genre', Array.isArray(data.genres) ? data.genres.join(', ') : '');
    if (data.ids && data.ids.tmdb) addMeta('Datenquelle', 'TMDB');
    if (typeof data.gesamtdauer === 'number') {
        var totalMinutes = Math.round(data.gesamtdauer / 60000);
        var hours = Math.floor(totalMinutes / 60);
        var minutes = totalMinutes % 60;
        addMeta('Laufzeit', hours ? hours + ' Std. ' + minutes + ' Min.' : minutes + ' Min.');
    }
    if (numbered && mediaType === 'audio') {
        addMeta('Folgenummer', n);
    }

    showEpisodeDescription(data, mediaType);

    // Kapitelübersicht
    var chaptersList = document.getElementById('episodeChapters');
    var chaptersSection = document.getElementById('episodeChaptersSection');
    chaptersList.innerHTML = '';
    var chapters = Array.isArray(data.kapitel) ? data.kapitel : [];
    chapters.forEach(function(chapter) {
        var li = document.createElement('li');
        li.textContent = chapter.titel || 'Unbenanntes Kapitel';
        chaptersList.appendChild(li);
    });
    chaptersSection.hidden = chapters.length === 0;
    chaptersList.hidden = true;
    setEpisodeToggleState('chapters', false);

    // Rollen und Sprecher
    var castList = document.getElementById('episodeCast');
    var castSection = document.getElementById('episodeCastSection');
    castList.innerHTML = '';
    var cast = mediaType === 'movie' ? data.besetzung : data.sprechrollen;
    if (!Array.isArray(cast)) cast = [];
    cast.forEach(function(entry) {
        var li = document.createElement('li');
        if (mediaType === 'movie') {
            li.textContent = typeof entry === 'string' ? entry :
                entry.name + (entry.rolle ? ' – ' + entry.rolle : '');
        } else {
            li.textContent = (entry.rolle || 'Rolle') + ' – ' + (entry.sprecher || 'Sprecher unbekannt');
        }
        castList.appendChild(li);
    });
    castSection.hidden = cast.length === 0;
    setEpisodeToggleState('cast', mediaType === 'movie' && cast.length > 0);

    updateEpisodeButtons();
    document.getElementById('episodeOverlay').showModal();
    document.body.style.overflow = 'hidden';
}

function closeEpisodeCard() {
    document.getElementById('episodeOverlay').close();
}

document.getElementById('episodeOverlay').addEventListener('close', function() {
    if (this.open || !currentEpisode) return;
    document.body.style.overflow = currentEpisode.overflow;
    var trigger = currentEpisode.trigger;
    currentEpisode = null;
    (trigger && trigger.isConnected ? trigger : document.getElementById('settingsToggle')).focus();
});

function updateEpisodeButtons() {

    if (currentEpisode === null) return;

    var series = currentEpisode.series;
    var n = currentEpisode.key;
    var key = rkey(series, n);
    var status = getCompletionStatus(series);
    var finished = getStatusStorage(status.type)[key];

    var buttons = document.getElementById('episodeButtons');

    buttons.innerHTML = '';

    var entryLink = createEntryLink(series, n);
    if (entryLink) buttons.appendChild(entryLink);

    var upcoming = getUpcomingRelease(series, n);

    if (upcoming) {
        var dateLabel = document.createElement('div');
        dateLabel.className = 'upcoming-label';
        dateLabel.textContent = 'Erscheint am ' + upcoming;
        buttons.appendChild(dateLabel);
    } else {
        // Besitz-Button
        var ownedButton = document.createElement('button');

        ownedButton.className =
            'abtn-state' + (owned[key] ? ' active' : '');

        ownedButton.textContent =
            owned[key] ? '✓ In Besitz' : 'In Besitz';

        ownedButton.onclick = function() {
            toggleStatus('owned', series, n);
        };

        buttons.appendChild(ownedButton);

        var finishedButton = document.createElement('button');
        finishedButton.className = 'abtn-state' + (finished ? ' active' : '');
        finishedButton.textContent = (finished ? '✓ ' : '') + status.icon + ' ' + status.label;
        finishedButton.onclick = function() {
            toggleStatus(status.type, series, n);
        };

        buttons.appendChild(finishedButton);
    }
}
function updateCard(series, n) {
    var key = rkey(series, n);
    var card = document.querySelector(
        '.card[data-s="' + series + '"][data-n="' + n + '"]'
    );

    if (!card) return;

    var status = getCompletionStatus(series);
    var finished = getStatusStorage(status.type)[key];

    // Kartenstatus
    card.classList.toggle('read', !!finished);

    // Häkchen oben rechts
    var badge = card.querySelector('.cbadge');
    if (badge) {
        badge.style.display = finished ? 'flex' : 'none';
    }

    // Besitz-Button
    var ownedButton = card.querySelector('[data-status="owned"]');
    if (ownedButton) {
        ownedButton.classList.toggle('active', !!owned[key]);
        ownedButton.textContent = owned[key]
            ? '✓ In Besitz'
            : 'In Besitz';
    }

    var finishedButton = card.querySelector(
        '[data-status="' + status.type + '"]'
    );

    if (finishedButton) {
        finishedButton.classList.toggle('active', !!finished);
        finishedButton.textContent = (finished ? '✓ ' : '') + status.icon + ' ' + status.label;
    }
}
function toggleStatus(type, series, n) {
    if (getUpcomingRelease(series, n)) return;

    var key = rkey(series, n);

    var storage = getStatusStorage(type);

    var marked = !storage[key];
    if (!save(type, key, marked)) {
        window.alert('Der Fortschritt konnte nicht gespeichert werden.');
        return;
    }
    if (!marked) {
        delete storage[key];
    } else {
        storage[key] = true;
        spawnConfetti();
    }

    // Nur die betroffene Karte aktualisieren
    updateCard(series, n);
    if (currentEpisode && currentEpisode.series === series && currentEpisode.key === n) {
        updateEpisodeButtons();
    }

    // Fortschrittsanzeigen aktualisieren
    updateHeader();
    buildTabs();

    // Filterzustand erhalten
    updateFilterButtons();

    // Prüfen, ob die Karte noch zum aktiven Filter passt
    var finished = getStatusStorage(getCompletionStatus(series).type)[key];

    var shouldHide =
        (cur.filter === 'finished' && !finished) ||
        (cur.filter === 'ungelesen' && finished) ||
        (cur.filter === 'inbesitz' && !owned[key]);

    if (shouldHide) {
        renderGrid();
    }
}
function updateFilterButtons() {
    document.querySelectorAll('.fbtn').forEach(function(btn) {
        btn.classList.toggle(
            'on',
            btn.getAttribute('data-f') === cur.filter
        );
    });
}
function spawnConfetti(){
  var c=['#FFD700','#1A237E','#4CAF50','#FF9800','#E91E63','#00BCD4'];
  for(var i=0;i<20;i++){
    var d=document.createElement('div');d.className='cdot';
    var sz=6+Math.random()*8;
    d.style.cssText='width:'+sz+'px;height:'+sz+'px;background:'+c[i%c.length]+';left:'+(Math.random()*100)+'%;animation-delay:'+(Math.random()*0.6)+'s;animation-duration:'+(1.2+Math.random())+'s;border-radius:'+(Math.random()>.5?'50%':'3px');
    document.body.appendChild(d);

(function(dot) {
  setTimeout(function() {
    if(dot.parentNode) dot.parentNode.removeChild(dot);
  }, 3000);
})(d);
  }
}

function createEntryLink(series, key) {
    var config = getMeta(series);
    var data = getEntryMetadata(series, key);
    var url;
    var label;
    if (config.mediaType === 'audio') {
        url = data && data.links && data.links.spotify;
        if (typeof url !== 'string' || !/^https:\/\/open\.spotify\.com\//.test(url)) {
            url = series === 'kidsaudio' ? makeAffiliateUrl(series, key, 'audio') : '';
        }
        label = '🎧 Hörspiel';
    } else if (config.mediaType === 'movie') {
        var tmdbId = config.tmdbIds && config.tmdbIds[key];
        if (!Number.isSafeInteger(tmdbId) || tmdbId < 1) return null;
        url = 'https://www.themoviedb.org/movie/' + tmdbId;
        label = 'TMDB';
    }
    if (!url) return null;

    var link = document.createElement('a');
    link.className = 'abtn' + (config.mediaType === 'audio' ? ' abtn-audio' : '');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = label;
    link.addEventListener('click', function(event) { event.stopPropagation(); });
    return link;
}

function getUpcomingRelease(series, key) {
    var data = getEntryMetadata(series, key);
    var releaseDate = data && data.veröffentlichungsdatum;
    if (typeof releaseDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) return '';

    var parts = releaseDate.split('-');
    var releaseDay = new Date(releaseDate + 'T00:00:00');
    if (releaseDay.getMonth() + 1 !== Number(parts[1]) ||
        releaseDay.getDate() !== Number(parts[2])) return '';
    return releaseDay > new Date() ? parts.reverse().join('.') : '';
}

function makeAffiliateUrl(series,n,type){
  var m=getMeta(series);
  var title=getTitle(series,n);
  var q;
  if(type==='audio'){
    q=encodeURIComponent('Die drei Fragezeichen '+title+' Hörspiel');
  } else {
    if(title) q=encodeURIComponent('Die drei Fragezeichen '+title);
    else q=encodeURIComponent(m.label+' '+n);
  }
  return 'https://www.amazon.de/s?k='+q;
}

function renderGrid() {

    var series = cur.series;
    var m = getMeta(series);
    var s = cur.search.toLowerCase();

    var grid = document.getElementById('grid');
    var empty = document.getElementById('empty');
    if (ioObs) ioObs.disconnect();

    if (!m) {
        grid.innerHTML = '';
        empty.style.display = 'none';
        return;
    }

    if (!seriesMetadata[series]) {
        ensureSeriesMetadata(m);
        grid.textContent = 'Seriendaten werden geladen …';
        empty.style.display = 'none';
        return;
    }

    var isAudioSeries = m.mediaType === 'audio';
    var isGameSeries = m.mediaType === 'game';
    var isMovieSeries = m.mediaType === 'movie';
    var status = getCompletionStatus(series);
    var completion = getStatusStorage(status.type);

    var keys = getSeriesEntryKeys(series);
    var entries = keys.filter(function(n) {
        var title = getTitle(series, n) || '';
        if (s && n.indexOf(s) < 0 && title.toLowerCase().indexOf(s) < 0) return false;

        var k = rkey(series, n);
        if (cur.filter === 'finished') return !!completion[k];
        if (cur.filter === 'ungelesen') return !completion[k];
        if (cur.filter === 'inbesitz') return !!owned[k];
        return true;
    });

    grid.innerHTML = '';

    if (series === 'mainaudio' && keys.some(function(key) {
        return !getEntryMetadata(series, key);
    })) {
        var notice = document.createElement('p');
        notice.setAttribute('role', 'status');
        notice.style.gridColumn = '1 / -1';
        notice.textContent = 'Für einige Hörspiele fehlen die Detaildaten.';
        grid.appendChild(notice);
    }

    if (!entries.length) {
        empty.style.display = 'block';
        return;
    }

    empty.style.display = 'none';

    var frag = document.createDocumentFragment();

    entries.forEach(function(n) {

        var k = rkey(series, n);
        var title = getTitle(series, n) || ('??? ' + n);
        var upcoming = getUpcomingRelease(series, n);
        var entryLabel = /^\d+$/.test(n)
            ? (isMovieSeries ? 'Film ' : isGameSeries ? 'Spiel ' : isAudioSeries ? 'Folge ' : 'Band ') + n
            : isAudioSeries ? 'Sonderfolge' : '';

        var card = document.createElement('div');

        card.className =
            'card' +
            (isAudioSeries ? ' audio-card' : '') +
            (isGameSeries ? ' game-card' : '') +
            (upcoming ? ' upcoming' : '') +
            (completion[k] ? ' read' : '');

        card.setAttribute('data-n', n);
        card.setAttribute('data-s', series);

        card.title = entryLabel ? entryLabel + ': ' + title : title;

        var btnHtml = '';

        if (!isAudioSeries && !isGameSeries && !isMovieSeries) {
            btnHtml +=
                '<a class="abtn abtn-book" href="' + makeAffiliateUrl(series, n, 'book') +
                '" target="_blank" rel="noopener" ' +
                'onclick="event.stopPropagation()">🛒 Buch</a>';
        }

        var entryLink = createEntryLink(series, n);
        if (btnHtml || entryLink) btnHtml = '<div class="btnrow">' + btnHtml + '</div>';

        var btnownread = '';

        if (upcoming) {

            btnownread =
                '<div class="upcoming-label">' +
                'Erscheint am ' + upcoming +
                '</div>';

        } else {

            btnownread =
                '<div class="btnownread">' +

                '<button class="abtn-state ' +
                (owned[k] ? 'active' : '') +
                '" data-status="owned">' +
                (owned[k] ? '✓ ' : '') +
                'In Besitz</button>' +

                '<button class="abtn-state ' +
                (completion[k] ? 'active' : '') +
                '" data-status="' + status.type + '">' +
                (completion[k] ? '✓ ' : '') +
                status.icon + ' ' + status.label +
                '</button>' +

                '</div>';
        }

        var hasDetails = !!getEntryMetadata(series, n);
        var coverTag = hasDetails ? 'button' : 'div';

        card.innerHTML =
            '<div class="cbadge">&#10003;</div>' +

            '<' + coverTag + ' class="cwrap"' + (hasDetails ? ' type="button" aria-haspopup="dialog"' : '') + '>' +
            makeCss(n, m) +
            '</' + coverTag + '>' +

            '<div class="ctitle">' +
            '<span style="color:#999;font-size:0.5rem;' +
            'display:block;margin-bottom:1px">' + entryLabel + '</span>' +
            '<span></span>' +
            '</div>' +

            btnHtml +
            btnownread;

        // Titel sicher als Text einsetzen
        card.querySelector('.ctitle span:last-child').textContent = title;
        if (entryLink) card.querySelector('.btnrow').appendChild(entryLink);

        if (hasDetails) {
            card.classList.add('has-details');
            var coverButton = card.querySelector('.cwrap');
            coverButton.setAttribute('aria-label', 'Details zu ' + title);
            coverButton.onclick = function() {
                return openEpisodeCard(series, n, coverButton);
            };
        } else {
            card.addEventListener('click', function() {
                toggleStatus(status.type, series, n);
            });
        }

        // Status-Buttons
        card.querySelectorAll('[data-status]').forEach(function(btn) {

            btn.addEventListener('click', function(e) {

                e.stopPropagation();

                toggleStatus(
                    btn.getAttribute('data-status'),
                    series,
                    n
                );
            });
        });

        frag.appendChild(card);

        if (ioObs) ioObs.observe(card);
        else loadCover(card);
    });

    grid.appendChild(frag);
}

function setFilter(btn) {
    cur.filter = btn.getAttribute('data-f');

    updateFilterButtons();
    renderGrid();
}
function getSeriesDone(series) {
    var storage = getStatusStorage(getCompletionStatus(series).type);
    return getSeriesEntryKeys(series).filter(function(key) {
        return storage[rkey(series, key)];
    }).length;
}
function setSearch(v){cur.search=v;renderGrid();}

loadSeriesData()
    .then(loadCatalogIndex)
    .then(function() {
        TOTAL_ALL = getVisibleTotal();
        buildSettingsMenu();
        buildTabs();
        updateHeader();
        renderGrid();
    })
    .catch(function(error) {
        console.error('Fehler beim Laden der Seriendaten:', error);
        var message = error && error.message
            ? error.message
            : 'Unbekannter Fehler';
        document.getElementById('grid').textContent = message;
    });

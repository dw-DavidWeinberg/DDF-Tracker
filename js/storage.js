var TRACKER_STORAGE_KEY = 'ddd-tracker-state';
var TRACKER_BACKUP_KEYS = [
    'ddd-v1', 'ddd-v1-heard', 'ddd-v1-played', 'ddd-v1-seen', 'ddd-v1-owned',
    'ddd-theme-mode', 'ddd-visible-series', 'ddd-progress-bars'
];

function isTrackerObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeTrackerTheme(value) {
    if (value === '1' || value === 1) return 'dark';
    if (value === '0' || value === 0) return 'light';
    if (['system', 'light', 'dark'].includes(value)) return value;
    return null;
}

function readTrackerStorage() {
    var values = Object.create(null);
    try {
        var stored = JSON.parse(localStorage.getItem(TRACKER_STORAGE_KEY));
        if (isTrackerObject(stored)) return stored;
    } catch (error) {}

    TRACKER_BACKUP_KEYS.forEach(function(key) {
        try {
            var raw = localStorage.getItem(key);
            if (key === 'ddd-theme-mode') {
                var mode = normalizeTrackerTheme(raw === null ? localStorage.getItem('ddd-darkmode') : raw);
                if (mode) values[key] = mode;
            } else if (raw !== null) {
                var parsed = JSON.parse(raw);
                if (isTrackerObject(parsed)) values[key] = parsed;
            }
        } catch (error) {}
    });
    return values;
}

function replaceTrackerStorage(values) {
    localStorage.setItem(TRACKER_STORAGE_KEY, JSON.stringify(values));
}

function updateTrackerStorage(changes) {
    replaceTrackerStorage(Object.assign(Object.create(null), readTrackerStorage(), changes));
}

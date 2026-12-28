'use strict';

const $ = id => document.getElementById(id);
const category = $('category');
const series = $('series');
const entry = $('entry');
const entrySection = $('entry-section');
const key = $('entry-key');
const title = $('title');
const spotifyForm = $('spotify-fallback-form');
const spotifyInput = $('spotify-fallback');
const spotifyStatus = $('spotify-fallback-status');
const seriesFields = ['series-label', 'series-key'];
const NEW = '!new';
let catalog;
let selection;
let loadedEntry;
let controls = [];
let requestVersion = 0;

function showStatus(message, error = false) {
    $('status').textContent = message;
    $('status').toggleAttribute('data-error', error);
}

async function api(url, data) {
    const response = await fetch(url, data === undefined ? undefined : {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Die Anfrage ist fehlgeschlagen.');
    return result;
}

function populate(select, options, prompt) {
    select.replaceChildren(new Option(prompt, ''));
    options.forEach(([value, label]) => select.add(new Option(label, value)));
}

function renderFields(definitions, values) {
    controls = [];
    const sections = { '': $('metadata'), links: $('link-fields'), ids: $('id-fields') };
    Object.values(sections).forEach(section => section.replaceChildren());
    definitions.forEach(field => {
        const {group, key: name, kind} = field;
        const label = document.createElement('label');
        label.textContent = field.label;
        let input;
        if (kind === 'boolean') {
            input = document.createElement('select');
            populate(input, [['true', 'Ja'], ['false', 'Nein']], 'Keine Angabe');
        } else if (kind === 'textarea' || kind === 'json') {
            label.className = 'wide';
            input = document.createElement('textarea');
            if (kind === 'json') {
                const hint = document.createElement('small');
                hint.textContent = 'JSON für Listen oder strukturierte Angaben';
                label.append(hint);
            }
        } else {
            input = document.createElement('input');
            input.type = kind === 'number' ? 'number' : 'text';
            if (kind === 'url') input.inputMode = 'url';
            if (kind === 'number') input.step = name === 'tmdb' ? '1' : 'any';
            if (name === 'veröffentlichungsdatum') input.placeholder = 'JJJJ-MM-TT';
        }
        const original = (group ? values[group] : values)?.[name];
        if (original !== undefined && original !== null) {
            input.value = kind === 'json' ? JSON.stringify(original, null, 2) : String(original);
        }
        // Open the field group when validation targets a control within it.
        input.addEventListener('invalid', () => {
            const details = input.closest('details');
            if (details) details.open = true;
        });
        label.append(input);
        sections[group].append(label);
        controls.push({field, input, initialValue: input.value});
    });
    $('links').hidden = !sections.links.childElementCount;
    $('ids').hidden = !sections.ids.childElementCount;
}

function readMetadata() {
    const result = structuredClone(loadedEntry?.metadata || {});
    result.titel = title.value.trim();
    controls.forEach(({field, input, initialValue}) => {
        if (input.value === initialValue) return;
        const {group, key: name, kind, label} = field;
        const value = input.value.trim();
        if (!value) {
            const fields = group ? result[group] : result;
            if (fields && Object.hasOwn(fields, name)) {
                delete fields[name];
                if (group && !Object.keys(fields).length) delete result[group];
            }
            return;
        }
        try {
            const fields = group ? result[group] ??= Object.create(null) : result;
            fields[name] = kind === 'json' ? JSON.parse(value) : kind === 'number' ? Number(value)
                : kind === 'boolean' ? value === 'true' : value;
        } catch {
            throw new Error(label + ' enthält ungültiges JSON.');
        }
    });
    if (/^[1-9][0-9]*$/.test(key.value)) result.nummer = Number(key.value);
    else delete result.nummer;
    return result;
}

function refreshPreview() {
    try {
        $('preview').textContent = JSON.stringify(readMetadata(), null, 2);
    } catch (error) {
        $('preview').textContent = error.message;
    }
}

function showEntry(record) {
    loadedEntry = record;
    $('entry-mode').textContent = record ? 'Eintrag bearbeiten' : 'Neuer Eintrag';
    spotifyForm.hidden = typeof record?.spotifyFallback !== 'string';
    spotifyInput.value = record?.spotifyFallback ?? '';
    spotifyStatus.textContent = '';
    key.readOnly = !!record;
    key.value = record ? entry.value : selection.unnumbered ? '' : String(selection.nextNumber);
    title.value = record?.metadata.titel || '';
    const fields = new Map(selection.fields.map(field => [JSON.stringify([field.group, field.key]), field]));
    record?.fields.forEach(field => {
        const fieldKey = JSON.stringify([field.group, field.key]);
        if (!fields.has(fieldKey)) fields.set(fieldKey, field);
    });
    renderFields([...fields.values()], record?.metadata || {});
    refreshPreview();
    entrySection.hidden = entrySection.disabled = false;
}

function showSeriesChoices() {
    const choices = catalog.series.filter(item => item.category === category.value)
        .map(item => [item.key, item.label + (item.hidden ? ' (ausgeblendet)' : '')]);
    populate(series, [...choices, [NEW, 'Neue Reihe erstellen …']], 'Bitte auswählen');
    series.disabled = !category.value;
}

async function selectSeries(selectedKey = '') {
    const version = ++requestVersion;
    const creating = series.value === NEW;
    $('new-series').hidden = !creating;
    seriesFields.forEach(id => $(id).required = creating);
    entrySection.hidden = entrySection.disabled = true;
    spotifyForm.hidden = true;
    $('entry-choice').hidden = true;
    showStatus('');
    if (!series.value) return;
    try {
        const data = creating ? {fields: catalog.fields[category.value], nextNumber: 1, entries: {}}
            : await api('/api/series?' + new URLSearchParams({series: series.value}));
        if (version !== requestVersion) return;
        selection = data;
        const entries = Object.entries(data.entries).map(([id, label]) => [id, id + ' · ' + label]);
        populate(entry, [[NEW, 'Neuen Eintrag erstellen …'], ...entries], 'Bitte auswählen');
        entry.value = creating || !entries.length ? NEW : selectedKey;
        $('entry-choice').hidden = creating;
        return await selectEntry();
    } catch (error) {
        if (version === requestVersion) showStatus(error.message, true);
    }
}

async function selectEntry() {
    const version = ++requestVersion;
    entrySection.hidden = entrySection.disabled = true;
    spotifyForm.hidden = true;
    showStatus('');
    if (!entry.value) return;
    try {
        const record = entry.value === NEW ? null : await api('/api/entry?' + new URLSearchParams({
            series: series.value, key: entry.value
        }));
        if (version !== requestVersion) return;
        showEntry(record);
        return true;
    } catch (error) {
        if (version === requestVersion) {
            entry.value = '';
            showStatus(error.message, true);
        }
    }
}

category.addEventListener('change', () => {
    showSeriesChoices();
    selectSeries();
});
series.addEventListener('change', () => selectSeries());
entry.addEventListener('change', selectEntry);
$('editor').addEventListener('input', refreshPreview);
$('editor').addEventListener('submit', async event => {
    event.preventDefault();
    if (entrySection.hidden || $('save').disabled) return;
    $('save').disabled = true;
    category.disabled = series.disabled = entry.disabled = true;
    try {
        const creating = series.value === NEW;
        const request = {
            category: category.value,
            series: creating ? $('series-key').value.trim() : series.value,
            key: key.value.trim(),
            metadata: readMetadata(),
            revision: loadedEntry?.revision ?? null,
            newSeries: creating ? {label: $('series-label').value, c1: $('color-start').value,
                c2: $('color-end').value} : null
        };
        entrySection.disabled = true;
        const result = await api('/api/save', request);
        entrySection.hidden = entrySection.disabled = true;
        spotifyForm.hidden = true;
        let reloaded = false;
        try {
            if (creating) {
                catalog = await api('/api/catalog');
                showSeriesChoices();
                series.disabled = true;
                series.value = result.series;
            }
            reloaded = await selectSeries(result.key);
        } catch (error) {
            showStatus(error.message, true);
        }
        const message = 'Gespeichert.\n' + result.files.join('\n');
        showStatus(reloaded ? message : message + '\n' + $('status').textContent, !reloaded);
    } catch (error) {
        showStatus(error.message, true);
    } finally {
        entrySection.disabled = entrySection.hidden;
        category.disabled = series.disabled = entry.disabled = $('save').disabled = false;
    }
});

spotifyForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (spotifyForm.hidden) return;
    const record = loadedEntry;
    const button = spotifyForm.querySelector('button');
    button.disabled = true;
    try {
        const result = await api('/api/spotify-fallback', {
            series: series.value,
            key: entry.value,
            url: spotifyInput.value,
            previous: record.spotifyFallback
        });
        record.spotifyFallback = result.spotifyFallback;
        if (record === loadedEntry) {
            spotifyInput.value = result.spotifyFallback;
            spotifyStatus.textContent = result.spotifyFallback ? 'Ersatzlink und Katalogindex gespeichert.'
                : 'Ersatzlink entfernt und Katalogindex aktualisiert.';
        }
    } catch (error) {
        if (record === loadedEntry) spotifyStatus.textContent = error.message;
    } finally {
        button.disabled = false;
    }
});

api('/api/catalog').then(result => {
    catalog = result;
    populate(category, catalog.categories.map(item => [item.key, item.label]), 'Bitte auswählen');
}).catch(error => showStatus(error.message, true));

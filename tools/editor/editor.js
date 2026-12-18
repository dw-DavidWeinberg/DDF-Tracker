'use strict';

const $ = id => document.getElementById(id);
const category = $('category');
const series = $('series');
const entry = $('entry');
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
            input.type = kind === 'number' || kind === 'url' ? kind : 'text';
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
        controls.push({field, input, original});
    });
    $('links').hidden = !sections.links.childElementCount;
    $('ids').hidden = !sections.ids.childElementCount;
}

function readMetadata() {
    const result = structuredClone(loadedEntry?.metadata || {});
    result.titel = title.value.trim();
    controls.forEach(({field, input, original}) => {
        const {group, key: name, kind, label} = field;
        const value = input.value.trim();
        const fields = group ? result[group] ??= Object.create(null) : result;
        if (!value) {
            if (original !== null) delete fields[name];
            return;
        }
        try {
            fields[name] = kind === 'json' ? JSON.parse(value) : kind === 'number' ? Number(value)
                : kind === 'boolean' ? value === 'true' : value;
        } catch {
            throw new Error(label + ' enthält ungültiges JSON.');
        }
    });
    for (const group of ['links', 'ids']) {
        if (result[group] && !Object.keys(result[group]).length) delete result[group];
    }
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
}

function showSeriesChoices() {
    const choices = catalog.series.filter(item => item.category === category.value)
        .map(item => [item.key, item.label + (item.hidden ? ' (ausgeblendet)' : '')]);
    populate(series, [...choices, [NEW, 'Neue Reihe erstellen …']], 'Bitte auswählen');
    series.disabled = !category.value;
    selectSeries();
}

async function selectSeries() {
    const version = ++requestVersion;
    const creating = series.value === NEW;
    $('new-series').hidden = !creating;
    seriesFields.forEach(id => $(id).required = creating);
    $('entry-section').hidden = true;
    spotifyForm.hidden = true;
    $('save').disabled = false;
    $('entry-choice').hidden = creating;
    showStatus('');
    if (!series.value) return;
    try {
        const data = creating ? {fields: catalog.fields[category.value], nextNumber: 1, entries: {}}
            : await api('/api/series?' + new URLSearchParams({series: series.value}));
        if (version !== requestVersion) return;
        selection = data;
        populate(entry, Object.entries(data.entries).map(([id, label]) => [id, id + ' · ' + label]), 'Neuen Eintrag erstellen');
        showEntry(null);
        $('entry-section').hidden = false;
    } catch (error) {
        if (version === requestVersion) showStatus(error.message, true);
    }
}

category.addEventListener('change', showSeriesChoices);
series.addEventListener('change', selectSeries);
entry.addEventListener('change', async () => {
    const version = ++requestVersion;
    spotifyForm.hidden = true;
    $('save').disabled = true;
    showStatus('');
    try {
        const record = entry.value ? await api('/api/entry?' + new URLSearchParams({
            series: series.value, key: entry.value
        })) : null;
        if (version === requestVersion) showEntry(record);
    } catch (error) {
        if (version === requestVersion) {
            entry.value = '';
            showEntry(null);
            showStatus(error.message, true);
        }
    } finally {
        if (version === requestVersion) $('save').disabled = false;
    }
});
$('editor').addEventListener('input', refreshPreview);
$('editor').addEventListener('submit', async event => {
    event.preventDefault();
    if ($('entry-section').hidden || $('save').disabled) return;
    $('save').disabled = true;
    category.disabled = series.disabled = entry.disabled = true;
    try {
        const creating = series.value === NEW;
        const result = await api('/api/save', {
            category: category.value,
            series: creating ? $('series-key').value.trim() : series.value,
            key: key.value.trim(),
            metadata: readMetadata(),
            revision: loadedEntry?.revision ?? null,
            newSeries: creating ? {label: $('series-label').value, c1: $('color-start').value,
                c2: $('color-end').value} : null
        });
        try {
            catalog = await api('/api/catalog');
            showSeriesChoices();
            series.value = result.series;
            await selectSeries();
            entry.value = result.key;
            entry.dispatchEvent(new Event('change'));
        } catch {
            $('entry-section').hidden = true;
        }
        showStatus('Gespeichert.\n' + result.files.join('\n'));
    } catch (error) {
        showStatus(error.message, true);
    } finally {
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

'use client';

import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { suggestRegions, wholeCountryRegion, type Destination, type PlacesIndex, type Suggestion } from '@hktours/core';
import type { T } from '../lib/i18n';
import { placeName } from '../lib/place-names';
import styles from './DestinationSearch.module.css';

export interface DestinationSearchProps {
  places: PlacesIndex; t: T;
  /** A suggestion chosen. */
  onSelect: (dest: Destination) => void;
  /** The box's placeholder; dest.placeholder by default. Its accessible name is always dest.placeholder. */
  placeholder?: string;
  /** Told each time the text changes (the search view shows its other choices while there is none). */
  onTextChange?: (text: string) => void;
}

/**
 * '日本 → 關西', or '日本 → 全部地區' when regionId is null, in `t`'s language ('Japan → Kansai'); a country not divided
 * into regions by its name alone ('法國', never '法國 → 全部地區' nor '法國 → 法國': wholeCountryRegion, task 83). Every
 * suggestion row and the filter bar's destination pill are labelled this way.
 */
export function destinationLabel(dest: Destination, places: PlacesIndex, t: T): string {
  const country = places.country(dest.countryId);
  const region = dest.regionId === null ? undefined : places.region(dest.regionId);
  const countryText = country ? placeName(country, t.locale) : dest.countryId;
  if (wholeCountryRegion(places, dest.countryId) !== undefined) return countryText;
  const regionText = dest.regionId === null ? t('dest.allRegions') : region ? placeName(region, t.locale) : dest.regionId;
  return `${countryText} → ${regionText}`;
}

const HINT_CITY_COUNT = 4;

/** The first four cities of the suggested region, the matched city first, in `t`'s language. None for a whole country. */
function hintCities(s: Suggestion, places: PlacesIndex, t: T): string[] {
  if (s.destination.regionId === null) return [];
  const cities = places.citiesOf(s.destination.regionId);
  // `via` is the matched city's Traditional name.
  const ordered = s.via === null ? cities : [...cities.filter(c => c.nameZh === s.via), ...cities.filter(c => c.nameZh !== s.via)];
  return ordered.slice(0, HINT_CITY_COUNT).map(c => placeName(c, t.locale));
}

const keyOf = (dest: Destination) => `${dest.countryId}:${dest.regionId ?? ''}`;

/**
 * The destination search view's text field (components/DestinationScreen.tsx, at both widths since task 83): a WAI-ARIA
 * combobox whose listbox offers `Country → Region` suggestions, in the view's flow under the field, while there is
 * text (also after the field loses focus, so they can be scrolled on a touch screen). Only choosing an option calls
 * onSelect. Escape is left to the view (it closes it).
 */
export function DestinationSearch({ places, t, onSelect, placeholder, onTextChange }: DestinationSearchProps) {
  const id = useId();
  const listboxId = `${id}-listbox`;
  const optionId = (i: number) => `${id}-option-${i}`;

  const [text, setText] = useState('');
  const [active, setActive] = useState(-1); // highlighted option; -1 for none

  const suggestions = useMemo(() => suggestRegions(text, places), [text, places]);
  const blank = text.trim() === '';
  // The list is there whenever there is text to suggest for.
  const listOpen = !blank && suggestions.length > 0;
  const noMatch = !blank && suggestions.length === 0;
  // The row Enter would pick: shown as the hit row (as in the mockup) and marked aria-selected.
  const enterTarget = active >= 0 ? active : 0;

  const choose = (s: Suggestion) => {
    onSelect(s.destination);
    setText(destinationLabel(s.destination, places, t));
    setActive(-1);
  };

  const move = (step: 1 | -1) => {
    const n = suggestions.length;
    if (n === 0) return;
    setActive(a => (a < 0 ? (step === 1 ? 0 : n - 1) : (a + step + n) % n));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Keys pressed while an input method is composing (Cangjie, pinyin…) belong to the IME.
    // Safari fires compositionend before the committing keydown, which then has keyCode 229.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); move(1); break;
      case 'ArrowUp': e.preventDefault(); move(-1); break;
      case 'Enter':
        if (blank) return;
        e.preventDefault();
        if (suggestions.length > 0) choose(suggestions[enterTarget]);
        break;
    }
  };

  return (
    <div className={styles.search}>
      <div className={styles.field}>
        <input
          className={styles.input}
          type="text"
          role="combobox"
          aria-label={t('dest.placeholder')}
          aria-autocomplete="list"
          aria-expanded={listOpen}
          aria-controls={listOpen ? listboxId : undefined}
          aria-activedescendant={listOpen && active >= 0 ? optionId(active) : undefined}
          autoComplete="off"
          placeholder={placeholder ?? t('dest.placeholder')}
          value={text}
          onChange={e => { setText(e.target.value); setActive(-1); onTextChange?.(e.target.value); }}
          onKeyDown={onKeyDown}
          onBlur={() => setActive(-1)}
        />
      </div>
      {listOpen && (
        <ul id={listboxId} role="listbox" aria-label={t('dest.placeholder')} className={styles.inlineList}>
          {suggestions.map((s, i) => {
            const cities = hintCities(s, places, t);
            return (
              <li
                key={keyOf(s.destination)}
                id={optionId(i)}
                role="option"
                aria-selected={i === enterTarget}
                className={i === enterTarget ? `${styles.option} ${styles.hit}` : styles.option}
                // Keep focus in the input so the click lands before blur clears the highlight.
                onMouseDown={e => e.preventDefault()}
                onMouseMove={() => setActive(i)}
                onClick={() => choose(s)}
              >
                <span className={styles.label}>{destinationLabel(s.destination, places, t)}</span>
                {cities.length > 0 && (
                  <>{' '}<small className={styles.hint}>{t('dest.includes', { cities: cities.join(t('dest.listSeparator')) })}</small></>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {/* Always present so screen readers announce the message when it appears. */}
      <div role="status" className={noMatch ? styles.inlineList : undefined}>
        {noMatch && <div className={styles.none}>{t('dest.none')}</div>}
      </div>
    </div>
  );
}

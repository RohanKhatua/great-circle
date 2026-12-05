import { useId, useMemo, useRef, useState } from 'react';
import { SEARCH_INDEX } from '../data/airports.ts';
import type { Airport } from '../data/format.ts';
import { search } from '../data/search.ts';

interface Props {
  stops: readonly Airport[];
  onChange: (stops: Airport[]) => void;
}

const MAX_STOPS = 8;

/** Airports as removable chips plus a combobox that adds the next stop. */
export function RouteInput({ stops, onChange }: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const results = useMemo(() => (query.trim() ? search(SEARCH_INDEX, query, 8) : []), [query]);
  const full = stops.length >= MAX_STOPS;

  const add = (a: Airport) => {
    onChange([...stops, a]);
    setQuery('');
    setActive(0);
    inputRef.current?.focus();
  };
  const remove = (i: number) => onChange(stops.filter((_, j) => j !== i));

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && results.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp' && results.length) {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === 'Enter' || (e.key === 'Tab' && open && results.length && query)) {
      const pick = results[active];
      if (pick && query) {
        e.preventDefault();
        add(pick);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Backspace' && !query && stops.length) {
      remove(stops.length - 1);
    } else if ((e.key === ' ' || e.key === '-' || e.key === ',') && /^[a-z]{3}$/i.test(query)) {
      // Typing "sin lhr jfk" or "SIN-LHR-JFK" adds each exact code as it is completed.
      const exact = results[0];
      if (exact && exact.iata === query.toUpperCase()) {
        e.preventDefault();
        add(exact);
      }
    }
  };

  const showList = open && results.length > 0;
  return (
    <div className="route-input">
      <label className="eyebrow" htmlFor={`${listId}-input`}>
        Route
      </label>
      <div className="route-field" onClick={() => inputRef.current?.focus()}>
        <ol className="chips" aria-label="Stops">
          {stops.map((a, i) => (
            <li key={`${a.iata}-${i}`} className="chip">
              <span className="chip-code" title={`${a.name}, ${a.city}`}>
                {a.iata}
              </span>
              <button type="button" className="chip-x" onClick={() => remove(i)} aria-label={`Remove ${a.iata}`}>
                ×
              </button>
              {i < stops.length - 1 && (
                <span className="chip-arrow" aria-hidden>
                  →
                </span>
              )}
            </li>
          ))}
        </ol>
        <input
          id={`${listId}-input`}
          ref={inputRef}
          className="route-text"
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList ? `${listId}-${active}` : undefined}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          disabled={full}
          placeholder={full ? 'Up to 8 stops' : stops.length ? 'Add a stop' : 'Code, city or airport name'}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKeyDown}
        />
      </div>
      {showList && (
        <ul className="suggestions" id={listId} role="listbox">
          {results.map((a, i) => (
            <li
              key={a.iata}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'is-active' : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                add(a);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="sugg-code">{a.iata}</span>
              <span className="sugg-name">
                {a.name}
                <span className="sugg-place">
                  {a.city ? `${a.city}, ` : ''}
                  {a.country}
                  {a.icao ? ` · ${a.icao}` : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

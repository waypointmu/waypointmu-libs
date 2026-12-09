import { useEffect, useState } from 'react';
import type { AssignedSymbol, DefinedSymbol, FlagSymbol, SymbolReport, UndefinedSymbol, UseLoc, WeakSymbol } from '../../lib/umpp/symbols';

export interface DefinesPanelProps {
  report: SymbolReport;
  /** a value for a name: assigned to an undefined one, or replacing a defined one's #define */
  onValue(name: string, value: string): void;
  /** forget the value of a name */
  onReset(name: string): void;
  onIgnore(name: string): void;
  onUnignore(name: string): void;
  onTreatAsDefine(name: string): void;
  onJump(loc: UseLoc, name: string): void;
  /** filter the list to this name (F12 on a name with no #define, Shift-F12); a new nonce repeats it */
  focusName?: { name: string; nonce: number } | null;
  /** #include files that were not found: the missing definitions may be in them */
  missingIncludes?: string[];
  onChooseInclude?(): void;
}

const where = (l: UseLoc): string => `${l.file}:${l.line}`;
const chain = (l: UseLoc): string => (l.includedFrom.length ? ` via ${l.includedFrom.map((s) => `${s.file}:${s.line}`).join(' > ')}` : '');

/** A text box that commits on Enter or blur, when its text differs from the saved one. */
function ValueInput({ label, saved, placeholder, allowEmpty, onCommit }: { label: string; saved: string; placeholder?: string; allowEmpty?: boolean; onCommit(v: string): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? saved;
  const commit = (): void => {
    if (draft === null) return;
    const v = draft.replace(/[\r\n]+/g, ' ');
    setDraft(null);
    if (v === saved) return;
    if (v === '' && !allowEmpty) return;
    onCommit(v);
  };
  return (
    <input
      className="um-defval"
      aria-label={label}
      placeholder={placeholder}
      value={shown}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

/** "used N times" that opens the list of places; each place moves the editor. */
function Uses({ name, count, at, onJump }: { name: string; count: number; at: UseLoc[]; onJump(l: UseLoc, n: string): void }) {
  const [open, setOpen] = useState(false);
  // one entry per line, with how many times the name is on it
  const places: { loc: UseLoc; n: number }[] = [];
  for (const l of at) {
    const last = places.find((p) => p.loc.file === l.file && p.loc.line === l.line);
    if (last) last.n++;
    else places.push({ loc: l, n: 1 });
  }
  if (count === 0) return <span className="um-note">not used</span>;
  return (
    <span className="um-uses">
      <button type="button" className="um-link" aria-expanded={open} aria-label={`${name}: used ${count} time${count === 1 ? '' : 's'}, show where`} onClick={() => setOpen(!open)}>
        used {count} time{count === 1 ? '' : 's'}
      </button>
      {open && (
        <ul className="um-pop" aria-label={`Where ${name} is used`}>
          {places.slice(0, 200).map(({ loc, n }, i) => (
            <li key={i}>
              <button type="button" className="um-link" aria-label={`Go to ${name} at ${where(loc)}`} onClick={() => onJump(loc, name)}>{where(loc)}</button>
              {n > 1 && <span className="um-note"> x{n}</span>}
            </li>
          ))}
          {places.length > 200 && <li className="um-note">and {places.length - 200} more lines</li>}
        </ul>
      )}
    </span>
  );
}

const badgeText: Record<UndefinedSymbol['confidence'], string> = { high: 'likely', medium: 'possible', flag: 'tested by #ifdef', marked: 'marked by you' };

export function DefinesPanel({ report, onValue, onReset, onIgnore, onUnignore, onTreatAsDefine, onJump, focusName, missingIncludes = [], onChooseInclude }: DefinesPanelProps) {
  const [filter, setFilter] = useState('');
  useEffect(() => {
    if (focusName) setFilter(focusName.name);
    // a new nonce is a new request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusName?.nonce]);
  const [problems, setProblems] = useState(false);
  const f = filter.trim().toLowerCase();
  const match = (n: string): boolean => f === '' || n.toLowerCase().includes(f);
  const undefd = report.undefinedSyms.filter((u) => match(u.name));
  const assigned = report.assigned.filter((a) => match(a.name));
  const defined = report.defined.filter((d) => match(d.name) && (!problems || d.undefinedAtEnd || d.redefinedAt.length > 0));
  const flags = report.flags.filter((x) => match(x.name) && (!problems || !x.defined));
  const weak = problems ? [] : report.weak.filter((w) => match(w.name));
  const ignored = report.ignored.filter(match);
  const none = report.defined.length + report.undefinedSyms.length + report.assigned.length + report.flags.length + report.weak.length === 0;

  return (
    <div className="um-defines" aria-label="Defines">
      <div className="um-deftools">
        <input type="search" aria-label="Filter names" placeholder="Filter names" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label className="um-inline"><input type="checkbox" checked={problems} onChange={(e) => setProblems(e.target.checked)} />Show only problems</label>
      </div>
      {none && <p className="um-note">The scripts define and use no names yet.</p>}
      {missingIncludes.length > 0 && (
        <div className="um-status um-missing-inc" role="alert">
          {missingIncludes.join(', ')} {missingIncludes.length === 1 ? 'was' : 'were'} not found, so any #define in {missingIncludes.length === 1 ? 'it is' : 'them are'} not seen.
          {onChooseInclude && <button type="button" onClick={onChooseInclude}>Choose file...</button>}
        </div>
      )}

      <section aria-label="Not defined">
        <h3>Not defined ({report.undefinedSyms.length})</h3>
        <p className="um-note">Names the scripts use that nothing defines. Give each a value to use it in this upload (like -D); it is kept in the profile.</p>
        {undefd.length === 0 && assigned.length === 0 && <p className="um-note">{report.undefinedSyms.length === 0 ? 'Nothing is missing.' : 'Nothing matches the filter.'}</p>}
        <ul className="um-deflist">
          {undefd.map((u) => (
            <li key={u.name} className="um-defrow">
              <code>{u.name}</code>
              <span className={`um-badge um-badge-${u.confidence}`} title={u.reasons.join('. ')}>{badgeText[u.confidence]}</span>
              <Uses name={u.name} count={u.uses} at={u.useAt} onJump={onJump} />
              <ValueInput label={`Value for ${u.name}`} saved="" placeholder="value" onCommit={(v) => onValue(u.name, v)} />
              <button type="button" aria-label={`Ignore ${u.name}`} title="Leave it undefined and do not warn about it" onClick={() => onIgnore(u.name)}>Ignore</button>
              {u.confidence !== 'flag' && (
                <button type="button" aria-label={`${u.name} is not a define`} title="An ordinary name: stop listing it" onClick={() => onIgnore(u.name)}>Not a define</button>
              )}
              <span className="um-note um-why">{u.reasons.join('. ')}</span>
            </li>
          ))}
          {assigned.map((a: AssignedSymbol) => (
            <li key={a.name} className="um-defrow">
              <code>{a.name}</code>
              <span className="um-badge um-badge-assigned">assigned</span>
              <Uses name={a.name} count={a.uses} at={a.useAt} onJump={onJump} />
              <ValueInput label={`Value for ${a.name}`} saved={a.value} allowEmpty onCommit={(v) => onValue(a.name, v)} />
              <button type="button" aria-label={`Remove the value of ${a.name}`} onClick={() => onReset(a.name)}>Remove</button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Defined">
        <h3>Defined ({report.defined.length})</h3>
        {defined.length === 0 && <p className="um-note">{report.defined.length === 0 ? 'No #define, -D or profile define in these scripts.' : 'Nothing matches.'}</p>}
        <ul className="um-deflist">
          {defined.map((d: DefinedSymbol) => (
            <li key={d.name} className="um-defrow">
              <code>{d.name}{d.args !== undefined ? `(${d.args})` : ''}</code>
              <span className="um-defvalue" title={d.value}>{d.value === '' ? '(empty)' : d.value}</span>
              {d.at ? (
                <button type="button" className="um-link" aria-label={`Go to the definition of ${d.name} at ${where(d.at)}`} title="Go to the #define" onClick={() => onJump(d.at!, d.name)}>
                  defined at {where(d.at)}{chain(d.at)}
                </button>
              ) : (
                <span className="um-note">{d.whereKind}</span>
              )}
              {d.redefinedAt.length > 0 && <span className="um-note">redefined {d.redefinedAt.length}x</span>}
              {d.undefAt.length > 0 && <span className="um-note">{d.undefinedAtEnd ? '#undef at the end' : '#undef earlier'}</span>}
              <Uses name={d.name} count={d.uses} at={d.useAt} onJump={onJump} />
              <ValueInput label={`Override ${d.name}`} saved={d.overridden ? d.effective : ''} placeholder="override" allowEmpty onCommit={(v) => onValue(d.name, v)} />
              {d.overridden && (
                <>
                  <span className="um-badge um-badge-overridden">overridden</span>
                  <button type="button" aria-label={`Reset ${d.name}`} onClick={() => onReset(d.name)}>Reset</button>
                </>
              )}
            </li>
          ))}
        </ul>
        <p className="um-note">An override replaces the body at every #define of the name for uploads from here. The file is not changed.</p>
      </section>

      <section aria-label="Conditional flags">
        <h3>Conditional flags ({report.flags.length})</h3>
        {flags.length === 0 && <p className="um-note">No #ifdef, #ifndef or #if tests a name.</p>}
        <ul className="um-deflist">
          {flags.map((x: FlagSymbol) => (
            <li key={x.name} className="um-defrow">
              <code>{x.name}</code>
              <span className={`um-badge ${x.defined ? 'um-badge-on' : 'um-badge-off'}`}>{x.defined ? 'defined' : 'not defined'}</span>
              <span className="um-note">{x.effect}</span>
              <span className="um-flagtests">
                {x.tests.slice(0, 6).map((t, i) => (
                  <button key={i} type="button" className="um-link" aria-label={`Go to #${t.kind} ${x.name} at ${where(t)}`} onClick={() => onJump(t, x.name)}>{where(t)}</button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {weak.length > 0 && (
        <details className="um-weak">
          <summary>Other names used in capitals ({weak.length})</summary>
          <p className="um-note">Probably attribute names or flags, not defines. Mark one if it is a define.</p>
          <ul className="um-deflist">
            {weak.map((w: WeakSymbol) => (
              <li key={w.name} className="um-defrow">
                <code>{w.name}</code>
                <Uses name={w.name} count={w.uses} at={w.useAt} onJump={onJump} />
                <button type="button" aria-label={`Treat ${w.name} as a define`} onClick={() => onTreatAsDefine(w.name)}>Treat as a define</button>
                <button type="button" aria-label={`Ignore ${w.name}`} onClick={() => onIgnore(w.name)}>Ignore</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {report.attributes.length > 0 && !problems && (
        <details className="um-weak">
          <summary>Attribute names, not defines ({report.attributes.length})</summary>
          <p className="um-note">These only stand where an attribute name goes (&amp;NAME, obj/NAME, get(obj,NAME)), so they are not offered as defines.</p>
          <ul className="um-deflist">
            {report.attributes.filter((a) => match(a.name)).map((a) => (
              <li key={a.name} className="um-defrow">
                <code>{a.name}</code> <span className="um-note">used {a.uses} time{a.uses === 1 ? '' : 's'}</span>
                <button type="button" aria-label={`Treat ${a.name} as a define`} onClick={() => onTreatAsDefine(a.name)}>Treat as a define</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {ignored.length > 0 && (
        <details className="um-weak">
          <summary>Ignored names ({ignored.length})</summary>
          <ul className="um-deflist">
            {ignored.map((n) => (
              <li key={n} className="um-defrow">
                <code>{n}</code>
                <button type="button" aria-label={`Stop ignoring ${n}`} onClick={() => onUnignore(n)}>Restore</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

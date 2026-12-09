// SPDX-License-Identifier: GPL-3.0-or-later
// The file controls of the workbench when the client has native file panels: Open, Open folder, Open recent,
// Save, Save as, and the question about unsaved changes. Without panels the workbench shows its
// <input type=file> controls instead (UmppWorkbench).
import type { NativeFiles } from './useNativeFiles';

export function FileBar({ nf, name }: { nf: NativeFiles; name: string }) {
  return (
    <>
      <button type="button" aria-label="Open a mushcode file" disabled={nf.busy} onClick={nf.open}>Open...</button>
      <button type="button" aria-label="Open a folder" disabled={nf.busy} onClick={nf.openFolder}>Open folder...</button>
      <select
        aria-label="Open recent"
        value=""
        disabled={nf.busy || nf.recent.length === 0}
        onChange={(e) => {
          const p = e.target.value;
          if (p) nf.openRecent(p);
        }}
      >
        <option value="">Open recent...</option>
        {nf.recent.map((r) => <option key={r.path} value={r.path} title={r.path}>{r.name}</option>)}
      </select>
      <button type="button" aria-label="Save" disabled={!name || nf.busy} onClick={() => void nf.save()}>Save</button>
      <button type="button" aria-label="Save as" disabled={!name || nf.busy} onClick={() => void nf.saveAs()}>Save as...</button>
    </>
  );
}

/** The question when something would replace text that was not saved. */
export function UnsavedBar({ nf, name }: { nf: NativeFiles; name: string }) {
  if (!nf.pending) return null;
  return (
    <div className="um-unsaved" role="alertdialog" aria-label="Unsaved changes">
      <span>{name || 'The file'} has unsaved changes.</span>
      <button type="button" className="um-primary" onClick={() => void nf.resolve('save')}>Save</button>
      <button type="button" onClick={() => void nf.resolve('discard')}>Don't save</button>
      <button type="button" onClick={() => void nf.resolve('cancel')}>Cancel</button>
    </div>
  );
}

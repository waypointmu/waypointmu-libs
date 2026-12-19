// What the editor's copy of StyledRuns calls in the window to open a web link. The frame has no way
// out to the network: the link is copied instead, for the player to open.
import { useUi } from '../../../../editor-common/ui/src/state/stores';

export function openExternal(url: string): void {
  void navigator.clipboard
    .writeText(url)
    .then(() => useUi.getState().toast('info', `Link copied: ${url}`))
    .catch(() => useUi.getState().toast('warn', `Link: ${url}`));
}

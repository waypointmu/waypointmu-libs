// SPDX-License-Identifier: GPL-3.0-or-later
// Walks a route one step at a time: sends a step, waits for the game to report the expected
// room, then sends the next. A refused move, a timeout, or a different room ends the walk (a
// wrong room is re-routed once).

import { route } from "./path.js";

export function createWalker({ getMap, here, send, timer, say, onChange = () => {}, stepDelay = 150, timeout = 8000, openCommand = "open {dir}" }) {
  let w = null; // { steps, i, target, clock, rerouted }

  function stopClock() { if (w && w.clock !== null) { timer.cancel(w.clock); w.clock = null; } }
  function end(message) {
    stopClock();
    w = null;
    if (message) say(message);
    onChange();
  }
  function step() {
    const s = w.steps[w.i];
    if (s.door === 2 && openCommand) send(openCommand.replace("{dir}", s.command));
    send(s.command);
    w.clock = timer.after(timeout, () => {
      w.clock = null;
      end(`Walk stopped: no new room after "${s.command}".`);
    });
    onChange();
  }

  return {
    walking: () => w !== null,
    route: () => (w ? w.steps.slice(w.i).map((s) => s.to) : []),
    start(target) {
      if (w) end();
      const from = here();
      if (from === null) { say("The mapper does not know which room you are in yet."); return false; }
      const steps = route(getMap(), from, target);
      if (steps === null) { say(`No open route to ${getMap().get(target)?.name || target}.`); return false; }
      if (!steps.length) { say("You are already there."); return false; }
      w = { steps, i: 0, target: String(target), clock: null, rerouted: false };
      say(`Walking ${steps.length} step${steps.length === 1 ? "" : "s"} to ${getMap().get(target).name || target}.`);
      step();
      return true;
    },
    /** The game reported a room. */
    arrived(id) {
      if (!w) return;
      const s = w.steps[w.i];
      if (id === s.from) return; // the same room re-sent
      stopClock();
      if (id === s.to) {
        w.i++;
        if (w.i >= w.steps.length) { end("Arrived."); return; }
        const mine = w;
        w.clock = timer.after(stepDelay, () => { if (w === mine) { w.clock = null; step(); } });
        onChange();
        return;
      }
      const again = w.rerouted ? null : route(getMap(), id, w.target);
      if (!again || !again.length) { end(`Walk stopped: expected room ${s.to}, arrived in ${id}.`); return; }
      Object.assign(w, { steps: again, i: 0, rerouted: true });
      step();
    },
    failed(why) { if (w) end(`Walk stopped: ${why}`); },
    cancel(message = "Walk cancelled.") { if (w) { end(message); return true; } return false; },
  };
}

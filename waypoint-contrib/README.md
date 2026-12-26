# waypoint-contrib

A package contributes a **section** (a few items with ids, an order, a title) to a **point** that another package owns, and
the owner draws it. Library, no permissions, over the world's event bus (`wpmu.events`).

```js
import { provide, watch } from "waypoint-contrib";
const h = provide("c/waypointmu/waypoint-quickbar/section", "exits", { title: "Exits", order: 20, items: [...] }, { provider: "dev/me/pkg" });
h.update(section); h.remove(); h.consumer();           // consumer(): is a package watching?
const w = watch(POINT, (sections) => draw(sections)); // w.list(), w.click(section, itemId, send), w.stop()
```

Points are `<publisher>/<package>/<name>`. Messages: `set`, `remove`, `hello`, `here`, `probe`, `gone`, `act`
(see the header of `files/lib/contrib.js`). A function (`run`) never leaves its package; a click on an item without a
`command` comes back to the provider as `act`. Every callback runs in try/catch, so a broken provider loses only its section.
Not enforced yet (needs engine support): that the provider declared the point, and who raised an event.
Tests: `node --test tests/*.test.mjs`.

/** Page elements held over places on the globe: a distance label, a pin. */
import { fromDegrees } from '../geo/ellipsoid.js';
import { heightsOf } from '../queries/heights.js';
import { findFrame, findQuery } from '../render/rendererOf.js';

export function createPins(viewer) {
  const pins = new Map();
  let off = null;
  function place() {
    const query = findQuery(viewer);
    if (!query) return;
    for (const pin of pins.values()) {
      const at = query.isOccluded(pin.at) ? null : query.project(pin.at);
      pin.node.hidden = !at;
      if (at)
        pin.node.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
    }
  }
  return {
    /** Hold a node over a place, or let it go with a null place. */
    set(name, node, place_ = null) {
      pins.get(name)?.node.remove();
      pins.delete(name);
      if (node && place_) {
        const pin = { node, at: fromDegrees(place_.lon, place_.lat, 0) };
        node.classList.add('cm-pin');
        node.hidden = true;
        pins.set(name, pin);
        document.body.append(node);
        // On the ground where its height is known, so a tilt keeps it there.
        heightsOf(viewer)
          .batch([place_])
          .then(([height]) => {
            if (!Number.isFinite(height) || pins.get(name) !== pin) return;
            pin.at = fromDegrees(place_.lon, place_.lat, height);
            findFrame(viewer)?.requestRender('church-map-pin');
          })
          .catch(() => {});
      }
      if (pins.size) off ??= findFrame(viewer)?.on('postRender', place) ?? null;
      else {
        off?.();
        off = null;
      }
      findFrame(viewer)?.requestRender('church-map-pin');
    },
    destroy() {
      off?.();
      for (const pin of pins.values()) pin.node.remove();
      pins.clear();
    },
  };
}

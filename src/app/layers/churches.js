import { createChurchesLayer } from '../../layers/churches/index.js';
import * as picking from '../../data/pickRegistry.js';
import { isPointerFree } from '../../data/inputOwnership.js';
import { showChurchProgress } from '../../ui/churchProgress.js';

/** Wire the church map into the application catalog. */
export function createApplicationChurches(options) {
  return createChurchesLayer({
    picking,
    pointer: { isPointerFree },
    showProgress: showChurchProgress,
    ...options,
  });
}

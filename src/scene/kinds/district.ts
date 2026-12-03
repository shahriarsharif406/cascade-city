import type { KindBuilder } from './util';

/**
 * District cores are rendered by the town fabric (src/scene/fabric): a market square with a fountain framed by tall
 * frontage buildings whose windows and street lamps follow this node's `litValue`. The node view itself only carries the
 * status ring, marker and pick proxy, so there is nothing to build per node here.
 */
export const buildDistrict: KindBuilder = ({ view }) => {
  view.body.scale.setScalar(1);
};

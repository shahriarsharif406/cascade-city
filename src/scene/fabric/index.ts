/** The decorative town fabric: plan (pure) + meshes. Driven by the district node views through one shared uniform. */
import type { CityGraph, NodeId } from '../../contracts';
import type { TerrainField } from '../layout';
import type { NodeView } from '../nodeView';
import type { QualityCfg } from '../quality';
import { buildFabric, type FabricMeshes } from './build';
import { MAX_DIST, planFabric, type FabricPlan } from './plan';

export class Fabric {
  readonly plan: FabricPlan;
  readonly meshes: FabricMeshes;
  private casc = 0;

  constructor(city: CityGraph, field: TerrainField, cfg: QualityCfg) {
    this.plan = planFabric(city, field, {
      lotScale: cfg.fabricLot, radiusScale: cfg.fabricRadius, treeMax: cfg.fabricTreeMax, lampStep: cfg.lampStep, markings: cfg.markings, boats: cfg.boats,
    });
    this.meshes = buildFabric(this.plan, { shadows: cfg.shadows });
  }

  get group() {
    return this.meshes.group;
  }

  /** Per frame: copy each district's displayed lit fraction into the shared uniform (no per-building work). */
  update(dt: number, time: number, views: ReadonlyMap<NodeId, NodeView>): void {
    const U = this.meshes.uniforms;
    const arr = U.uDist.value;
    const ds = this.plan.districts;
    for (let i = 0; i < ds.length && i < MAX_DIST - 1; i++) {
      const v = views.get(ds[i]!.id);
      arr[i] = v ? v.litValue : 1;
    }
    let bad = 0;
    for (const v of views.values()) if (v.shown.state !== 'operational') { bad = 1; break; }
    this.casc += (bad - this.casc) * (1 - Math.exp(-dt * 2.2));
    U.uCasc.value = this.casc;
    this.meshes.update(dt, time);
  }

  dispose(): void {
    this.meshes.dispose();
  }
}

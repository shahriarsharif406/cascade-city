export type Quality = 'high' | 'medium' | 'low';
export interface QualityCfg {
  readonly pixelRatioCap: number;
  readonly shadows: boolean;
  readonly shadowMap: number;
  readonly groundSegments: number;
  readonly treeDensity: number;
  readonly treeMax: number;
  /** Tree crown tessellation: 2 = smooth icospheres, 1 = medium, 0 = faceted (cheapest). */
  readonly treeDetail: 0 | 1 | 2;
  readonly cars: number;
  readonly smoke: number;
}
export const QUALITY: Readonly<Record<Quality, QualityCfg>> = {
  high: { pixelRatioCap: 2, shadows: true, shadowMap: 2048, groundSegments: 300, treeDensity: 1, treeMax: 3600, treeDetail: 2, cars: 90, smoke: 900 },
  medium: { pixelRatioCap: 1.5, shadows: true, shadowMap: 2048, groundSegments: 200, treeDensity: 0.75, treeMax: 2200, treeDetail: 1, cars: 60, smoke: 600 },
  low: { pixelRatioCap: 1, shadows: false, shadowMap: 1024, groundSegments: 130, treeDensity: 0.45, treeMax: 1000, treeDetail: 0, cars: 24, smoke: 300 },
};

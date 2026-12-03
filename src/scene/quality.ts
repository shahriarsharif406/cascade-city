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
  /** Town fabric: lot width multiplier (bigger = fewer, wider houses): high 1, medium ~60% of the buildings, low ~30%. */
  readonly fabricLot: number;
  /** Town outline scale. */
  readonly fabricRadius: number;
  readonly fabricTreeMax: number;
  /** Metres between street lamps (0 = none). */
  readonly lampStep: number;
  /** Lane dashes and zebra crossings. */
  readonly markings: boolean;
  readonly boats: number;
}
export const QUALITY: Readonly<Record<Quality, QualityCfg>> = {
  high: { pixelRatioCap: 2, shadows: true, shadowMap: 2048, groundSegments: 300, treeDensity: 1, treeMax: 2600, treeDetail: 1, cars: 90, smoke: 900, fabricLot: 1, fabricRadius: 1, fabricTreeMax: 1700, lampStep: 11, markings: true, boats: 12 },
  medium: { pixelRatioCap: 1.25, shadows: true, shadowMap: 2048, groundSegments: 200, treeDensity: 0.6, treeMax: 1300, treeDetail: 0, cars: 50, smoke: 500, fabricLot: 1.5, fabricRadius: 0.94, fabricTreeMax: 900, lampStep: 17, markings: true, boats: 8 },
  low: { pixelRatioCap: 1, shadows: false, shadowMap: 1024, groundSegments: 130, treeDensity: 0.35, treeMax: 600, treeDetail: 0, cars: 20, smoke: 250, fabricLot: 2.3, fabricRadius: 0.84, fabricTreeMax: 350, lampStep: 0, markings: false, boats: 4 },
};

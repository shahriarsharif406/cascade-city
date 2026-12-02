import type { NodeKind } from '../../contracts';
import { buildFireStation, buildHospital, buildTelecom, buildTrafficSignals } from './civic';
import { buildDistrict } from './district';
import { buildPowerPlant, buildSubstation } from './power';
import type { KindBuilder } from './util';
import { buildPumpStation, buildWaterPlant, buildWaterTower } from './water';

export const KIND_BUILDERS: Readonly<Record<NodeKind, KindBuilder>> = {
  power_plant: buildPowerPlant,
  substation: buildSubstation,
  water_plant: buildWaterPlant,
  pump_station: buildPumpStation,
  water_tower: buildWaterTower,
  hospital: buildHospital,
  telecom_tower: buildTelecom,
  traffic_signals: buildTrafficSignals,
  fire_station: buildFireStation,
  district: buildDistrict,
};

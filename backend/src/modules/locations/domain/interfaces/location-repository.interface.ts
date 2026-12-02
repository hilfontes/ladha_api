export interface MunicipalityRef {
  id: number;
  name: string;
  provinceId: number;
}

export interface ProvinceWithMunicipalities {
  id: number;
  name: string;
  municipalities: { id: number; name: string }[];
}

/** Tabelas de referência de províncias e municípios (UC-19). */
export interface ILocationRepository {
  /** Ordenadas por nome. */
  findAllProvinces(): Promise<ProvinceWithMunicipalities[]>;
  findMunicipality(id: number): Promise<MunicipalityRef | null>;
}

export const LOCATION_REPOSITORY = Symbol('ILocationRepository');

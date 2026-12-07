import { TABLE_7FT, TABLE_9FT, type TableSpec } from '@sinuca/core';
export type TableId = '7ft' | '9ft';
export const TABLES: Readonly<Record<TableId, { id: TableId; name: string; spec: TableSpec }>> = {
  '7ft': { id: '7ft', name: 'Mesa de 7 pés', spec: TABLE_7FT },
  '9ft': { id: '9ft', name: 'Mesa de 9 pés', spec: TABLE_9FT },
};

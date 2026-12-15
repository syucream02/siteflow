'use client';

import { createContext, useContext } from 'react';
import type { request } from './workspace-api';

type DataSource = { request: typeof request; demo: boolean };

// 未設定時に実 API を呼ぶ既定値は置かない。
export const WorkspaceData = createContext<DataSource | null>(null);

export function useWorkspaceData() {
  const source = useContext(WorkspaceData);
  if (!source) throw new Error('ワークスペースのデータ取得先が未設定です。');
  return source;
}

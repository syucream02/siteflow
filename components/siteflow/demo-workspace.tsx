'use client';

import { useLayoutEffect, useState } from 'react';
import { createDemoRequest } from '@/lib/siteflow/demo-api';
import { demoUser } from '@/lib/siteflow/demo-data';
import { TeamWorkspace } from './connected-workspace';
import { WorkspaceData } from './workspace-data';

export function DemoWorkspace() {
  const [source] = useState(() => ({ demo: true, request: createDemoRequest() }));
  // 再読み込みでは、前のデータに対する検索条件や選択画面も残さない。
  useLayoutEffect(() => {
    if (window.location.search) window.history.replaceState(window.history.state, '', '/demo');
  }, []);
  return <WorkspaceData.Provider value={source}>
    <TeamWorkspace user={demoUser} signedOut={() => window.location.replace('/demo')} />
  </WorkspaceData.Provider>;
}
